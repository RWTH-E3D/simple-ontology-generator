"""RDF import and round-trip tests."""

from __future__ import annotations

import importlib.util
import io
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from copy import deepcopy
from contextlib import contextmanager
from pathlib import Path

import pandas as pd
import pytest
from openpyxl import load_workbook
from rdflib import BNode, Graph, Literal, URIRef
from rdflib.compare import graph_diff, isomorphic, to_isomorphic
from rdflib.namespace import DCTERMS, OWL, RDF, RDFS, SKOS, XSD

ROOT = Path(__file__).resolve().parent.parent


def module(name, filename):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / filename)
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result


gen = module("import_generator", "simple-ontology-generator.py")
server = module("import_server", "gui-server.py")
BASE = "https://example.org/test/"


def complete_project():
    return {
        "format": "simple-ontology/1",
        "metadata": {
            "title": "Complete", "description": "Example", "prefix": "ex", "ontoIRI": BASE,
            "versionInfo": "0.10", "externalPrefixes": ["ext=https://example.org/external/"],
            "importsOnto": ["core=https://example.org/core/", "https://example.org/bare/"],
            "createdBy": ["Ada", "Bob"], "contributedBy": ["Casey"],
            "createdOn": "2025-01-01", "license": "https://example.org/license",
        },
        "classes": [
            {"id": "ex:A", "label_en": "A", "label_de": "A de", "definition_en": "English",
             "definition_de": "Deutsch", "parent": ["core:Parent", "ext:Base"],
             "disjointWith": ["ex:B"], "equivalentTo": ["ex:C"]},
            {"id": "ex:B"}, {"id": "ex:C"},
        ],
        "object_properties": [
            {"id": "ex:op", "label_en": "op", "label_de": "op de",
             "definition_en": "object", "definition_de": "Objekt",
             "domain": ["ex:A", "ex:B"], "domain_mode": "union",
             "range": ["ex:B", "ex:C"], "range_mode": "union",
             "parent": ["ext:superOp"], "inverseOf": "ex:inverse",
             "characteristics": ["owl:FunctionalProperty", "owl:InverseFunctionalProperty",
                                 "owl:TransitiveProperty", "owl:SymmetricProperty",
                                 "owl:AsymmetricProperty", "owl:ReflexiveProperty",
                                 "owl:IrreflexiveProperty"]},
            {"id": "ex:inverse"},
        ],
        "data_properties": [
            {"id": "ex:dp", "domain": ["ex:A", "ex:B"], "domain_mode": "union",
             "range_datatype": "xsd:decimal", "parent": ["ext:superDp"],
             "characteristics": ["owl:FunctionalProperty"]},
        ],
        "annotation_properties": [],
        "datatypes": [],
        "restrictions": [
            {"class_id": "ex:A", "property": "ex:op", "constraint": "owl:someValuesFrom", "value": "ex:B"},
            {"class_id": "ex:A", "property": "ex:op", "constraint": "owl:allValuesFrom", "value": "ex:C"},
            {"class_id": "ex:A", "property": "ex:dp", "constraint": "owl:someValuesFrom", "value": "xsd:string"},
            {"class_id": "ex:A", "property": "ex:dp", "constraint": "owl:allValuesFrom", "value": "xsd:decimal"},
            {"class_id": "ex:A", "property": "ex:op", "constraint": "owl:hasValue", "value": "ex:individual"},
            {"class_id": "ex:A", "property": "ex:dp", "constraint": "owl:hasValue", "value": '"12:30"'},
            {"class_id": "ex:A", "property": "ex:dp", "constraint": "owl:hasValue", "value": "true"},
            {"class_id": "ex:A", "property": "ex:dp", "constraint": "owl:hasValue", "value": "5"},
            {"class_id": "ex:A", "property": "ex:dp", "constraint": "owl:hasValue", "value": "1.25"},
            {"class_id": "ex:A", "property": "ex:op", "constraint": "owl:minCardinality", "value": "1", "onClass": "ex:B"},
            {"class_id": "ex:A", "property": "ex:op", "constraint": "owl:maxCardinality", "value": "2", "onClass": "ex:C"},
            {"class_id": "ex:A", "property": "ex:op", "constraint": "owl:cardinality", "value": "1"},
            {"class_id": "ex:A", "property": "ex:dp", "constraint": "owl:minCardinality", "value": "1", "onDataRange": "xsd:decimal"},
            {"class_id": "ex:A", "property": "ex:dp", "constraint": "owl:maxCardinality", "value": "2", "onDataRange": "xsd:string"},
            {"class_id": "ex:A", "property": "ex:dp", "constraint": "owl:cardinality", "value": "1", "onDataRange": "xsd:decimal"},
        ],
    }


