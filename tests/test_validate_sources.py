"""Multi-source SHACL validation: graph_from_statements, validate_sources and POST /api/validate-rules (issue #25)."""

from __future__ import annotations

import importlib.util
import json
import threading
from contextlib import contextmanager
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import pytest
from rdflib import BNode, Graph, Literal, URIRef
from rdflib.namespace import RDF, XSD

ROOT = Path(__file__).resolve().parent.parent
EX = "https://example.org/d#"
RDF_TYPE = str(RDF.type)


def _module(name: str, filename: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


gen = _module("generator_validate_tests", "simple-ontology-generator.py")
server_module = _module("gui_server_validate_tests", "gui-server.py")

PREFIXES = f"""@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix ex: <{EX}> .
"""
ROOM_RULES = PREFIXES + """
ex:RoomShape a sh:NodeShape ; sh:targetClass ex:Room ;
    sh:property [ sh:path ex:name ; sh:minCount 1 ] .
"""
INVERSE_RULES = PREFIXES + """
ex:RoomShape a sh:NodeShape ; sh:targetClass ex:Room ;
    sh:property [ sh:path [ sh:inversePath ex:hasRoom ] ; sh:minCount 1 ] .
"""
EMPTY_PROJECT = {"format": "simple-ontology/1",
                 "metadata": {"ontoIRI": "https://example.org/onto", "defaultPrefix": "ex",
                              "prefixes": [f"ex={EX}"]}}


def room_triples(*labels: str, named: bool = False) -> list:
    triples = []
    for label in labels:
        triples.append([label, RDF_TYPE, EX + "Room"])
        if named:
            triples.append([label, EX + "name", {"lexical": "x"}])
    return triples


def rule_set(text: str, id: str = "rules-a", **extra) -> dict:
    return {"id": id, "name": id, "format": "ttl", "text": text, **extra}


def validate(triples, rule_sets, project=None, **kwargs) -> dict:
    return gen.validate_sources(project or EMPTY_PROJECT, gen.graph_from_statements(triples), rule_sets, **kwargs)


# ---- graph_from_statements -------------------------------------------------------------


def test_blank_node_labels_are_kept():
    graph = gen.graph_from_statements([["_:b1", EX + "p", "_:b2"]])
    assert (BNode("b1"), URIRef(EX + "p"), BNode("b2")) in graph


def test_literals_keep_their_lexical_form_and_language():
    graph = gen.graph_from_statements([
        [EX + "a", EX + "price", {"lexical": "20.00", "datatype": str(XSD.decimal)}],
        [EX + "a", EX + "count", {"lexical": "007", "datatype": str(XSD.integer)}],
        [EX + "a", EX + "label", {"lexical": "Raum", "lang": "de"}],
    ])
    price = graph.value(URIRef(EX + "a"), URIRef(EX + "price"))
    count = graph.value(URIRef(EX + "a"), URIRef(EX + "count"))
    label = graph.value(URIRef(EX + "a"), URIRef(EX + "label"))
    assert (str(price), price.datatype) == ("20.00", XSD.decimal)
    assert (str(count), count.datatype) == ("007", XSD.integer)
    assert (str(label), label.language) == ("Raum", "de")


@pytest.mark.parametrize("triples", [
    "not a list",
    [[EX + "a", EX + "p"]],
    [[EX + "a", {"lexical": "p"}, EX + "b"]],
    [[EX + "a", EX + "p", "https://example.org/has space"]],
])
def test_invalid_statements_raise_value_error(triples):
    with pytest.raises(ValueError):
        gen.graph_from_statements(triples)


# ---- identity of results ---------------------------------------------------------------


def test_two_blank_node_rooms_give_two_results_with_distinct_focus_ids():
    report = validate(room_triples("_:b1", "_:b2"), [rule_set(ROOM_RULES)])
    assert report["total"] == 2
    assert sorted(r["focusId"] for r in report["results"]) == ["_:b1", "_:b2"]


def test_keys_are_stable_when_the_same_rules_are_parsed_twice():
    triples = room_triples("_:b1", EX + "r2")
    first = validate(triples, [rule_set(ROOM_RULES)])["results"]
    second = validate(triples, [rule_set(ROOM_RULES)])["results"]
    assert len(first) == 2
    assert sorted(r["key"] for r in first) == sorted(r["key"] for r in second)
    assert sorted(r["shapeKey"] for r in first) == sorted(r["shapeKey"] for r in second)


def test_inline_property_shape_key_names_owner_and_path():
    result = validate(room_triples(EX + "r"), [rule_set(ROOM_RULES)])["results"][0]
    assert EX + "RoomShape" in result["shapeKey"]
    assert EX + "name" in result["shapeKey"]


def test_inverse_path_is_shown_with_a_caret():
    result = validate(room_triples(EX + "r"), [rule_set(INVERSE_RULES)])["results"][0]
    assert f"^{EX}hasRoom" in result["shapeKey"]


# ---- sources that cannot run -----------------------------------------------------------


@pytest.mark.parametrize("bad, status", [("", "missing"), ("this is ( not turtle", "error")])
def test_unusable_rule_set_makes_the_report_incomplete(bad, status):
    good = rule_set(ROOM_RULES, id="good")
    report = validate(room_triples(EX + "r", named=True), [good, rule_set(bad, id="bad")])
    by_id = {s["id"]: s for s in report["sources"]}
    assert by_id["good"]["status"] == "ok" and by_id["good"]["total"] == 0
    assert by_id["bad"]["status"] == status
    assert report["complete"] is False
    assert report["conforms"] is False


def test_rule_file_without_an_ontology_header_runs():
    assert "owl:Ontology" not in ROOM_RULES
    report = validate(room_triples(EX + "r"), [rule_set(ROOM_RULES)])
    assert report["sources"][0]["status"] == "ok"
    assert report["counts"]["Violation"] == 1


# ---- project shapes and external rules -------------------------------------------------


def shaped_project() -> dict:
    return {**EMPTY_PROJECT,
            "classes": [{"id": "ex:Room"}],
            "data_properties": [{"id": "ex:name", "range_datatype": "xsd:string"}],
            "node_shapes": [{"id": "ex:RoomNameShape", "targetClass": ["ex:Room"]}],
            "property_shapes": [{"shape": "ex:RoomNameShape", "path": "ex:name", "minCount": "1"}]}


def test_project_shapes_and_rule_set_run_as_separate_sources():
    report = validate(room_triples(EX + "r"), [rule_set(ROOM_RULES, id="ext")], project=shaped_project())
    assert {s["id"] for s in report["sources"]} == {"project", "ext"}
    by_source = {r["source"]: r for r in report["results"]}
    assert set(by_source) == {"project", "ext"}
    project_shape = by_source["project"]["shape"]
    assert project_shape is not None and set(project_shape) == {"sheet", "row"}
    assert by_source["ext"]["shape"] is None


def test_ontology_target_validates_the_ontology_graph():
    rules = PREFIXES + """
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
ex:LabelShape a sh:NodeShape ; sh:targetClass owl:Class ;
    sh:property [ sh:path rdfs:label ; sh:minCount 1 ] .
"""
    project = {**EMPTY_PROJECT, "classes": [{"id": "ex:Plain"}, {"id": "ex:Named", "label_en": "Named"}]}
    report = server_module.validate_rules(
        {"target": "ontology", "project": project, "ruleSets": [rule_set(rules)]})
    assert report["target"] == "ontology"
    assert report["dataGraph"] == {"id": "ontology", "name": "Ontology"}
    assert [r["focusId"] for r in report["results"]] == [EX + "Plain"]


def test_no_rules_at_all_is_an_error():
    with pytest.raises(ValueError, match="no rules"):
        validate([], [], project=EMPTY_PROJECT)


def test_results_are_not_capped():
    report = validate(room_triples(*(f"_:r{i}" for i in range(1500))), [rule_set(ROOM_RULES)])
    assert report["total"] == len(report["results"]) == 1500
    assert report["counts"]["Violation"] == 1500


# ---- HTTP ------------------------------------------------------------------------------


@contextmanager
def running_server():
    server = server_module.create_server(0, {})
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}"
    finally:
        server.shutdown()
        server.server_close()


def post(base: str, body: dict) -> tuple[int, dict]:
    request = Request(base + "/api/validate-rules", data=json.dumps(body).encode(),
                      headers={"Content-Type": "application/json", "X-Ontology-Canvas": "1"}, method="POST")
    try:
        with urlopen(request) as response:
            return response.status, json.loads(response.read())
    except HTTPError as error:
        return error.code, json.loads(error.read())


def test_http_round_trip_and_malformed_request():
    request = {"target": "dataset", "project": EMPTY_PROJECT, "ruleSets": [rule_set(ROOM_RULES)],
               "dataset": {"id": "d1", "name": "Rooms", "triples": room_triples("_:b1")}}
    try:
        with running_server() as base:
            status, report = post(base, request)
            bad_status, bad = post(base, {**request, "target": "nope"})
    except PermissionError:
        pytest.skip("sockets are not available")
    assert status == 200
    assert report["dataGraph"] == {"id": "d1", "name": "Rooms"}
    assert report["total"] == 1 and report["results"][0]["focusId"] == "_:b1"
    assert bad_status == 400 and "target" in bad["error"]
