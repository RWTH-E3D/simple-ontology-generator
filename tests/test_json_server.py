"""JSON project, conversion, and local API tests."""

from __future__ import annotations

import importlib.util
import io
import json
import threading
from contextlib import contextmanager
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import pandas as pd
import pytest
from openpyxl import load_workbook
from rdflib import Graph, URIRef
from rdflib.compare import isomorphic
from rdflib import Literal
from rdflib.collection import Collection
from rdflib.namespace import OWL, RDF, RDFS, XSD

ROOT = Path(__file__).resolve().parent.parent


def _module(name: str, filename: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


gen = _module("generator_json_tests", "simple-ontology-generator.py")
server_module = _module("gui_server_tests", "gui-server.py")
EX = "https://example.org/onto/"


def project(**changes):
    """Make a small valid JSON project."""
    return {
        "format": "simple-ontology/1",
        "metadata": {"title": "Example", "prefix": "ex", "ontoIRI": EX,
                     "versionInfo": "1.0", "createdOn": "2025-01-01"},
        "classes": [{"id": "ex:Room", "parent": ["ex:Space"],
                     "label_en": "Room"}],
        "object_properties": [{"id": "ex:contains", "domain": ["ex:Room"],
                               "range": ["ex:Space"],
                               "characteristics": ["owl:TransitiveProperty"]}],
        "data_properties": [{"id": "ex:area", "domain": ["ex:Room"],
                             "range_datatype": "xsd:decimal",
                             "characteristics": ["owl:FunctionalProperty"]}],
        **changes,
    }


def save_json(tmp_path, value):
    path = tmp_path / "project.json"
    path.write_text(json.dumps(value), encoding="utf-8")
    return path


def test_excel_json_equivalence_and_list_or_string_values(tmp_path):
    value = project()
    xlsx = tmp_path / "project.xlsx"
    with pd.ExcelWriter(xlsx) as writer:
        pd.DataFrame([value["metadata"]]).to_excel(writer, sheet_name="metadata", index=False)
        for sheet in gen.SHEETS[1:]:
            rows = []
            for row in value[sheet]:
                rows.append({key: "; ".join(item) if isinstance(item, list) else item
                             for key, item in row.items()})
            pd.DataFrame(rows).to_excel(writer, sheet_name=sheet, index=False)
    excel_graph = gen.build_from_excel(xlsx)
    json_graph = gen.build_from_json(save_json(tmp_path, value))
    assert isomorphic(excel_graph, json_graph)
    assert (URIRef(EX + "contains"), RDF.type, OWL.TransitiveProperty) in json_graph
    assert (URIRef(EX + "area"), RDF.type, OWL.FunctionalProperty) in json_graph

    value["classes"][0]["parent"] = "ex:Space; ex:Building"
    value["object_properties"][0]["domain"] = ["ex:Room", "", " ex:Building "]
    value["data_properties"][0]["range_datatype"] = ["xsd:decimal"]
    graph = gen.build_from_rows(value)
    assert (URIRef(EX + "Room"), gen.RDFS.subClassOf, URIRef(EX + "Building")) in graph
    assert (URIRef(EX + "contains"), gen.RDFS.domain, URIRef(EX + "Building")) in graph
    assert (URIRef(EX + "area"), gen.RDFS.range, gen.XSD.decimal) in graph


@pytest.mark.parametrize("sheet,characteristic,valid", [
    ("object_properties", "owl:InverseFunctionalProperty", True),
    ("object_properties", "owl:InvalidProperty", False),
    ("data_properties", "owl:TransitiveProperty", False),
])
def test_characteristics(sheet, characteristic, valid):
    value = project()
    value[sheet][0]["characteristics"] = [characteristic]
    if valid:
        graph = gen.build_from_rows(value)
        assert (URIRef(EX + "contains"), RDF.type, OWL.InverseFunctionalProperty) in graph
    else:
        with pytest.raises(ValueError, match=rf"{sheet} row 1: .*allowed: owl:FunctionalProperty"):
            gen.build_from_rows(value)


def test_json_errors_include_list_positions(tmp_path):
    value = project(classes=[{"id": "ex:Good"}, {"label_en": "Missing id"}])
    with pytest.raises(ValueError, match="classes row 2: missing id"):
        gen.build_from_json(save_json(tmp_path, value))
    value["classes"][1] = {"id": "ex:Bad", "parent": ["unknown:Thing"]}
    with pytest.raises(ValueError, match="classes row 2: parent: Unknown prefix"):
        gen.build_from_json(save_json(tmp_path, value))
    value["classes"][1] = {"id": ["ex:One", "ex:Two"]}
    with pytest.raises(ValueError, match="classes row 2: .*column 'id'"):
        gen.build_from_json(save_json(tmp_path, value))
    value["classes"] = [{"id": "ex:Good"}]
    value["metadata"]["title"] = ["One", "Two"]
    with pytest.raises(ValueError, match="metadata row 1: .*column 'title'"):
        gen.build_from_json(save_json(tmp_path, value))


def test_one_element_lists_work_for_single_columns():
    value = project()
    for column in ("title", "ontoIRI", "prefix", "versionInfo", "license", "createdOn"):
        value["metadata"][column] = [value["metadata"].get(column, "")]
    for sheet in gen.SHEETS[1:]:
        value[sheet][0]["id"] = [value[sheet][0]["id"]]
    value["object_properties"][0]["inverseOf"] = ["ex:isContainedBy"]
    value["data_properties"][0]["range_datatype"] = ["xsd:decimal"]
    assert len(gen.build_from_rows(value)) > 0


def test_json_shape_format_and_dispatch(tmp_path):
    value = project()
    value["layout"] = {"nodes": {}}
    value["unknown"] = 42
    assert len(gen.build(save_json(tmp_path, value))) > 0
    value["format"] = "simple-ontology/2"
    with pytest.raises(ValueError, match="Unsupported format"):
        gen.build_from_json(save_json(tmp_path, value))
    for bad in ([], {"classes": {}}, {"classes": [17]}, {"metadata": []}):
        with pytest.raises(ValueError):
            gen.build_from_json(save_json(tmp_path, bad))
    assert len(gen.build_from_json(save_json(tmp_path, {"classes": []}))) == 0
    with pytest.raises(ValueError, match="Unsupported input suffix"):
        gen.build(tmp_path / "project.csv")


@pytest.mark.parametrize("name", ["core", "tbox"])
def test_excel_to_json_round_trip(name, tmp_path):
    source = ROOT / "tests" / "fixtures" / f"{name}.xlsx"
    target = tmp_path / f"{name}.json"
    assert gen.main([str(source), str(target)]) == 0
    document = json.loads(target.read_text(encoding="utf-8"))
    assert list(document) == ["format", *gen.ALL_SHEETS]
    assert "OWL_restriction_Property" not in document["classes"][0]
    assert isinstance(document["metadata"]["versionInfo"], str)
    assert isinstance(document["metadata"]["createdOn"], str)
    assert isinstance(document["classes"][0]["parent"], list)
    assert isinstance(document["classes"][0]["id"], str)
    if name == "core":
        assert document["restrictions"] == [{
            "class_id": "core:SpatialRepresentation",
            "property": "core:hasRepresentationCharacteristic",
            "constraint": "owl:allValuesFrom",
            "value": "core:StaticCharacteristic",
            "onClass": "",
            "onDataRange": "",
        }]
    assert isomorphic(gen.build_from_excel(source), gen.build_from_json(target))
    original = target.read_text(encoding="utf-8")
    assert gen.main([str(source), str(target)]) == 1
    assert target.read_text(encoding="utf-8") == original
    assert gen.main([str(source), str(target), "--force"]) == 0


@contextmanager
def running_server():
    """Run the HTTP server on an ephemeral localhost port."""
    try:
        server = server_module.create_server(0)
    except PermissionError:
        # Some CI sandboxes forbid sockets entirely; exercise the same handler in memory.
        yield None
        return
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}"
    finally:
        server.shutdown()
        server.server_close()
        thread.join()