def round_trip(graph):
    warnings = []
    project = gen.import_graph(graph, warnings)
    assert warnings == []
    assert isomorphic(graph, gen.build_from_rows(project))
    return project


def test_ontology_iri_and_term_prefix_are_independent():
    project = {
        "metadata": {
            "ontoIRI": "urn:demo:ontology/project",
            "prefixes": ["demo=urn:demo:term/", "schema=https://schema.org/"],
            "defaultPrefix": "demo",
            "importsOnto": ["urn:demo:ontology/common"],
        },
        "classes": [{"id": "demo:ProjectStatus", "parent": ["schema:Thing"]}],
    }
    graph = gen.build_from_rows(project)
    assert (URIRef("urn:demo:ontology/project"), RDF.type, OWL.Ontology) in graph
    assert (URIRef("urn:demo:term/ProjectStatus"), RDF.type, OWL.Class) in graph
    imported = round_trip(graph)
    assert imported["metadata"]["ontoIRI"] == "urn:demo:ontology/project"
    assert imported["metadata"]["importsOnto"] == ["urn:demo:ontology/common"]
    assert "demo=urn:demo:term/" in imported["metadata"]["prefixes"]
    assert "prefix" not in imported["metadata"]


def test_hash_term_namespace_and_language_tagged_ontology_metadata_round_trip():
    source = Graph().parse(data='''
        @prefix owl: <http://www.w3.org/2002/07/owl#> .
        @prefix dcterms: <http://purl.org/dc/terms/> .
        @prefix demo: <https://example.com/kg/onto/demo#> .
        <https://example.com/kg/onto/demo> a owl:Ontology ;
            dcterms:title "Demo Core Ontology"@en ;
            dcterms:description "A core ontology."@en ;
            owl:versionInfo "0.1" ;
            owl:versionIRI <https://example.com/kg/onto/demo/0.1> .
        demo:Method a owl:Class .
    ''', format="turtle")
    project = round_trip(source)
    metadata = project["metadata"]
    assert metadata["title"] == "Demo Core Ontology"
    assert metadata["titleLang"] == "en"
    assert metadata["description"] == "A core ontology."
    assert metadata["descriptionLang"] == "en"
    assert metadata["defaultPrefix"] == "demo"
    assert "demo=https://example.com/kg/onto/demo#" in metadata["prefixes"]
    assert metadata["versionIRI"] == "https://example.com/kg/onto/demo/0.1"
    assert metadata["annotations"] == []


def test_english_ontology_title_is_preferred_among_languages():
    source = Graph().parse(data='''
        @prefix owl: <http://www.w3.org/2002/07/owl#> .
        @prefix dcterms: <http://purl.org/dc/terms/> .
        <https://e.org/o> a owl:Ontology ;
            dcterms:title "Ontologie"@de, "Ontology"@en-GB, "Ontologia"@it .
    ''', format="turtle")
    metadata = round_trip(source)["metadata"]
    assert (metadata["title"], metadata["titleLang"].lower()) == ("Ontology", "en-gb")
    assert sorted(metadata["annotations"]) == ['dcterms:title="Ontologia"@it',
                                               'dcterms:title="Ontologie"@de']


def test_ontology_title_language_is_validated():
    base = {"ontoIRI": "https://e.org/o", "title": "T"}
    with pytest.raises(ValueError, match="titleLang: invalid language tag"):
        gen.build_from_rows({"metadata": {**base, "titleLang": "en_US"}})
    with pytest.raises(ValueError, match="descriptionLang: description is empty"):
        gen.build_from_rows({"metadata": {**base, "descriptionLang": "en"}})


def test_default_prefix_uses_derived_namespace_without_explicit_binding():
    project = {"metadata": {"ontoIRI": "https://example.org/onto", "defaultPrefix": "demo"},
               "classes": [{"id": "demo:Method"}]}
    graph = gen.build_from_rows(project)
    assert (URIRef("https://example.org/onto#Method"), RDF.type, OWL.Class) in graph
    assert str(dict(graph.namespaces())["demo"]) == "https://example.org/onto#"

    project["metadata"]["ontoIRI"] = "https://example.org/other/"
    graph = gen.build_from_rows(project)
    assert (URIRef("https://example.org/other/Method"), RDF.type, OWL.Class) in graph

    project["metadata"]["prefixes"] = ["demo=https://terms.example.org/"]
    graph = gen.build_from_rows(project)
    assert (URIRef("https://terms.example.org/Method"), RDF.type, OWL.Class) in graph


@pytest.mark.parametrize("name", ["core", "tbox"])
def test_repository_workbook_and_ttl_round_trip(name):
    workbook = gen.build_from_excel(ROOT / "tests" / "fixtures" / f"{name}.xlsx")
    ttl = gen.load_rdf(ROOT / "tests" / "fixtures" / f"{name}.ttl")
    round_trip(workbook)
    round_trip(ttl)
    assert isomorphic(workbook, ttl)


