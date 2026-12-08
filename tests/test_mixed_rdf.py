"""Mixed RDF: one file with ontology, shapes and instance data, exported separately or combined (#24)."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import rdflib
from rdflib import BNode, Graph, Literal, URIRef
from rdflib.compare import isomorphic
from rdflib.namespace import RDF, SH, XSD

ROOT = Path(__file__).resolve().parent.parent
FIXTURE = ROOT / "tests" / "fixtures" / "mixed-building.ttl"
EX = "https://example.org/building#"


def module(name, filename):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / filename)
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result


gen = module("mixed_generator", "simple-ontology-generator.py")
server = module("mixed_server", "gui-server.py")


class Request:
    """A handler driven in memory."""
    _send_json = server.Handler._send_json

    def __init__(self, path, body, headers=None):
        self.path = path
        self.headers = {"Content-Length": str(len(body)), "X-Ontology-Canvas": "1", **(headers or {})}
        self.rfile = __import__("io").BytesIO(body)
        self.wfile = __import__("io").BytesIO()

    def send_response(self, status):
        self.status = status

    def send_header(self, name, value):
        pass

    def end_headers(self):
        pass

    def send_error(self, status):
        self.status = status


def post(path, body, headers=None):
    request = Request(path, body, headers)
    server.Handler.do_POST(request)
    return request.status, request.wfile.getvalue()


def import_file(data: bytes) -> dict:
    status, body = post("/api/import?format=ttl", data)
    assert status == 200, body
    return json.loads(body)


def export_part(project, part) -> Graph:
    status, body = post(f"/api/ttl?part={part}", json.dumps(project).encode())
    assert status == 200, body
    return Graph().parse(data=body.decode(), format="turtle")


def read_instances(text: str) -> Graph:
    return server.parse_instance_turtle(text.encode())[0]


def source_graph() -> Graph:
    graph, prefixes, _ = server.parse_instance_turtle(FIXTURE.read_bytes())
    for prefix, namespace in prefixes.items():
        graph.bind(prefix, namespace, override=True, replace=True)
    return graph


def test_preview_counts_every_statement_once():
    response = import_file(FIXTURE.read_bytes())
    counts = response["counts"]
    assert counts == {"ontology": 13, "shapes": 6, "instances": 16, "unassigned": 9, "loss": 0}
    assert sum(counts[k] for k in ("ontology", "shapes", "instances", "unassigned")) == len(source_graph())
    assert "ex:Room owl:hasKey _:b" in "\n".join(response["unassigned"])
    assert any(line.endswith("rdf:type owl:AllDifferent") for line in response["unassigned"])
    assert response["warnings"] == []
    assert [row["id"] for row in response["project"]["classes"]] == ["ex:Room", "ex:Sensor"]
    assert response["project"]["node_shapes"][0]["id"] == "ex:RoomShape"


def test_separate_exports_reproduce_the_file_except_unassigned_statements():
    response = import_file(FIXTURE.read_bytes())
    ontology = export_part(response["project"], "ontology")
    shapes = export_part(response["project"], "shapes")
    instances = read_instances(response["instances"])
    assert not any(str(p).startswith(str(SH)) for _, p, _ in ontology)
    assert {o for _, p, o in shapes if p == SH.targetClass} == {URIRef(EX + "Room")}
    exported = ontology + shapes + instances

    source = source_graph()
    unassigned = gen.split_mixed_graph(source)["unassigned"]
    assert isomorphic(without_shape_typing(exported), gen.subgraph(source, set(source) - unassigned))


def without_shape_typing(graph: Graph) -> Graph:
    """The graph without the type the generator adds to each anonymous property shape."""
    return gen.subgraph(graph, {t for t in graph if t[1:] != (RDF.type, SH.PropertyShape) or not isinstance(t[0], BNode)})


def test_instance_part_keeps_lexical_forms_and_datatypes():
    instances = read_instances(import_file(FIXTURE.read_bytes())["instances"])
    room = URIRef(EX + "room-101")
    value = {str(p).removeprefix(EX): o for p, o in instances.predicate_objects(room)}
    for name, lexical, datatype in (("capacity", "007", XSD.integer), ("inUse", "1", XSD.boolean),
                                    ("area", "20.00", XSD.decimal)):
        assert str(value[name]) == lexical and value[name].datatype == datatype
    labels = set(instances.objects(room, URIRef("http://www.w3.org/2000/01/rdf-schema#label")))
    assert Literal("会议室", lang="zh") in labels
    sensor = value["sensor"]
    mount = instances.value(sensor, URIRef(EX + "mountedOn"))
    assert instances.value(mount, URIRef(EX + "note")) == Literal("wall", lang="en")


def test_lexical_serializer_quotes_forms_a_bare_literal_would_change():
    graph = Graph()
    subject = URIRef(EX + "x")
    values = [Literal("1", datatype=XSD.boolean, normalize=False), Literal("007", datatype=XSD.integer, normalize=False),
              Literal(" 7", datatype=XSD.integer, normalize=False), Literal("2.", datatype=XSD.decimal, normalize=False),
              Literal("1.5", datatype=XSD.double, normalize=False), Literal("true", datatype=XSD.boolean)]
    for i, value in enumerate(values):
        graph.add((subject, URIRef(f"{EX}p{i}"), value))
    text = gen.serialize_turtle(graph, lexical=True)
    expected = {(str(v), v.datatype) for v in values}
    assert {(str(o), o.datatype) for o in read_instances(text).objects()} == expected
    # RDFLib's own parser reads a bare 007 as 7 even without normalizing: such forms are quoted.
    saved, rdflib.NORMALIZE_LITERALS = rdflib.NORMALIZE_LITERALS, False
    try:
        plain = Graph().parse(data=text, format="turtle")
    finally:
        rdflib.NORMALIZE_LITERALS = saved
    assert {(str(o), o.datatype) for o in plain.objects()} == expected


def test_ontology_without_instances_imports_as_before():
    project = {"metadata": {"ontoIRI": "https://example.org/onto", "prefix": "ex"},
               "classes": [{"id": "ex:A"}]}
    response = import_file(gen.serialize_turtle(gen.build_from_rows(project)).encode())
    assert response["counts"]["instances"] == response["counts"]["unassigned"] == 0
    assert response["instances"] == ""


def test_export_loss_lists_statements_the_project_writes_differently():
    project = {"metadata": {"ontoIRI": "https://example.org/onto", "prefix": "ex"}, "classes": [{"id": "ex:A"}]}
    graph = gen.build_from_rows(project)
    split = gen.split_mixed_graph(graph)
    assert split["loss"] == []
    # A dropped row is reported, not silently lost.
    assert len(gen._export_loss(split["ontology"], {**split["project"], "classes": []})) >= 1


def test_combined_export_is_one_file_that_splits_back():
    response = import_file(FIXTURE.read_bytes())
    project = json.dumps(response["project"]).encode()
    status, body = post("/api/combined", project + response["instances"].encode(),
                        {"X-Ontology-Project-Bytes": str(len(project))})
    assert status == 200, body
    again = import_file(body)
    counts = again["counts"]
    assert (counts["ontology"], counts["shapes"], counts["instances"], counts["unassigned"]) == (13, 7, 16, 0)  # plus the property shape's type
    assert isomorphic(read_instances(again["instances"]), read_instances(response["instances"]))


def test_ttl_part_is_validated():
    status, body = post("/api/ttl?part=abox", json.dumps({"metadata": {"ontoIRI": "https://e.org/o"}}).encode())
    assert status == 400 and "part" in json.loads(body)["error"]