def post(base, endpoint, value, *, canvas_header=True, headers=None):
    body = value if isinstance(value, bytes) else json.dumps(value).encode("utf-8")
    request_headers = {"X-Ontology-Canvas": "1"} if canvas_header else {}
    request_headers.update(headers or {})
    if base is None:
        class MemoryHandler:
            _send_json = server_module.Handler._send_json

            def __init__(self):
                self.path = endpoint
                self.headers = {"Content-Length": str(len(body)), **request_headers}
                self.rfile = io.BytesIO(body)
                self.wfile = io.BytesIO()
                self.response_headers = {}

            def send_response(self, status):
                self.status = status

            def send_header(self, name, value):
                self.response_headers[name] = value

            def end_headers(self):
                pass

        handler = MemoryHandler()
        server_module.Handler.do_POST(handler)
        return handler.status, handler.response_headers, handler.wfile.getvalue()
    request = Request(base + endpoint, data=body,
                      headers={"Content-Type": "text/turtle" if isinstance(value, bytes) else "application/json",
                               **request_headers})
    try:
        with urlopen(request) as response:
            return response.status, dict(response.headers), response.read()
    except HTTPError as error:
        return error.code, dict(error.headers), error.read()


def test_instance_data_api_preserves_rdf_terms():
    source = b"""@prefix ex: <https://example.org/> .
    @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
    ex:room a ex:Room ;
        ex:integer 007, 7 ;
        ex:boolean "1"^^xsd:boolean ;
        ex:decimal 20.00 ;
        ex:double +01.20E+03 ;
        ex:label "Room"@en, "Raum"@de ;
        ex:link _:shared .
    ex:other ex:link _:shared ; ex:note [ ex:label "Unrelated" ] .
    _:shared ex:back ex:room .
    """
    with running_server() as base:
        status, _, body = post(base, "/api/instance-data", source)
    assert status == 200
    data = json.loads(body)
    assert data["triples"] == 13
    assert data["subjects"][0]["id"] == "https://example.org/other"
    subjects = {}
    for subject in data["subjects"]:
        statements = subjects[subject["id"]] = {}
        for predicate, value in subject["statements"]:
            statements.setdefault(predicate, []).append(value)

    ex = "https://example.org/"
    xsd = "http://www.w3.org/2001/XMLSchema#"
    room, other = subjects[ex + "room"], subjects[ex + "other"]
    assert room[ex + "integer"] == [f'"007"^^<{xsd}integer>', f'"7"^^<{xsd}integer>']
    assert room[ex + "boolean"] == [f'"1"^^<{xsd}boolean>']
    assert room[ex + "decimal"] == [f'"20.00"^^<{xsd}decimal>']
    assert room[ex + "double"] == [f'"+01.20E+03"^^<{xsd}double>']
    assert room[ex + "label"] == ['"Raum"@de', '"Room"@en']
    assert room[ex + "link"] == other[ex + "link"]
    shared, unrelated = other[ex + "link"][0], other[ex + "note"][0]
    assert shared.startswith("_:") and unrelated.startswith("_:") and shared != unrelated
    assert subjects[shared][ex + "back"] == [ex + "room"]
    assert subjects[unrelated][ex + "label"] == ['"Unrelated"']