def test_complete_json_and_workbook_round_trip(tmp_path):
    source = complete_project()
    graph = gen.build_from_rows(source)
    imported = round_trip(graph)
    assert imported["classes"][0]["equivalentTo"] == ["ex:C"]
    assert imported["object_properties"][1]["domain_mode"] == "union"
    assert imported["data_properties"][0]["domain_mode"] == "union"
    assert len(imported["restrictions"]) == len(source["restrictions"])
    assert set(imported["metadata"]["importsOnto"]) == {
        "https://example.org/core/", "https://example.org/bare/"}
    assert "ext=https://example.org/external/" in imported["metadata"]["prefixes"]
    assert "core=https://example.org/core/" in imported["metadata"]["prefixes"]
    workbook = tmp_path / "complete.xlsx"
    with pd.ExcelWriter(workbook) as writer:
        pd.DataFrame([source["metadata"]]).map(lambda value: "; ".join(value) if isinstance(value, list) else value).to_excel(
            writer, sheet_name="metadata", index=False)
        for sheet in gen.ALL_SHEETS[1:]:
            if sheet in ("annotation_properties", "datatypes", *gen.SHAPE_SHEETS) and not source.get(sheet):
                continue
            rows = [{key: "; ".join(value) if isinstance(value, list) else value for key, value in row.items()}
                    for row in source[sheet]]
            pd.DataFrame(rows).to_excel(writer, sheet_name=sheet, index=False)
    round_trip(gen.build_from_excel(workbook))


@pytest.mark.parametrize("value,fragment", [
    ("ex:A", "equivalent to itself"), ("ex:op", "must be a class"), ("xsd:string", "must be a class")
])
def test_equivalent_to_checks(value, fragment):
    project = complete_project()
    project["classes"][0]["equivalentTo"] = [value]
    with pytest.raises(ValueError, match=rf"classes row 1: .*{fragment}"):
        gen.build_from_rows(project)


def test_template_equivalent_to_dropdown():
    with (ROOT / "data/template.xlsx").open("rb") as stream:
        book = load_workbook(stream)
    sheet = book["classes"]
    column = next(cell.column_letter for cell in sheet[1] if cell.value == "equivalentTo")
    assert any(rule.formula1 == "available_classes" and f"{column}2" in rule
               for rule in sheet.data_validations.dataValidation)


def test_unmapped_triples_are_counted():
    graph = gen.build_from_rows(complete_project())
    cls = URIRef(BASE + "A")
    graph.add((cls, RDFS.comment, Literal("a comment")))
    graph.add((cls, RDFS.label, Literal("untyped")))
    graph.add((cls, RDFS.label, Literal("français", lang="fr")))
    graph.add((cls, OWL.equivalentClass, BNode()))
    warnings = []
    imported = gen.import_graph(graph, warnings)
    assert imported["classes"][0]["comment"] == "a comment"
    assert imported["classes"][0]["label"] == "untyped"
    assert imported["classes"][0]["label_fr"] == "français"
    assert len([w for w in warnings if w.startswith("not imported: <")]) == 1
    assert warnings[-1] == "not imported: 1 triple(s) total"


def test_odd_style_annotations_import_without_warnings():
    graph = gen.build_from_rows({"metadata": {"ontoIRI": BASE, "prefix": "ex"},
                                 "classes": [{"id": "ex:A"}]})
    subject = URIRef(BASE + "A")
    graph.add((subject, RDFS.comment, Literal("an odd comment")))
    graph.add((subject, RDFS.label, Literal("français", lang="fr")))
    imported = round_trip(graph)
    assert imported["classes"][0]["comment"] == "an odd comment"
    assert imported["classes"][0]["label_fr"] == "français"


