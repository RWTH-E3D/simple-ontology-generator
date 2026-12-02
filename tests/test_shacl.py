"""SHACL shapes: the node_shapes and property_shapes sheets (docs/json-format.md, "SHACL shapes")."""

from __future__ import annotations

import importlib.util
import json
from copy import deepcopy
from pathlib import Path

import pandas as pd
import pytest
from rdflib import BNode, Literal, URIRef
from rdflib.collection import Collection
from rdflib.namespace import RDF, SH, XSD

ROOT = Path(__file__).resolve().parent.parent
EX = "https://example.org/onto#"


def _module(name: str, filename: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


gen = _module("shacl_generator", "simple-ontology-generator.py")


def ex(name: str) -> URIRef:
    return URIRef(EX + name)


def project(**changes) -> dict:
    """A small ontology with one node shape, one inline and one shared property shape."""
    value = {
        "format": "simple-ontology/1",
        "metadata": {"ontoIRI": "https://example.org/onto", "defaultPrefix": "ex",
                     "prefixes": [f"ex={EX}"]},
        "classes": [{"id": "ex:Person"}, {"id": "ex:Organization"}],
        "object_properties": [{"id": "ex:worksFor", "domain": ["ex:Person"], "range": ["ex:Organization"]}],
        "data_properties": [{"id": "ex:name", "range_datatype": "xsd:string"},
                            {"id": "ex:age", "range_datatype": "xsd:integer"}],
        "node_shapes": [{"id": "ex:PersonShape", "targetClass": ["ex:Person"], "property": ["ex:NameShape"],
                         "severity": "sh:Warning", "name_en": "Person", "message_de": "Keine Person"}],
        "property_shapes": [
            {"id": "ex:NameShape", "path": "ex:name", "minCount": "1", "maxCount": "1",
             "datatype": "xsd:string", "pattern": "^[A-Z]", "flags": "i", "minLength": "2"},
            {"shape": "ex:PersonShape", "path": "ex:age", "datatype": "xsd:integer",
             "minInclusive": "0", "maxExclusive": "150", "message_en": "An age is 0 to 149."},
            {"shape": "ex:PersonShape", "path": "ex:worksFor", "class": ["ex:Organization"],
             "nodeKind": "sh:IRI", "in": ["ex:acme", "<https://example.org/other>"]},
        ],
    }
    value.update(changes)
    return value


def with_rows(sheet: str, *rows, base: dict | None = None) -> dict:
    value = deepcopy(base or project())
    value[sheet] = list(rows)
    return value


def build(value: dict, warnings: list | None = None):
    return gen.build_from_rows(value, warnings)


def owned(graph, shape: URIRef, path: URIRef):
    """The property shape of `shape` whose sh:path is `path`."""
    return next(node for node in graph.objects(shape, SH.property) if (node, SH.path, path) in graph)


def error(value: dict) -> str:
    with pytest.raises(ValueError) as caught:
        build(value)
    return str(caught.value)


# ---- serialization -------------------------------------------------------------------


def test_node_shape_triples():
    graph = build(project())
    shape = ex("PersonShape")
    assert (shape, RDF.type, SH.NodeShape) in graph
    assert (shape, SH.targetClass, ex("Person")) in graph
    assert (shape, SH.severity, SH.Warning) in graph
    assert (shape, SH.name, Literal("Person", lang="en")) in graph
    assert (shape, SH.message, Literal("Keine Person", lang="de")) in graph
    assert (shape, SH.property, ex("NameShape")) in graph
    assert len(set(graph.objects(shape, SH.property))) == 3


def test_named_property_shape_triples():
    graph = build(project())
    node = ex("NameShape")
    assert (node, RDF.type, SH.PropertyShape) in graph
    assert (node, SH.path, ex("name")) in graph
    for predicate, value in ((SH.minCount, 1), (SH.maxCount, 1), (SH.minLength, 2)):
        assert (node, predicate, Literal(value)) in graph
        assert Literal(value).datatype == XSD.integer
    assert (node, SH.datatype, XSD.string) in graph
    assert (node, SH.pattern, Literal("^[A-Z]")) in graph
    assert (node, SH.flags, Literal("i")) in graph


def test_inline_property_shapes_are_blank_nodes_of_their_node_shape():
    graph = build(project())
    age = owned(graph, ex("PersonShape"), ex("age"))
    assert isinstance(age, BNode)
    assert (age, RDF.type, SH.PropertyShape) in graph
    assert (age, SH.minInclusive, Literal(0)) in graph
    assert (age, SH.maxExclusive, Literal(150)) in graph
    assert (age, SH.message, Literal("An age is 0 to 149.", lang="en")) in graph
    works = owned(graph, ex("PersonShape"), ex("worksFor"))
    assert (works, SH["class"], ex("Organization")) in graph
    assert (works, SH.nodeKind, SH.IRI) in graph
    head = graph.value(works, SH["in"])
    assert list(Collection(graph, head)) == [ex("acme"), URIRef("https://example.org/other")]


def test_shared_property_shape_is_referenced_by_several_node_shapes():
    value = project()
    value["node_shapes"].append({"id": "ex:EmployeeShape", "targetSubjectsOf": ["ex:worksFor"],
                                 "property": ["ex:NameShape"]})
    graph = build(value)
    assert set(graph.subjects(SH.property, ex("NameShape"))) == {ex("PersonShape"), ex("EmployeeShape")}
    assert (ex("EmployeeShape"), SH.targetSubjectsOf, ex("worksFor")) in graph


def test_values_and_targets_take_literals_and_iris():
    value = project()
    value["node_shapes"][0].update(targetNode=['"literal; with semicolon"@en', "ex:alice", "42"],
                                   targetObjectsOf=["ex:worksFor"], deactivated="true")
    value["property_shapes"][1].update(hasValue='"2020-01-01"^^xsd:date', minInclusive="-1.5")
    graph = build(value)
    shape = ex("PersonShape")
    assert set(graph.objects(shape, SH.targetNode)) == {
        Literal("literal; with semicolon", lang="en"), ex("alice"), Literal(42)}
    assert (shape, SH.targetObjectsOf, ex("worksFor")) in graph
    assert (shape, SH.deactivated, Literal(True)) in graph
    age = owned(graph, shape, ex("age"))
    assert (age, SH.hasValue, Literal("2020-01-01", datatype=XSD.date)) in graph
    assert (age, SH.minInclusive, Literal("-1.5", datatype=XSD.decimal)) in graph


def test_in_list_keeps_quoted_semicolons_in_a_workbook_cell():
    value = project()
    value["property_shapes"][2]["in"] = '"a; b"; "c"; ex:d'
    graph = build(value)
    head = graph.value(owned(graph, ex("PersonShape"), ex("worksFor")), SH["in"])
    assert list(Collection(graph, head)) == [Literal("a; b"), Literal("c"), ex("d")]


def test_a_node_shape_may_share_its_iri_with_a_class():
    """An implicit class target: the class itself is the shape."""
    value = project()
    value["node_shapes"].append({"id": "ex:Organization"})
    warnings: list[str] = []
    graph = build(value, warnings)
    assert (ex("Organization"), RDF.type, SH.NodeShape) in graph
    assert not any("no target" in warning for warning in warnings)


def test_shape_nodes_map_every_shape_to_its_row():
    nodes: dict = {}
    graph = gen.build_from_rows(project(), shape_nodes=nodes)
    assert nodes[ex("PersonShape")] == ("node_shapes", 1)
    assert nodes[ex("NameShape")] == ("property_shapes", 1)
    assert nodes[owned(graph, ex("PersonShape"), ex("age"))] == ("property_shapes", 2)


def test_project_without_shapes_writes_no_shacl():
    value = project()
    del value["node_shapes"], value["property_shapes"]
    graph = build(value)
    assert not any(str(p).startswith(str(SH)) or str(o).startswith(str(SH)) for _, p, o in graph)


def test_exports_bind_the_sh_prefix():
    assert "sh=http://www.w3.org/ns/shacl#" in gen.exported_prefixes([])
    assert gen.exported_prefixes(["sh=http://www.w3.org/ns/shacl#"]).count("sh=http://www.w3.org/ns/shacl#") == 1


def test_turtle_output_declares_sh():
    data = build(project()).serialize(format="turtle")
    assert "@prefix sh: <http://www.w3.org/ns/shacl#>" in data


# ---- errors --------------------------------------------------------------------------


@pytest.mark.parametrize(("sheet", "row", "message"), [
    ("node_shapes", {"targetClass": ["ex:Person"]}, "node_shapes row 1: missing id"),
    ("node_shapes", {"id": "ex:S", "property": ["ex:Missing"]},
     "node_shapes row 1: property: 'ex:Missing' is not a property shape of this project"),
    ("node_shapes", {"id": "ex:S", "targetClass": ["ex:name"]},
     "node_shapes row 1: targetClass: 'ex:name' must be a class"),
    ("node_shapes", {"id": "ex:S", "targetSubjectsOf": ["ex:Person"]},
     "node_shapes row 1: targetSubjectsOf: 'ex:Person' is a class, not a property"),
    ("node_shapes", {"id": "ex:S", "severity": "sh:Fatal"},
     "node_shapes row 1: severity: expected sh:Violation, sh:Warning, sh:Info, got 'sh:Fatal'"),
    ("node_shapes", {"id": "ex:S", "deactivated": "yes"},
     "node_shapes row 1: deactivated: expected true or false, got 'yes'"),
    ("node_shapes", {"id": "ex:S", "message_english": "x"},
     "node_shapes row 1: invalid language tag in column 'message_english'"),
    ("node_shapes", {"id": "ex:name"},
     "node_shapes row 1: id 'ex:name' is already defined in data_properties"),
    ("node_shapes", {"id": "nope:S"}, "node_shapes row 1: Unknown prefix 'nope'"),
])
def test_node_shape_errors(sheet, row, message):
    value = with_rows(sheet, row)
    value["property_shapes"] = [r for r in value["property_shapes"] if r.get("id")]
    assert message in error(value)


@pytest.mark.parametrize(("row", "message"), [
    ({"path": "ex:name"}, "a property shape without an id needs its node shape in the shape column"),
    ({"shape": "ex:Unknown", "path": "ex:name"}, "shape: 'ex:Unknown' is not a node shape of this project"),
    ({"shape": "ex:PersonShape"}, "path is missing"),
    ({"shape": "ex:PersonShape", "path": "ex:Person"}, "path: 'ex:Person' is a class, not a property"),
    ({"shape": "ex:PersonShape", "path": "xsd:string"}, "path: 'xsd:string' is a datatype, not a property"),
    ({"shape": "ex:PersonShape", "path": "ex:name", "datatype": "ex:Person"},
     "datatype: 'ex:Person' must be a datatype"),
    ({"shape": "ex:PersonShape", "path": "ex:worksFor", "class": ["xsd:string"]},
     "class: 'xsd:string' must be a class"),
    ({"shape": "ex:PersonShape", "path": "ex:name", "nodeKind": "sh:Thing"}, "nodeKind: expected one of sh:IRI"),
    ({"shape": "ex:PersonShape", "path": "ex:name", "minCount": "-1"},
     "minCount: expected a non-negative integer, got '-1'"),
    ({"shape": "ex:PersonShape", "path": "ex:name", "maxLength": "1.5"},
     "maxLength: expected a non-negative integer, got '1.5'"),
    ({"shape": "ex:PersonShape", "path": "ex:name", "minInclusive": "ex:zero"}, "minInclusive: expected a literal"),
    ({"shape": "ex:PersonShape", "path": "ex:name", "flags": "i"}, "flags: flags need a pattern"),
    ({"shape": "ex:PersonShape", "path": "ex:name", "pattern": "a", "flags": "g"},
     "flags: expected letters from 'smixq', got 'g'"),
    ({"shape": "ex:PersonShape", "path": "ex:name", "in": ["red"]},
     "in: 'red' is neither a CURIE/IRI nor a literal; write text as \"quoted\""),
    ({"shape": "ex:PersonShape", "path": "ex:name", "hasValue": '"x'}, "hasValue: "),
    ({"shape": "ex:PersonShape", "path": "ex:name", "maxCount": ["1", "2"]},
     "single-valued column 'maxCount' must have at most one value"),
])
def test_property_shape_errors(row, message):
    value = project()
    value["property_shapes"].append(row)
    found = error(value)
    assert found.startswith("property_shapes row 4: ")
    assert message in found


def test_duplicate_shape_ids_across_both_sheets():
    value = project()
    value["property_shapes"].append({"id": "ex:PersonShape", "path": "ex:name"})
    assert "property_shapes row 4: duplicate id 'ex:PersonShape' (already defined in node_shapes row 1)" in error(value)


# ---- warnings ------------------------------------------------------------------------


def test_warnings_for_shapes_that_check_nothing_or_cannot_conform():
    value = project()
    value["node_shapes"].append({"id": "ex:Lonely"})
    value["property_shapes"].append({"id": "ex:Unused", "path": "ex:name"})
    value["property_shapes"][0]["minCount"] = "3"
    value["property_shapes"][1]["note_en"] = "ignored"
    value["property_shapes"][2]["note_en"] = "ignored"
    warnings: list[str] = []
    build(value, warnings)
    assert warnings == [
        "property_shapes row 2: column 'note_en' ignored (not a known property_shapes column)",
        "node_shapes row 2: node shape 'ex:Lonely' has no target (targetClass, targetNode, "
        "targetSubjectsOf or targetObjectsOf), so it checks nothing",
        "property_shapes row 1: property shape 'ex:NameShape' has minCount 3 > maxCount 1; no value can conform",
        "property_shapes row 4: property shape 'ex:Unused' is not used by a node shape and has no target, "
        "so it checks nothing",
    ]


def test_a_targeted_standalone_property_shape_is_not_unused():
    value = project()
    value["property_shapes"].append({"id": "ex:Standalone", "path": "ex:name", "targetClass": ["ex:Person"]})
    warnings: list[str] = []
    build(value, warnings)
    assert warnings == []


# ---- workbook and JSON conversion ---------------------------------------------------------


def _workbook(tmp_path, value: dict) -> Path:
    path = tmp_path / "shapes.xlsx"
    with pd.ExcelWriter(path) as writer:
        metadata = {key: "; ".join(item) if isinstance(item, list) else item for key, item in value["metadata"].items()}
        pd.DataFrame([metadata]).to_excel(writer, sheet_name="metadata", index=False)
        for sheet in gen.ALL_SHEETS[1:]:
            rows = [{key: "; ".join(item) if isinstance(item, list) else item for key, item in row.items()}
                    for row in value.get(sheet, [])]
            if rows:  # optional sheets without rows are left out
                pd.DataFrame(rows).to_excel(writer, sheet_name=sheet, index=False)
    return path


def test_workbook_and_json_build_the_same_shapes(tmp_path):
    from rdflib.compare import isomorphic
    value = project()
    value["property_shapes"][2]["in"] = ['"a; b"', "ex:d"]
    workbook = _workbook(tmp_path, value)
    assert isomorphic(gen.build_from_excel(workbook), build(value))
    out = tmp_path / "shapes.json"
    assert gen.main([str(workbook), str(out)]) == 0
    converted = json.loads(out.read_text(encoding="utf-8"))
    assert converted["property_shapes"][2]["in"] == ['"a; b"', "ex:d"]
    assert converted["node_shapes"][0]["name_en"] == "Person"
    assert converted["node_shapes"][0]["property"] == ["ex:NameShape"]
    assert "sh=http://www.w3.org/ns/shacl#" in converted["metadata"]["prefixes"]
    assert isomorphic(gen.build_from_rows(converted), build(value))


def test_workbook_property_shapes_need_a_path_column(tmp_path):
    value = project()
    value["property_shapes"] = [{"id": "ex:NameShape", "datatype": "xsd:string"}]
    with pytest.raises(ValueError, match="property_shapes: missing required column 'path'"):
        gen.load_excel(_workbook(tmp_path, value))


# ---- import (RDF -> JSON) -----------------------------------------------------------------


def round_trip(graph):
    """Import a graph and build it again: the same graph, nothing reported as not imported."""
    from rdflib.compare import graph_diff, isomorphic, to_isomorphic
    warnings: list[str] = []
    imported = gen.import_graph(graph, warnings)
    rebuilt = gen.build_from_rows(imported)
    if not isomorphic(graph, rebuilt):
        _, lost, added = graph_diff(to_isomorphic(graph), to_isomorphic(rebuilt))
        raise AssertionError(f"lost: {sorted(map(str, lost))}\nadded: {sorted(map(str, added))}")
    assert warnings == []
    return imported


def test_import_round_trips_the_generated_shapes():
    value = project()
    value["node_shapes"][0].update(targetNode=['"x; y"@en', "ex:alice", "7"], deactivated="true",
                                   description="untagged text")
    value["property_shapes"][1].update(hasValue='"2020-01-01"^^xsd:date', minInclusive="-1.5",
                                       severity="sh:Info", flags="", pattern="^\\d+$")
    value["property_shapes"].append({"id": "ex:Standalone", "path": "ex:name", "targetClass": ["ex:Person"],
                                     "targetObjectsOf": ["ex:worksFor"], "in": ['"a"', "true", "2.5"]})
    imported = round_trip(build(value))
    person = next(row for row in imported["node_shapes"] if row["id"] == "ex:PersonShape")
    assert person["targetClass"] == ["ex:Person"] and person["severity"] == "sh:Warning"
    assert person["property"] == ["ex:NameShape"] and person["deactivated"] == "true"
    assert person["name_en"] == "Person" and person["message_de"] == "Keine Person"
    assert person["description"] == "untagged text"
    inline = [row for row in imported["property_shapes"] if row["shape"] == "ex:PersonShape"]
    assert sorted(row["path"] for row in inline) == ["ex:age", "ex:worksFor"]
    age = next(row for row in inline if row["path"] == "ex:age")
    assert age["id"] == "" and age["hasValue"] == '"2020-01-01"^^xsd:date' and age["minInclusive"] == "-1.5"
    assert age["pattern"] == "^\\d+$" and age["maxExclusive"] == "150" and age["severity"] == "sh:Info"
    works = next(row for row in inline if row["path"] == "ex:worksFor")
    assert works["in"] == ["ex:acme", "https://example.org/other"] and works["nodeKind"] == "sh:IRI"
    standalone = next(row for row in imported["property_shapes"] if row["id"] == "ex:Standalone")
    assert standalone["in"] == ['"a"', "true", "2.5"] and standalone["targetObjectsOf"] == ["ex:worksFor"]
    assert "sh=http://www.w3.org/ns/shacl#" not in imported["metadata"]["prefixes"]  # a built-in


def test_import_round_trips_the_example_template():
    imported = round_trip(gen.build_from_json(ROOT / "data" / "example.json"))
    assert [row["id"] for row in imported["node_shapes"]] == ["ex:RoomShape"]
    assert len(imported["property_shapes"]) == 3


def test_import_reads_a_class_that_is_also_a_node_shape():
    value = project()
    value["node_shapes"].append({"id": "ex:Organization", "property": ["ex:NameShape"]})
    imported = round_trip(build(value))
    assert [row["id"] for row in imported["classes"]] == ["ex:Organization", "ex:Person"]
    organization = next(row for row in imported["node_shapes"] if row["id"] == "ex:Organization")
    assert organization["property"] == ["ex:NameShape"]
    assert next(row for row in imported["classes"] if row["id"] == "ex:Organization")["annotations"] == []


EXTERNAL = """
@prefix ex: <https://example.org/onto#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .

<https://example.org/onto> a owl:Ontology .
ex:Person a owl:Class .
ex:PersonShape a sh:NodeShape ;
    sh:targetClass ex:Person ;
    sh:closed true ;
    sh:property [ sh:path ex:name ; sh:minCount 1 ; sh:datatype xsd:string ] ,
                [ sh:path [ sh:inversePath ex:knows ] ; sh:minCount 1 ] ,
                [ sh:path ex:email ; sh:or ( [ sh:datatype xsd:string ] [ sh:nodeKind sh:IRI ] ) ] .
"""


def test_import_maps_the_v1_subset_and_reports_the_rest():
    from rdflib import Graph
    warnings: list[str] = []
    imported = gen.import_graph(Graph().parse(data=EXTERNAL, format="turtle"), warnings)
    rows = imported["property_shapes"]
    assert [(row["shape"], row["path"]) for row in rows] == [("ex:PersonShape", "ex:email"), ("ex:PersonShape", "ex:name")]
    name = next(row for row in rows if row["path"] == "ex:name")
    assert name["minCount"] == "1" and name["datatype"] == "xsd:string"
    reported = "\n".join(warnings)
    assert "shacl#closed" in reported           # a node-shape parameter outside v1
    assert "shacl#inversePath" in reported      # a complex path: its whole property shape
    assert "shacl#or" in reported               # a nested shape inside a property shape
    assert warnings[-1].startswith("not imported: ") and warnings[-1].endswith(" triple(s) total")
    # The imported part builds; untyped blank-node property shapes gain a type.
    graph = gen.build_from_rows(imported)
    assert (ex("PersonShape"), SH.targetClass, ex("Person")) in graph


def test_import_skips_counts_that_would_change_their_datatype():
    from rdflib import Graph
    data = EXTERNAL.replace("sh:minCount 1 ; sh:datatype", 'sh:minCount "1"^^xsd:nonNegativeInteger ; sh:datatype')
    warnings: list[str] = []
    imported = gen.import_graph(Graph().parse(data=data, format="turtle"), warnings)
    name = next(row for row in imported["property_shapes"] if row["path"] == "ex:name")
    assert name["minCount"] == ""
    assert any("shacl#minCount" in warning and "nonNegativeInteger" in warning for warning in warnings)


# ---- validation (/api/validate-shacl) -----------------------------------------------------

server = _module("shacl_server", "gui-server.py")
DATA = """@prefix ex: <https://example.org/onto#> .
ex:ann a ex:Person ; ex:name "Ann" ; ex:age 200 .
ex:bob a ex:Student ; ex:worksFor ex:acme .
"""


def validation_project() -> dict:
    value = project()
    value["classes"].append({"id": "ex:Student", "parent": ["ex:Person"]})
    return value


def validate(data: str = DATA, **request):
    return server.validate_shacl({"project": validation_project(), "data": data, "format": "ttl", **request})


def test_validation_reports_results_with_their_shape_rows():
    report = validate()
    assert report["conforms"] is False
    assert report["counts"] == {"Violation": 3, "Warning": 0, "Info": 0} and report["total"] == 3
    by_path = {result["path"]: result for result in report["results"]}
    age = by_path["ex:age"]
    assert age == {"severity": "Violation", "focusNode": "ex:ann", "path": "ex:age", "value": '"200"^^xsd:integer',
                   "message": "An age is 0 to 149.", "constraint": "MaxExclusive",
                   "shape": {"sheet": "property_shapes", "row": 2}, "shapeId": ""}
    assert by_path["ex:name"]["focusNode"] == "ex:bob" and by_path["ex:name"]["constraint"] == "MinCount"
    assert by_path["ex:name"]["shape"] == {"sheet": "property_shapes", "row": 1}
    assert by_path["ex:name"]["shapeId"] == "ex:NameShape"
    assert by_path["ex:worksFor"]["constraint"] == "Class"


def test_validation_without_the_ontology_does_not_see_sub_classes():
    """ex:bob is an ex:Student; only the ontology's rdfs:subClassOf makes him an ex:Person target."""
    report = validate(includeOntology=False)
    assert [result["focusNode"] for result in report["results"]] == ["ex:ann"]
    assert report["includeOntology"] is False


def test_conforming_data_and_warnings_only():
    good = """@prefix ex: <https://example.org/onto#> .
    ex:ann a ex:Person ; ex:name "Ann" ; ex:age 30 ; ex:worksFor ex:acme .
    ex:acme a ex:Organization ."""
    assert validate(good)["conforms"] is True
    value = validation_project()
    value["property_shapes"][1]["severity"] = "sh:Warning"
    report = server.validate_shacl({"project": value, "data": good.replace("30", "300"), "format": "ttl"})
    assert report["counts"] == {"Violation": 0, "Warning": 1, "Info": 0}
    assert report["conforms"] is False  # SHACL: every result, of any severity, breaks conformance


def test_validation_reads_other_rdf_formats():
    nt = ('<https://example.org/onto#ann> <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> '
          '<https://example.org/onto#Person> .\n')
    assert validate(nt, format="nt")["counts"]["Violation"] == 1   # no name


@pytest.mark.parametrize(("request_value", "message"), [
    ({"data": DATA, "format": "ttl"}, 'must be an object with a "project" object'),
    ({"project": {}, "data": "  ", "format": "ttl"}, "Choose a data file to validate"),
    ({"project": {}, "data": DATA}, "needs the data format"),
    ({"project": {}, "data": DATA, "format": "ttl", "includeOntology": "yes"}, "includeOntology must be true or false"),
    ({"project": {"metadata": {"ontoIRI": "https://example.org/o"}}, "data": DATA, "format": "ttl"},
     "The project has no SHACL shapes yet"),
])
def test_validation_request_errors(request_value, message):
    with pytest.raises(ValueError, match=message):
        server.validate_shacl(request_value)


def test_validation_data_errors():
    with pytest.raises(ValueError, match="Unsupported data format 'csv'"):
        validate(format="csv")
    with pytest.raises(ValueError, match="Could not parse the data as turtle"):
        validate("ex:ann a ex:Person .")   # undeclared prefix
    with pytest.raises(ValueError, match="remote JSON-LD contexts are not supported"):
        validate('{"@context": "https://example.org/context.jsonld", "@id": "x"}', format="jsonld")
    value = validation_project()
    value["property_shapes"][0]["datatype"] = "ex:Person"
    with pytest.raises(ValueError, match="property_shapes row 1: datatype"):
        server.validate_shacl({"project": value, "data": DATA, "format": "ttl"})


def test_validate_shacl_endpoint():
    import threading
    from urllib.error import HTTPError
    from urllib.request import Request, urlopen
    try:
        http = server.create_server(0)
    except PermissionError:
        pytest.skip("sockets are not allowed here")
    thread = threading.Thread(target=http.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{http.server_port}/api/validate-shacl"

    def post(value, headers=None):
        request = Request(base, data=json.dumps(value).encode(), method="POST",
                          headers={"Content-Type": "application/json", **({"X-Ontology-Canvas": "1"} if headers is None else headers)})
        try:
            with urlopen(request) as response:
                return response.status, json.loads(response.read())
        except HTTPError as error:
            return error.code, json.loads(error.read())

    try:
        status, report = post({"project": validation_project(), "data": DATA, "format": "ttl"})
        assert status == 200 and report["counts"]["Violation"] == 3
        status, body = post({"project": validation_project(), "data": "", "format": "ttl"})
        assert status == 400 and "Choose a data file" in body["error"]
        status, body = post({"project": validation_project(), "data": DATA, "format": "ttl"}, headers={})
        assert status == 403
    finally:
        http.shutdown()
        http.server_close()
        thread.join()


# ---- command line: --validate-data -----------------------------------------------------------


def _cli(tmp_path, value: dict, data: str, *extra: str, output: str = "out.ttl"):
    source = tmp_path / "project.json"
    source.write_text(json.dumps(value), encoding="utf-8")
    (tmp_path / "data.ttl").write_text(data, encoding="utf-8")
    return gen.main([str(source), str(tmp_path / output), "--validate-data", str(tmp_path / "data.ttl"), *extra])


def test_cli_validates_data_and_exits_3_when_it_does_not_conform(tmp_path, capsys):
    assert _cli(tmp_path, validation_project(), DATA) == gen.EXIT_NOT_CONFORMING
    out = capsys.readouterr().out.splitlines()
    assert out[0].startswith("Wrote ") and (tmp_path / "out.ttl").exists()   # written anyway
    assert out[1] == (f"Validated {tmp_path / 'data.ttl'} (5 triples, ontology added): does not conform — "
                      "3 violations, 0 warnings, 0 info")
    assert "  violation: ex:ann ex:age = \"200\"^^xsd:integer: An age is 0 to 149. (MaxExclusive; property_shapes row 2)" in out
    assert any(line.startswith("  violation: ex:bob ex:name: ") and line.endswith("(MinCount; property_shapes row 1)") for line in out)


def test_cli_conforming_data_and_data_only(tmp_path, capsys):
    good = '@prefix ex: <https://example.org/onto#> .\nex:ann a ex:Person ; ex:name "Ann" .\n'
    assert _cli(tmp_path, validation_project(), good) == 0
    assert "conforms — 0 violations, 0 warnings, 0 info" in capsys.readouterr().out
    # ex:bob is an ex:Student: only the ontology's rdfs:subClassOf makes him a target.
    assert _cli(tmp_path, validation_project(), DATA, "--data-only", "--force") == gen.EXIT_NOT_CONFORMING
    out = capsys.readouterr().out
    assert "(5 triples, data only): does not conform — 1 violation, 0 warnings, 0 info" in out and "ex:bob" not in out


def test_cli_validates_after_writing_a_json_project(tmp_path, capsys):
    assert _cli(tmp_path, validation_project(), DATA, output="out.json") == gen.EXIT_NOT_CONFORMING
    out = capsys.readouterr().out
    assert "(JSON project)" in out and "does not conform" in out


def test_cli_validate_data_errors_write_nothing(tmp_path, capsys):
    assert gen.main([str(ROOT / "data/example.json"), str(tmp_path / "a.ttl"), "--validate-data", str(tmp_path / "none.ttl")]) == 1
    assert "data file" in capsys.readouterr().err and not (tmp_path / "a.ttl").exists()
    (tmp_path / "bad.ttl").write_text("ex:a a ex:B .", encoding="utf-8")
    assert gen.main([str(ROOT / "data/example.json"), str(tmp_path / "a.ttl"), "--validate-data", str(tmp_path / "bad.ttl")]) == 1
    assert "Could not parse" in capsys.readouterr().err and not (tmp_path / "a.ttl").exists()
    assert gen.main([str(ROOT / "data/example.json"), str(tmp_path / "a.ttl"), "--data-only"]) == 1
    assert "--data-only only applies together with --validate-data" in capsys.readouterr().err
    (tmp_path / "onto.ttl").write_text(build(project()).serialize(format="turtle"), encoding="utf-8")
    assert gen.main([str(tmp_path / "onto.ttl"), str(tmp_path / "a.json"), "--validate-data", str(tmp_path / "bad.ttl")]) == 1
    assert "needs a JSON project or an Excel workbook" in capsys.readouterr().err


def test_cli_project_without_shapes(tmp_path, capsys):
    value = validation_project()
    del value["node_shapes"], value["property_shapes"]
    assert _cli(tmp_path, value, DATA) == 1
    assert "The project has no SHACL shapes yet" in capsys.readouterr().err


def test_cli_report_is_capped(tmp_path):
    report = {"conforms": False, "dataTriples": 1, "includeOntology": True, "total": 3,
              "counts": {"Violation": 3, "Warning": 0, "Info": 0},
              "results": [{"severity": "Violation", "focusNode": f"ex:n{i}", "path": "", "value": "", "message": "m",
                           "constraint": "MinCount", "shape": None, "shapeId": "ex:S"} for i in range(3)]}
    lines = gen.format_validation(report, "d.ttl", limit=2)
    assert lines[1:] == ["  violation: ex:n0: m (MinCount; ex:S)", "  violation: ex:n1: m (MinCount; ex:S)",
                         "  … 1 more result(s) not shown"]


def test_cli_example_and_sample_data_match_the_help_guide(tmp_path, capsys):
    """docs/help.md shows this run's output."""
    data = ROOT / "tests/fixtures/shacl-rooms.ttl"
    assert gen.main([str(ROOT / "data/example.xlsx"), str(tmp_path / "example.ttl"), "--validate-data", str(data)]) == 3
    out = capsys.readouterr().out.splitlines()
    help_text = (ROOT / "docs/help.md").read_text(encoding="utf-8")
    assert out[0].replace(str(tmp_path), "/tmp") in help_text
    assert out[1].replace(str(data), "tests/fixtures/shacl-rooms.ttl") in help_text
    for line in out[2:4]:
        assert line in help_text