def test_instance_data_api_reports_parse_error_and_accepts_empty_graph():
    with running_server() as base:
        for invalid, diagnostic in (
            (b"@prefix ex: <https://example.org/> .\nex:room ex:label .", "at line 2"),
            (b'"room" <urn:area> 20.00 .', "subject must be an IRI or a blank node"),
            (b'<urn:room> "area" 20.00 .', "predicate must be an IRI"),
            (b"<urn:room> <urn:area> 20.00", "incomplete statement"),
            (b"<urn:room a> <urn:area> 20.00 .", "Invalid IRI"),
        ):
            status, _, body = post(base, "/api/instance-data", invalid)
            assert status == 400
            assert "Could not parse Turtle" in json.loads(body)["error"]
            assert diagnostic in json.loads(body)["error"]
        status, _, body = post(base, "/api/instance-data", b"# Empty instance data\n")
        assert status == 200
        assert json.loads(body) == {"triples": 0, "subjects": [], "prefixes": {}, "sourceBlankIds": True}


def test_instance_data_api_reports_declared_prefixes():
    # The graph view shortens IRIs with the file's own prefixes (issue #21), not RDFLib's defaults.
    source = b"""@prefix ex: <https://example.org/building#> .
    PREFIX sosa: <http://www.w3.org/ns/sosa/>
    @prefix : <https://example.org/default#> .
    ex:room sosa:hosts :sensor .
    """
    with running_server() as base:
        if base is None:
            pytest.skip("localhost sockets unavailable in this sandbox")
        status, _, body = post(base, "/api/instance-data", source)
    assert status == 200
    assert json.loads(body)["prefixes"] == {
        "ex": "https://example.org/building#", "sosa": "http://www.w3.org/ns/sosa/", "": "https://example.org/default#"}