def test_new_property_axioms_and_annotations_round_trip(tmp_path):
    source = complete_project()
    source["classes"][0].update(
        label_fr="Salle", label="Room", comment_en="A room", altLabel_en=["Chamber", "Room; area"],
        example=["Example one", "Example two"], editorialNote_de=["Redaktion"],
        seeAlso=["ext:resource"], deprecated="true",
        annotations=['ex:note="text; with = sign"@fr', 'dcterms:source="Book"',
                     'ex:score=1.25', 'ex:flag=true', 'ex:target=ext:resource',
                     'ex:typed="12"^^xsd:integer'],
    )
    source["object_properties"] += [
        {"id": "ex:base", "chains": ["ex:op o ex:inverse", "ex:op o ex:inverse o ex:base"],
         "equivalentTo": ["ex:alias"], "disjointWith": ["ex:other"]},
        {"id": "ex:alias"}, {"id": "ex:other"},
    ]
    source["data_properties"] += [
        {"id": "ex:d2", "equivalentTo": ["ex:dp"], "disjointWith": ["ex:d3"]},
        {"id": "ex:d3"},
    ]
    source["annotation_properties"] = [
        {"id": "ex:note", "parent": ["dcterms:description"], "label_pt-BR": "nota"},
        {"id": "ex:score"}, {"id": "ex:flag"}, {"id": "ex:target"}, {"id": "ex:typed"},
    ]
    graph = gen.build_from_rows(source)
    imported = round_trip(graph)
    assert imported["classes"][0]["label_fr"] == "Salle"
    assert imported["classes"][0]["altLabel_en"] == ["Chamber", "Room; area"]
    assert next(row for row in imported["annotation_properties"] if row["id"] == "ex:note")["parent"] == ["dcterms:description"]
    assert set(next(row for row in imported["object_properties"] if row["id"] == "ex:base")["chains"]) == set(source["object_properties"][2]["chains"])
    assert (URIRef(BASE + "A"), SKOS.altLabel, Literal("Room; area", lang="en")) in graph
    workbook_source = deepcopy(source)
    workbook_source["classes"][0]["altLabel_en"] = ["Chamber", "Room area"]
    path = tmp_path / "project.xlsx"
    with pd.ExcelWriter(path) as writer:
        pd.DataFrame([workbook_source["metadata"]]).map(lambda v: "; ".join(v) if isinstance(v, list) else v).to_excel(
            writer, sheet_name="metadata", index=False)
        for sheet in gen.ALL_SHEETS[1:]:
            if sheet in ("datatypes", *gen.SHAPE_SHEETS) and not workbook_source.get(sheet):
                continue
            rows = [{key: "; ".join(value) if isinstance(value, list) else value
                     for key, value in row.items()} for row in workbook_source[sheet]]
            pd.DataFrame(rows).to_excel(writer, sheet_name=sheet, index=False)
    converted = gen._normalized_project(gen.load_excel(path))
    assert converted["classes"][0]["label_fr"] == "Salle"
    assert converted["classes"][0]["altLabel_en"] == ["Chamber", "Room area"]
    assert 'ex:note="text; with = sign"@fr' in converted["classes"][0]["annotations"]
    assert converted["object_properties"][2]["chains"] == workbook_source["object_properties"][2]["chains"]
    assert len(converted["annotation_properties"]) == 5
    assert isomorphic(gen.build_from_excel(path), gen.build_from_rows(converted))
    round_trip(gen.build_from_excel(path))


def test_duplicate_single_annotation_uses_annotations():
    graph = gen.build_from_rows({"metadata": {"ontoIRI": BASE, "prefix": "ex"},
                                 "classes": [{"id": "ex:A"}]})
    subject = URIRef(BASE + "A")
    graph.add((subject, RDFS.label, Literal("first", lang="en")))
    graph.add((subject, RDFS.label, Literal("second", lang="en")))
    warnings = []
    imported = gen.import_graph(graph, warnings)
    assert warnings == []
    assert imported["classes"][0]["label_en"] == "first"
    assert 'rdfs:label="second"@en' in imported["classes"][0]["annotations"]
    assert isomorphic(graph, gen.build_from_rows(imported))


@pytest.mark.parametrize("sheet,column,value,fragment", [
    ("classes", "label_xx yy", "bad", "invalid language tag"),
    ("classes", "label_abcd", "bad", "invalid language tag"),
    ("classes", "label_english", "bad", "invalid language tag"),
    ("classes", "label_e n", "bad", "invalid language tag"),
    ("classes", "deprecated", "maybe", "deprecated: expected true or false"),
    ("object_properties", "chains", ["ex:op"], "at least two links"),
    ("object_properties", "chains", ["ex:dp o ex:inverse"], "chains: 'ex:dp' must be an object property"),
    ("object_properties", "equivalentTo", ["ex:A"], "must be an object property"),
    ("data_properties", "equivalentTo", ["ex:A"], "must be a data property"),
    ("classes", "annotations", ["ex:op=\"bad\""], "not an annotation property"),
])
def test_new_validation_errors(sheet, column, value, fragment):
    project = complete_project()
    project[sheet][0][column] = value
    with pytest.raises(ValueError, match=rf"{sheet} row 1: .*{fragment}"):
        gen.build_from_rows(project)


@pytest.mark.parametrize("sheet,identifier", [
    ("classes", "ex:A"), ("object_properties", "ex:op"),
    ("data_properties", "ex:dp"),
])
def test_self_disjoint_is_rejected_but_property_self_equivalence_is_allowed(sheet, identifier):
    project = complete_project()
    project[sheet][0]["disjointWith"] = [identifier]
    noun = "class" if sheet == "classes" else "property"
    with pytest.raises(ValueError, match=rf"{sheet} row 1: disjointWith: a {noun} cannot be disjoint with itself"):
        gen.build_from_rows(project)
    if sheet != "classes":
        project[sheet][0]["disjointWith"] = []
        project[sheet][0]["equivalentTo"] = [identifier]
        gen.build_from_rows(project)


def test_unknown_annotation_like_columns_warn_once_per_sheet():
    project = complete_project()
    project["classes"][0].update(old_id="old", note_en="note")
    project["classes"][1].update(old_id="older", note_en="another")
    project["object_properties"][0]["old_id"] = "old property"
    warnings = []
    graph = gen.build_from_rows(project, warnings)
    assert len(graph) > 0
    assert [w for w in warnings if "not a known annotation column" in w] == [
        "classes row 1: column 'old_id' ignored (not a known annotation column)",
        "classes row 1: column 'note_en' ignored (not a known annotation column)",
        "object_properties row 1: column 'old_id' ignored (not a known annotation column)",
    ]
    gen.build_from_rows(project)


def test_import_reports_unsupported_primary_language_tag():
    graph = gen.build_from_rows({"metadata": {"ontoIRI": BASE, "prefix": "ex"},
                                 "classes": [{"id": "ex:A"}]})
    graph.add((URIRef(BASE + "A"), RDFS.label, Literal("unsupported", lang="abcd")))
    warnings = []
    imported = gen.import_graph(graph, warnings)
    assert "label_abcd" not in imported["classes"][0]
    assert any("unsupported" in warning and "not imported:" in warning for warning in warnings)
    assert warnings[-1] == "not imported: 1 triple(s) total"


def test_chain_non_simple_warning_propagation():
    project = complete_project()
    project["object_properties"] += [
        {"id": "ex:chain", "chains": ["ex:op o ex:inverse"], "inverseOf": "ex:chainInverse",
         "parent": ["ex:super"], "disjointWith": ["ex:other"]},
        {"id": "ex:chainInverse"}, {"id": "ex:super", "disjointWith": ["ex:other"]},
        {"id": "ex:other"},
    ]
    project["restrictions"].append({"class_id": "ex:A", "property": "ex:super",
                                     "constraint": "owl:minCardinality", "value": "1"})
    project["restrictions"].append({"class_id": "ex:A", "property": "ex:chainInverse",
                                     "constraint": "owl:cardinality", "value": "1"})
    warnings = []
    gen.build_from_rows(project, warnings)
    assert any("object_properties row 3" in w and "disjointWith" in w for w in warnings)
    assert any("non-simple property ex:super used in a cardinality restriction" in w for w in warnings)
    assert any("non-simple property ex:chainInverse used in a cardinality restriction" in w for w in warnings)


def test_template_new_columns_and_validations():
    with (ROOT / "data/template.xlsx").open("rb") as stream:
        book = load_workbook(stream)
    for sheet in ("classes", "object_properties", "data_properties", "annotation_properties"):
        assert {"comment_en", "altLabel_en", "seeAlso", "deprecated", "annotations"} <= {
            cell.value for cell in book[sheet][1]}
    assert {"equivalentTo", "disjointWith", "chains"} <= {cell.value for cell in book["object_properties"][1]}
    assert {"equivalentTo", "disjointWith"} <= {cell.value for cell in book["data_properties"][1]}
    assert "parent" in {cell.value for cell in book["annotation_properties"][1]}
    assert book["classes"].data_validations.dataValidation


def test_all_import_warnings_and_text_license():
    project = complete_project()
    project["metadata"]["license"] = "CC BY 4.0"
    graph = gen.build_from_rows(project)
    imported = round_trip(graph)
    assert imported["metadata"]["license"] == "CC BY 4.0"
    for number in range(25):
        graph.add((URIRef(BASE + "orphan"), RDFS.comment, Literal(f"comment {number}")))
    warnings = []
    gen.import_graph(graph, warnings)
    assert len(warnings) == 26
    assert all(warning.startswith("not imported:") for warning in warnings)
    assert warnings[-1] == "not imported: 25 triple(s) total"