def post_reason(base, ontology, turtle, *, source_ids=False):
    encoded = json.dumps(ontology, ensure_ascii=False).encode("utf-8")
    return post(base, "/api/reason", encoded + turtle, headers={
        "Content-Type": "application/octet-stream",
        "X-Ontology-Project-Bytes": str(len(encoded)),
        "X-Ontology-Blank-Nodes": "source" if source_ids else "labels",
    })


def test_reasoning_reports_only_new_individual_assertions():
    ontology_project = project(
        classes=[{"id": "ex:Parent", "equivalentTo": ["ex:Guardian"]},
                 {"id": "ex:Guardian"}, {"id": "ex:Person"}],
        object_properties=[{"id": "ex:hasChild", "domain": ["ex:Guardian"], "range": ["ex:Person"],
                            "inverseOf": ["ex:isChildOf"]}, {"id": "ex:isChildOf"}],
        data_properties=[],
    )
    source = f"""@prefix ex: <{EX}> .
    ex:alice a ex:Guardian ; ex:hasChild ex:bob .
    _:carer a ex:Guardian, ex:Parent ; ex:hasChild _:child .
    """
    ontology = gen.build_from_rows(ontology_project)
    turtle = source.encode()
    data, _, labels = server_module.parse_instance_turtle(turtle)
    asserted = set(ontology), set(data)
    types = {EX + "alice": [EX + "Parent"], EX + "bob": [EX + "Person"], "_:child": [EX + "Person"]}
    links = [("_:child", EX + "isChildOf", "_:carer"), (EX + "bob", EX + "isChildOf", EX + "alice")]

    for _ in range(2):
        assert server_module.infer_individual_assertions(ontology, data, labels) == {"types": types, "links": links}
        assert (set(ontology), set(data)) == asserted

    with running_server() as base:
        status, _, body = post_reason(base, ontology_project, turtle)
        assert status == 200 and json.loads(body) == {"types": types, "links": [list(link) for link in links]}
        status, _, body = post_reason(base, ontology_project, b"not Turtle")
        assert status == 400 and "Could not parse Turtle" in json.loads(body)["error"]
        ontology_project["classes"][0]["disjointWith"] = ["ex:Guardian"]
        status, _, body = post_reason(base, ontology_project, turtle)
        assert status == 400 and "disjoint" in json.loads(body)["error"].lower()


def test_reasoning_family_chain_and_inverse():
    fixtures = ROOT / "tests" / "fixtures"
    family = json.loads((fixtures / "family-reasoning.json").read_text())
    turtle = (fixtures / "family-reasoning.ttl").read_bytes()
    ex = "https://example.org/family#"
    with running_server() as base:
        status, _, body = post_reason(base, family, turtle, source_ids=True)
    assert status == 200
    assert json.loads(body) == {
        "types": {ex + "Elena": [ex + "Parent"], ex + "Maya": [ex + "Parent"]},
        "links": [[ex + "Elena", ex + "hasGrandchild", ex + "Leo"],
                  [ex + "Leo", ex + "hasGrandparent", ex + "Elena"]],
    }


def test_reasoning_raw_transport_and_blank_node_ids(monkeypatch):
    ontology = {
        "metadata": {"ontoIRI": EX, "prefix": "ex", "title": "Família 家族"},
        "classes": [{"id": "ex:Parent", "equivalentTo": ["ex:Guardian"]},
                    {"id": "ex:Guardian"}, {"id": "ex:Person"}],
    }
    limit = 512
    monkeypatch.setattr(server_module, "MAX_BODY", limit)
    monkeypatch.setattr(server_module, "MAX_REASONING_TURTLE", 2 * limit)
    turtle = f"""@prefix ex: <{EX}> .
    [] a ex:Person .
    _:carer a ex:Guardian ; ex:values ( [ a ex:Person ] ) .
    #""".encode().ljust(limit, b'"')
    with running_server() as base:
        status, _, body = post(base, "/api/instance-data", turtle)
        assert status == 200 and json.loads(body)["sourceBlankIds"]
        carer = next(s["id"] for s in json.loads(body)["subjects"]
                     if [str(RDF.type), EX + "Guardian"] in s["statements"])
        for _ in range(2):
            status, _, body = post_reason(base, ontology, turtle, source_ids=True)
            assert status == 200 and json.loads(body) == {"types": {carer: [EX + "Parent"]}, "links": []}
        status, _, body = post_reason(base, ontology, turtle.ljust(2 * limit + 1), source_ids=True)
        assert status == 413 and "Reasoning Turtle" in json.loads(body)["error"]
        status, _, body = post_reason(base, {**ontology, "padding": "x" * limit}, turtle)
        assert status == 413 and "Reasoning project" in json.loads(body)["error"]
        status, _, body = post(base, "/api/reason", turtle, headers={"X-Ontology-Project-Bytes": str(limit + 1)})
        assert status == 400 and "X-Ontology-Project-Bytes" in json.loads(body)["error"]


def test_gui_assets_are_not_cached():
    with running_server() as base:
        if base is None:
            pytest.skip("localhost sockets unavailable in this sandbox")
        for path in ("/", "/app.js", "/open-imports.js", "/app.css"):
            with urlopen(base + path) as response:
                assert response.status == 200
                assert response.headers["Cache-Control"] == "no-store"


def test_gui_server_api():
    with running_server() as base:
        status, headers, body = post(base, "/api/validate", project())
        assert status == 200 and headers["Content-Type"].startswith("application/json")
        assert json.loads(body) == {"ok": True, "triples": len(gen.build_from_rows(project())), "warnings": []}
        status, headers, body = post(base, "/api/ttl", project())
        assert status == 200 and headers["Content-Type"].startswith("text/turtle")
        assert json.loads(headers["X-Ontology-Warnings"]) == []
        assert isomorphic(Graph().parse(data=body.decode(), format="turtle"),
                          gen.build_from_rows(project()))
        status, _, body = post(base, "/api/validate", project(classes=[{"id": "bad:Room"}]))
        assert status == 400
        assert "classes row 1" in json.loads(body)["error"]


def test_gui_server_requires_canvas_header_and_uses_parsed_path():
    with running_server() as base:
        for endpoint in ("/api/validate", "/api/ttl", "/api/import?format=ttl"):
            status, headers, body = post(base, endpoint, project(), canvas_header=False)
            assert status == 403
            assert json.loads(body) == {"error": "missing X-Ontology-Canvas header"}
            assert "Access-Control-Allow-Origin" not in headers
        status, headers, body = post(base, "/api/validate?x=1", project())
        assert status == 200
        assert headers["Content-Type"].startswith("application/json")
        assert json.loads(body)["ok"] is True


def test_gui_server_unexpected_exception_is_json_500(monkeypatch, capsys):
    def broken_build(*args):
        raise RuntimeError("boom")

    monkeypatch.setattr(server_module.generator, "build_from_rows", broken_build)
    with running_server() as base:
        status, _, body = post(base, "/api/validate", project())
    assert status == 500
    assert json.loads(body) == {"error": "internal error: RuntimeError: boom"}
    assert "RuntimeError: boom" in capsys.readouterr().err