def test_metadata_and_exact_literals_import_from_inline_turtle():
    source = Graph().parse(data='''
        @prefix ex: <https://example.org/test/> .
        @prefix dcterms: <http://purl.org/dc/terms/> .
        @prefix owl: <http://www.w3.org/2002/07/owl#> .
        @prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
        @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
        @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
        @prefix vann: <http://purl.org/vocab/vann/> .
        @prefix voaf: <http://purl.org/vocommons/voaf#> .
        @prefix vcard: <http://www.w3.org/2006/vcard/ns#> .
        @prefix schema: <https://schema.org/> .

        ex: a owl:Ontology, voaf:Vocabulary ;
            dcterms:title "Plain title", "Title with language"@en ;
            dcterms:description " Description with space " ;
            dcterms:creator "Jane", "https://example.org/text", "<https://example.org/wrapped>", ex:person ;
            dcterms:contributor ex:contributor ;
            dcterms:issued "2018-06-21T12:00:00"^^xsd:dateTime ;
            dcterms:modified "2026-10-14"^^xsd:date ;
            owl:versionInfo "0.3.2" ;
            owl:versionIRI <https://example.org/releases/custom> ;
            owl:priorVersion <https://example.org/releases/previous> ;
            vann:preferredNamespacePrefix "ex" ;
            vann:preferredNamespaceUri <https://example.org/test/> ;
            rdfs:seeAlso ex:guide ;
            rdfs:comment "Header\\n"@sk .
        ex:A a owl:Class ;
            rdfs:label "first"@nl, "second"@nl ;
            rdfs:comment "Rozhranie\\n"@sk .
        ex:person a vcard:Individual, schema:Person ;
            vcard:fn "A Person" ; schema:name "A Person" .
    ''', format="turtle")
    warnings = []
    project = gen.import_graph(source, warnings)
    metadata = project["metadata"]
    assert metadata["versionIRI"] == "https://example.org/releases/custom"
    assert set(metadata["createdBy"]) == {"Jane", BASE + "person"}
    assert 'dcterms:creator="https://example.org/text"' in metadata["annotations"]
    assert 'dcterms:creator="<https://example.org/wrapped>"' in metadata["annotations"]
    assert metadata["contributedBy"] == [BASE + "contributor"]
    assert metadata["seeAlso"] == ["ex:guide"]
    assert "vann=http://purl.org/vocab/vann/" in metadata["prefixes"]
    assert 'dcterms:title="Title with language"@en' in metadata["annotations"]
    assert 'dcterms:description=" Description with space "' in metadata["annotations"]
    assert 'rdfs:comment="Header\\n"@sk' in metadata["annotations"]
    assert 'rdfs:label="second"@nl' in project["classes"][0]["annotations"]
    assert 'rdfs:comment="Rozhranie\\n"@sk' in project["classes"][0]["annotations"]
    assert (URIRef(BASE), OWL.versionIRI, URIRef(BASE.rstrip("/") + "/0.3.2")) not in gen.build_from_rows(project)
    shared, lost, added = graph_diff(to_isomorphic(source), to_isomorphic(gen.build_from_rows(project)))
    assert len(shared) == len(source) - 5
    assert len(lost) == 5
    assert len(added) == 0
    assert len(warnings) == 6
    assert warnings[-1] == "not imported: 5 triple(s) total"


def test_import_ontology_with_human_readable_version_info():
    source = Graph().parse(data='''
        @prefix owl: <http://www.w3.org/2002/07/owl#> .
        <https://w3id.org/spo> a owl:Ontology ;
            owl:versionInfo "0.8.2 (draft)" .
    ''', format="turtle")

    project = gen.import_graph(source, [])
    assert project["metadata"]["versionInfo"] == "0.8.2 (draft)"
    assert project["metadata"]["versionIRI"] == ""
    assert (URIRef("https://w3id.org/spo"), OWL.versionInfo,
            Literal("0.8.2 (draft)")) in gen.build_from_rows(project)
    assert not list(gen.build_from_rows(project).objects(URIRef("https://w3id.org/spo"),
                                                      OWL.versionIRI))

    source.add((URIRef("https://w3id.org/spo"), OWL.versionIRI,
                URIRef("https://w3id.org/spo/0.8.2")))
    with_explicit_iri = gen.import_graph(source, [])
    assert with_explicit_iri["metadata"]["versionIRI"] == "https://w3id.org/spo/0.8.2"
    assert (URIRef("https://w3id.org/spo"), OWL.versionIRI,
            URIRef("https://w3id.org/spo/0.8.2")) in gen.build_from_rows(with_explicit_iri)


def test_datatype_declarations_and_annotations_round_trip():
    graph = Graph().parse(data='''
        @prefix owl: <http://www.w3.org/2002/07/owl#> .
        @prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
        @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
        @prefix skos: <http://www.w3.org/2004/02/skos/core#> .
        @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
        @prefix geo: <http://www.opengis.net/ont/geosparql#> .
        <https://w3id.org/spo> a owl:Ontology .
        geo:wktLiteral a rdfs:Datatype ;
            rdfs:isDefinedBy <http://www.opengis.net/ont/geosparql> ;
            skos:editorialNote "Stub: referenced by the axioms of reused terms; not directly used by SPO."@en .
        xsd:date a rdfs:Datatype .
    ''', format="turtle")

    project = round_trip(graph)
    datatypes = {row["id"]: row for row in project["datatypes"]}
    assert "xsd:date" in datatypes
    assert datatypes["geo:wktLiteral"]["editorialNote_en"] == [
        "Stub: referenced by the axioms of reused terms; not directly used by SPO."]
    assert datatypes["geo:wktLiteral"]["annotations"] == [
        "rdfs:isDefinedBy=http://www.opengis.net/ont/geosparql"]