def test_qualified_restrictions_and_legacy_combination():
    value = project(
        classes=[{"id": "ex:Room", "OWL_restriction_Property": "ex:contains",
                  "OWL_restriction_constraint": "owl:someValuesFrom", "OWL_restriction_Class": "ex:Window"},
                 {"id": "ex:Window"}],
        restrictions=[
            {"class_id": "ex:Room", "property": "ex:contains", "constraint": "owl:minCardinality",
             "value": "2", "onClass": "ex:Window"},
            {"class_id": "ex:Room", "property": "ex:area", "constraint": "owl:maxCardinality",
             "value": "1", "onDataRange": "xsd:decimal"},
        ],
    )
    graph = gen.build_from_rows(value)
    restrictions = list(graph.subjects(RDF.type, OWL.Restriction))
    assert len(restrictions) == 3
    assert any((r, OWL.someValuesFrom, URIRef(EX + "Window")) in graph for r in restrictions)
    assert any((r, OWL.minQualifiedCardinality, Literal(2, datatype=XSD.nonNegativeInteger)) in graph
               and (r, OWL.onClass, URIRef(EX + "Window")) in graph for r in restrictions)
    assert any((r, OWL.maxQualifiedCardinality, Literal(1, datatype=XSD.nonNegativeInteger)) in graph
               and (r, OWL.onDataRange, XSD.decimal) in graph for r in restrictions)


def test_excel_restrictions_sheet_and_json_conversion(tmp_path):
    value = project(classes=[{"id": "ex:Room", "OWL_restriction_Property": "ex:contains",
                              "OWL_restriction_constraint": "owl:someValuesFrom",
                              "OWL_restriction_Class": "ex:Window"}, {"id": "ex:Window"}],
                    restrictions=[{"class_id": "ex:Room", "property": "ex:contains",
                                   "constraint": "owl:minCardinality", "value": 1,
                                   "onClass": "ex:Window"}])
    value["object_properties"][0].update(domain_mode="union", range_mode="intersection")
    value["data_properties"][0]["domain_mode"] = "union"
    source = tmp_path / "project.xlsx"
    with pd.ExcelWriter(source) as writer:
        pd.DataFrame([value["metadata"]]).to_excel(writer, sheet_name="metadata", index=False)
        for sheet in gen.ALL_SHEETS[1:]:
            if sheet == "annotation_properties" and not value.get(sheet):
                continue
            rows = [{key: "; ".join(item) if isinstance(item, list) else item
                     for key, item in row.items()} for row in value.get(sheet, [])]
            pd.DataFrame(rows).to_excel(writer, sheet_name=sheet, index=False)
    target = tmp_path / "project.json"
    assert gen.main([str(source), str(target)]) == 0
    document = json.loads(target.read_text())
    assert len(document["restrictions"]) == 2
    assert document["restrictions"][0]["constraint"] == "owl:someValuesFrom"
    assert document["restrictions"][1]["onClass"] == "ex:Window"
    assert document["object_properties"][0]["domain_mode"] == "union"
    assert document["object_properties"][0]["range_mode"] == "intersection"
    assert document["data_properties"][0]["domain_mode"] == "union"
    assert all(not any(key.startswith("OWL_restriction_") for key in row) for row in document["classes"])
    assert isomorphic(gen.build_from_excel(source), gen.build_from_json(target))


def test_template_restriction_and_mode_dropdowns():
    with (ROOT / "data/template.xlsx").open("rb") as stream:
        book = load_workbook(stream)
    assert {"metadata", "classes", "restrictions", "object_properties", "data_properties"} <= set(book.sheetnames)
    assert [cell.value for cell in book["restrictions"][1]] == list(gen.RESTRICTION_COLUMNS)
    rules = book["restrictions"].data_validations.dataValidation
    assert any(rule.formula1 == "available_owl_constraints" and "C2" in rule for rule in rules)
    for sheet, columns in (("object_properties", ("domain_mode", "range_mode")),
                           ("data_properties", ("domain_mode",))):
        page = book[sheet]
        for column in columns:
            letter = next(cell.column_letter for cell in page[1] if cell.value == column)
            assert any(rule.formula1 == '"intersection,union"' and f"{letter}2" in rule
                       for rule in page.data_validations.dataValidation)