def test_local_datatype_can_be_a_range_but_not_a_class():
    project = {"metadata": {"prefix": "ex", "ontoIRI": BASE},
               "datatypes": [{"id": "ex:shape"}],
               "data_properties": [{"id": "ex:geometry", "range_datatype": "ex:shape"}]}
    graph = gen.build_from_rows(project)
    assert (URIRef(BASE + "shape"), RDF.type, RDFS.Datatype) in graph
    project["classes"] = [{"id": "ex:shape"}]
    with pytest.raises(ValueError, match="duplicate id"):
        gen.build_from_rows(project)
    project["classes"] = [{"id": "ex:A", "parent": ["ex:shape"]}]
    with pytest.raises(ValueError, match="parent:.*must be a class"):
        gen.build_from_rows(project)


def test_datatype_excel_sheet_round_trip(tmp_path):
    path = tmp_path / "datatypes.xlsx"
    with pd.ExcelWriter(path) as writer:
        pd.DataFrame([{"prefix": "ex", "ontoIRI": BASE}]).to_excel(writer, sheet_name="metadata", index=False)
        for sheet in gen.SHEETS[1:]:
            pd.DataFrame(columns=["id"]).to_excel(writer, sheet_name=sheet, index=False)
        pd.DataFrame([{"id": "xsd:date", "editorialNote_en": "A datatype note",
                       "annotations": "rdfs:isDefinedBy=<https://www.w3.org/TR/xmlschema11-2/>"}]
                     ).to_excel(writer, sheet_name="datatypes", index=False)

    graph = gen.build_from_excel(path)
    project = gen._normalized_project(gen.load_excel(path))
    assert project["datatypes"][0]["editorialNote_en"] == ["A datatype note"]
    assert isomorphic(graph, gen.build_from_rows(project))
    assert round_trip(graph)["datatypes"][0]["id"] == "xsd:date"


def test_metadata_optional_excel_columns(tmp_path):
    path = tmp_path / "metadata.xlsx"
    with pd.ExcelWriter(path) as writer:
        pd.DataFrame([{
            "ontoIRI": BASE, "prefix": "ex", "versionInfo": "1",
            "versionIRI": BASE + "release", "createdBy": "<https://example.org/author>",
            "contributedBy": "https://example.org/contributor", "seeAlso": "ex:guide",
            "annotations": 'dcterms:issued="2018-06-21T12:00:00"^^xsd:dateTime',
        }]).to_excel(writer, sheet_name="metadata", index=False)
        for sheet in gen.SHEETS[1:]:
            pd.DataFrame(columns=["id"]).to_excel(writer, sheet_name=sheet, index=False)
    project = gen._normalized_project(gen.load_excel(path))
    assert project["metadata"]["versionIRI"] == BASE + "release"
    assert project["metadata"]["seeAlso"] == ["ex:guide"]
    assert len(project["metadata"]["annotations"]) == 1
    graph = gen.build_from_excel(path)
    ontology = URIRef(BASE)
    assert (ontology, OWL.versionIRI, URIRef(BASE + "release")) in graph
    assert (ontology, DCTERMS.creator, URIRef("https://example.org/author")) in graph
    assert (ontology, DCTERMS.contributor, URIRef("https://example.org/contributor")) in graph
    assert isomorphic(graph, gen.build_from_rows(project))


def test_ontology_count_and_unbound_iris():
    graph = Graph()
    with pytest.raises(ValueError, match="exactly one named owl:Ontology; found 0"):
        gen.import_graph(graph)
    ontology = URIRef(BASE)
    cls = URIRef(BASE + "A")
    graph.add((ontology, RDF.type, OWL.Ontology))
    graph.add((cls, RDF.type, OWL.Class))
    project = round_trip(graph)
    assert project["metadata"]["defaultPrefix"] == ""
    assert project["classes"][0]["id"] == str(cls)
    graph.add((URIRef(BASE + "other/"), RDF.type, OWL.Ontology))
    with pytest.raises(ValueError, match="exactly one named owl:Ontology; found 2"):
        gen.import_graph(graph)


def test_cli_rdf_import_and_reject_rdf_output(tmp_path, capsys):
    source = tmp_path / "source.ttl"
    source.write_text(gen.build_from_rows(complete_project()).serialize(format="turtle"), encoding="utf-8")
    target = tmp_path / "project.json"
    assert gen.main([str(source), str(target)]) == 0
    assert isomorphic(gen.load_rdf(source), gen.build_from_rows(json.loads(target.read_text())))
    assert gen.main([str(source), str(tmp_path / "other.ttl")]) == 1
    assert "RDF input must have a .json output path" in capsys.readouterr().err


@pytest.mark.parametrize("suffix,fmt", [
    ("ttl", "turtle"), ("owl", "xml"), ("rdf", "xml"), ("xml", "xml"),
    ("nt", "nt"), ("n3", "n3"), ("jsonld", "json-ld"),
])
def test_load_rdf_suffixes(tmp_path, suffix, fmt):
    graph = gen.build_from_rows({"metadata": {"ontoIRI": BASE}, "classes": [{"id": BASE + "A"}]})
    source = tmp_path / f"source.{suffix}"
    source.write_text(graph.serialize(format=fmt), encoding="utf-8")
    assert isomorphic(gen.load_rdf(source), graph)


@contextmanager
def context_server():
    requests = []

    class ContextHandler(BaseHTTPRequestHandler):
        def do_GET(self):
            requests.append(self.path)
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"{}")

        def log_message(self, *args):
            pass

    try:
        server = ThreadingHTTPServer(("127.0.0.1", 0), ContextHandler)
    except PermissionError:
        yield "http://127.0.0.1:9/context", requests
        return
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}/context", requests
    finally:
        server.shutdown()
        server.server_close()
        thread.join()


@pytest.mark.parametrize("wrapper", [
    lambda url: {"@context": url, "@id": "https://example.org/item"},
    lambda url: {"@graph": [{"@context": [url], "@id": "https://example.org/item"}]},
    lambda url: {"nested": [{"@context": [{"name": "https://example.org/name"}, [url]]}]},
    lambda url: {"@context": {"@import": url}, "@id": "https://example.org/item"},
])
def test_remote_jsonld_contexts_rejected_before_file_and_api_parse(tmp_path, wrapper, monkeypatch):
    with context_server() as (url, requests):
        payload = json.dumps(wrapper(url))
        source = tmp_path / "remote.jsonld"
        source.write_text(payload, encoding="utf-8")
        expected = "remote JSON-LD contexts are not supported; inline the context"
        # The fallback also verifies that neither entry point reaches rdflib.
        if url.startswith("http://127.0.0.1:9/"):
            def parsed(*args, **kwargs):
                pytest.fail("rdflib parsed a document with a remote context")
            monkeypatch.setattr(Graph, "parse", parsed)
        with pytest.raises(ValueError, match=expected):
            gen.load_rdf(source)

        class Handler:
            _send_json = server.Handler._send_json

            def __init__(self):
                self.path = "/api/import?format=jsonld"
                self.headers = {"Content-Length": str(len(payload.encode())), "X-Ontology-Canvas": "1"}
                self.rfile = io.BytesIO(payload.encode())
                self.wfile = io.BytesIO()

            def send_response(self, status):
                self.status = status

            def send_header(self, name, value):
                pass

            def end_headers(self):
                pass

        request = Handler()
        server.Handler.do_POST(request)
        assert request.status == 400
        assert json.loads(request.wfile.getvalue()) == {"error": expected}
        assert requests == []


def test_inline_jsonld_contexts_still_parse(tmp_path):
    source = tmp_path / "inline.jsonld"
    source.write_text(json.dumps({"@context": [{"ex": BASE}], "@id": "ex:A", "ex:name": "A"}), encoding="utf-8")
    graph = gen.load_rdf(source)
    assert len(graph) > 0


def test_import_api_in_memory():
    graph = gen.build_from_rows(complete_project())
    body = graph.serialize(format="turtle").encode("utf-8")

    class Handler:
        _send_json = server.Handler._send_json

        def __init__(self, path, payload):
            self.path = path
            self.headers = {"Content-Length": str(len(payload)), "X-Ontology-Canvas": "1"}
            self.rfile = io.BytesIO(payload)
            self.wfile = io.BytesIO()
            self.response_headers = {}

        def send_response(self, status):
            self.status = status

        def send_header(self, name, value):
            self.response_headers[name] = value

        def end_headers(self):
            pass

        def send_error(self, status):
            self.status = status

    request = Handler("/api/import?format=ttl", body)
    server.Handler.do_POST(request)
    assert request.status == 200
    response = json.loads(request.wfile.getvalue())
    assert response["warnings"] == []
    assert isomorphic(graph, gen.build_from_rows(response["project"]))
    for path, payload in (("/api/import?format=ttl", b"invalid turtle"),
                          ("/api/import?format=bad", body)):
        request = Handler(path, payload)
        server.Handler.do_POST(request)
        assert request.status == 400
        assert "error" in json.loads(request.wfile.getvalue())
    request = Handler("/api/import?format=ttl", body)
    request.headers["Content-Length"] = str(server.MAX_BODY + 1)
    server.Handler.do_POST(request)
    assert request.status == 413