@pytest.mark.parametrize("restriction,fragment", [
    ({"constraint": "owl:someValuesFrom", "value": "ex:Room", "onClass": "ex:Room"}, "require a cardinality"),
    ({"constraint": "owl:cardinality", "value": "1", "onClass": "ex:Room", "onDataRange": "xsd:string"}, "cannot both"),
    ({"constraint": "owl:minCardinality", "value": "1", "onClass": "ex:Room"}, "onClass cannot"),
])
def test_restriction_errors(restriction, fragment):
    value = project(restrictions=[{"class_id": "ex:Room", "property": "ex:area", **restriction}])
    with pytest.raises(ValueError, match=rf"restrictions row 1: .*{fragment}"):
        gen.build_from_rows(value)


def test_on_class_on_object_some_values_from_is_error():
    value = project(restrictions=[{"class_id": "ex:Room", "property": "ex:contains",
                                   "constraint": "owl:someValuesFrom", "value": "ex:Room",
                                   "onClass": "ex:Room"}])
    with pytest.raises(ValueError, match="restrictions row 1: .*require a cardinality"):
        gen.build_from_rows(value)


def test_unknown_restriction_class_and_legacy_empty_segment():
    value = project(restrictions=[{"class_id": "ex:Missing", "property": "ex:area",
                                   "constraint": "owl:cardinality", "value": "1"}])
    with pytest.raises(ValueError, match="restrictions row 1: class_id .*not defined"):
        gen.build_from_rows(value)
    value = project(classes=[{"id": "ex:Room", "OWL_restriction_Property": "ex:a;;ex:b",
                              "OWL_restriction_constraint": "owl:cardinality", "OWL_restriction_Class": "1"}])
    with pytest.raises(ValueError, match="classes row 1: .*empty segment"):
        gen.build_from_rows(value)


def test_union_domain_range_and_default_intersection():
    value = project(classes=[{"id": "ex:A"}, {"id": "ex:B"}],
                    object_properties=[{"id": "ex:p", "domain": ["ex:A", "ex:B"], "domain_mode": "union",
                                        "range": ["ex:B", "ex:A"], "range_mode": "union"}],
                    data_properties=[{"id": "ex:d", "domain": ["ex:A", "ex:B"], "domain_mode": "union"}])
    graph = gen.build_from_rows(value)
    for prop, predicate, expected in (("p", RDFS.domain, ["A", "B"]),
                                      ("p", RDFS.range, ["B", "A"]),
                                      ("d", RDFS.domain, ["A", "B"])):
        (node,) = graph.objects(URIRef(EX + prop), predicate)
        assert (node, RDF.type, OWL.Class) in graph
        (head,) = graph.objects(node, OWL.unionOf)
        assert list(Collection(graph, head)) == [URIRef(EX + item) for item in expected]
    value["object_properties"][0].pop("domain_mode")
    value["object_properties"][0].pop("range_mode")
    value["data_properties"][0].pop("domain_mode")
    graph = gen.build_from_rows(value)
    assert set(graph.objects(URIRef(EX + "p"), RDFS.domain)) == {URIRef(EX + "A"), URIRef(EX + "B")}
    assert set(graph.objects(URIRef(EX + "p"), RDFS.range)) == {URIRef(EX + "A"), URIRef(EX + "B")}
    value["object_properties"][0].update(domain=["ex:A"], domain_mode="union")
    graph = gen.build_from_rows(value)
    assert list(graph.objects(URIRef(EX + "p"), RDFS.domain)) == [URIRef(EX + "A")]


@pytest.mark.parametrize("sheet,column", [("object_properties", "domain_mode"),
                                            ("object_properties", "range_mode"),
                                            ("data_properties", "domain_mode")])
def test_invalid_mode(sheet, column):
    value = project()
    value[sheet][0][column] = "exclusive"
    with pytest.raises(ValueError, match=rf"{sheet} row 1: invalid {column}"):
        gen.build_from_rows(value)


@pytest.mark.parametrize("sheet,column,field,expected", [
    ("classes", "parent", "ex:contains", "class"),
    ("classes", "disjointWith", "xsd:string", "class"),
    ("object_properties", "domain", "ex:area", "class"),
    ("object_properties", "range", "xsd:string", "class"),
    ("data_properties", "domain", "ex:contains", "class"),
    ("data_properties", "range_datatype", "ex:Room", "datatype"),
    ("object_properties", "parent", "ex:area", "object property"),
    ("object_properties", "inverseOf", "ex:Room", "object property"),
    ("data_properties", "parent", "ex:contains", "data property"),
])
def test_dl_term_reference_errors(sheet, column, field, expected):
    value = project()
    value[sheet][0][column] = field
    article = "an" if expected.startswith("object ") else "a"
    with pytest.raises(ValueError, match=rf"{sheet} row 1: {column}: .*must be {article} {expected}"):
        gen.build_from_rows(value)


@pytest.mark.parametrize("property_id,constraint,filler,qualifier,expected", [
    ("ex:Room", "owl:cardinality", "1", {}, "property"),
    ("ex:contains", "owl:someValuesFrom", "ex:area", {}, "class"),
    ("ex:contains", "owl:allValuesFrom", "xsd:string", {}, "class"),
    ("ex:area", "owl:someValuesFrom", "ex:Room", {}, "datatype"),
    ("ex:area", "owl:hasValue", "ex:Room", {}, "literal"),
    ("ex:contains", "owl:hasValue", "5", {}, "IRI"),
    ("ex:contains", "owl:cardinality", "1", {"onDataRange": "xsd:string"}, "onDataRange"),
    ("ex:area", "owl:cardinality", "1", {"onDataRange": "ex:Room"}, "datatype"),
    ("ex:contains", "owl:cardinality", "1", {"onClass": "ex:area"}, "class"),
])
def test_dl_restriction_errors(property_id, constraint, filler, qualifier, expected):
    value = project(restrictions=[{"class_id": "ex:Room", "property": property_id,
                                   "constraint": constraint, "value": filler, **qualifier}])
    with pytest.raises(ValueError, match=rf"restrictions row 1: .*{expected}"):
        gen.build_from_rows(value)


def test_non_simple_and_contradictory_warnings(tmp_path, capsys):
    value = project(object_properties=[
        {"id": "ex:child", "parent": "ex:super", "inverseOf": "ex:inverse",
         "characteristics": ["owl:TransitiveProperty", "owl:FunctionalProperty"]},
        {"id": "ex:super", "characteristics": ["owl:FunctionalProperty"]},
        {"id": "ex:inverse", "characteristics": ["owl:InverseFunctionalProperty"]},
        {"id": "ex:both", "characteristics": ["owl:SymmetricProperty", "owl:AsymmetricProperty",
                                             "owl:ReflexiveProperty", "owl:IrreflexiveProperty"]},
    ], restrictions=[{"class_id": "ex:Room", "property": "ex:super",
                      "constraint": "owl:maxCardinality", "value": "2"}])
    warnings = []
    graph = gen.build_from_rows(value, warnings)
    assert len(graph) > 0
    assert any("object_properties row 1: non-simple" in warning for warning in warnings)
    assert any("object_properties row 2: non-simple" in warning for warning in warnings)
    assert any("object_properties row 3: non-simple" in warning for warning in warnings)
    assert any("restrictions row 1: non-simple" in warning for warning in warnings)
    assert sum("contradictory" in warning for warning in warnings) == 2
    path = save_json(tmp_path, value)
    out = tmp_path / "out.ttl"
    assert gen.main([str(path), str(out)]) == 0
    assert "warning: object_properties row 2:" in capsys.readouterr().err
    assert out.exists()
    from_json = []
    from_dispatch = []
    gen.build_from_json(path, from_json)
    gen.build(path, from_dispatch)
    assert from_json == from_dispatch == warnings
    with running_server() as base:
        status, _, body = post(base, "/api/validate", value)
        assert status == 200 and json.loads(body)["warnings"] == warnings
        status, headers, _ = post(base, "/api/ttl", value)
        assert status == 200 and json.loads(headers["X-Ontology-Warnings"]) == warnings


def test_warning_header_escapes_non_ascii():
    value = project(object_properties=[{"id": "ex:über", "characteristics":
                                         ["owl:TransitiveProperty", "owl:FunctionalProperty"]}])
    with running_server() as base:
        status, headers, _ = post(base, "/api/ttl", value)
    assert status == 200
    assert headers["X-Ontology-Warnings"].isascii()
    assert "über" in json.loads(headers["X-Ontology-Warnings"])[0]
