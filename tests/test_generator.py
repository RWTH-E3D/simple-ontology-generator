from __future__ import annotations

import importlib.util
import json
from datetime import date
from pathlib import Path

import pandas as pd
import pytest
from rdflib import Graph, Literal, URIRef
from rdflib.compare import isomorphic
from rdflib.namespace import DCTERMS, OWL, RDF, RDFS, SKOS, XSD

ROOT = Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location("generator", ROOT / "scripts/simple-ontology-generator.py")
gen = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(gen)

EX = "https://ex.org/o/"
META = dict(
    title="Test", description="", prefix="ex", ontoIRI=EX, versionInfo="1.0", externalPrefixes="",
    importsOnto="", createdBy="", contributedBy="", createdOn="2025-01-01", license="",
)
CLASS_COLS = ["id", "label_en", "label_de", "definition_en", "definition_de", "disjointWith",
              "OWL_restriction_Property", "OWL_restriction_constraint", "OWL_restriction_Class", "parent"]
OP_COLS = ["id", "label_en", "label_de", "definition_en", "definition_de", "domain", "range", "inverseOf", "parent"]
DP_COLS = ["id", "label_en", "label_de", "definition_en", "definition_de", "domain", "range_datatype", "parent"]


@pytest.fixture
def workbook(tmp_path):
    """Return a function that writes a workbook and returns its path."""
    def make(meta=None, classes=(), ops=(), dps=()):
        path = tmp_path / "wb.xlsx"
        with pd.ExcelWriter(path) as w:
            pd.DataFrame([{**META, **(meta or {})}]).to_excel(w, sheet_name="metadata", index=False)
            pd.DataFrame(list(classes), columns=CLASS_COLS).to_excel(w, sheet_name="classes", index=False)
            pd.DataFrame(list(ops), columns=OP_COLS).to_excel(w, sheet_name="object_properties", index=False)
            pd.DataFrame(list(dps), columns=DP_COLS).to_excel(w, sheet_name="data_properties", index=False)
        return path
    return make


def build(path) -> Graph:
    return gen.build_from_excel(path)


def ex(local: str) -> URIRef:
    return URIRef(EX + local)


def only_restriction(g: Graph):
    (r,) = g.subjects(RDF.type, OWL.Restriction)
    return r


def test_annotations_include_all_languages(workbook):
    g = build(workbook(classes=[dict(id="ex:A", label_en="a", label_de="A-de",
                                     definition_en="def", definition_de="Def")]))
    assert set(g.objects(ex("A"), RDFS.label)) == {Literal("a", lang="en"), Literal("A-de", lang="de")}
    assert set(g.objects(ex("A"), SKOS.definition)) == {Literal("def", lang="en"), Literal("Def", lang="de")}


def test_zero_label_is_kept(workbook):
    g = build(workbook(classes=[dict(id="ex:A", label_en=0)]))
    assert Literal("0", lang="en") in set(g.objects(ex("A"), RDFS.label))


def test_data_property_parent(workbook):
    g = build(workbook(dps=[dict(id="ex:p", parent="ex:q", range_datatype="xsd:string")]))
    assert (ex("p"), RDFS.subPropertyOf, ex("q")) in g
    assert (ex("p"), RDFS.range, XSD.string) in g


def test_value_restriction(workbook):
    g = build(workbook(classes=[dict(id="ex:A", OWL_restriction_Property="ex:p",
                                     OWL_restriction_constraint="owl:someValuesFrom", OWL_restriction_Class="ex:B")]))
    r = only_restriction(g)
    assert (ex("A"), RDFS.subClassOf, r) in g
    assert (r, OWL.someValuesFrom, ex("B")) in g


@pytest.mark.parametrize("value", ["2", 2])
def test_cardinality_restriction(workbook, value):
    g = build(workbook(classes=[dict(id="ex:A", OWL_restriction_Property="ex:p",
                                     OWL_restriction_constraint="owl:minCardinality", OWL_restriction_Class=value)]))
    assert (only_restriction(g), OWL.minCardinality, Literal(2, datatype=XSD.nonNegativeInteger)) in g


def test_invalid_cardinality(workbook):
    path = workbook(classes=[dict(id="ex:A", OWL_restriction_Property="ex:p",
                                  OWL_restriction_constraint="owl:cardinality", OWL_restriction_Class="ex:B")])
    with pytest.raises(ValueError, match="classes row 2: Cardinality"):
        build(path)


@pytest.mark.parametrize("value, expected", [
    ("ex:Red", URIRef(EX + "Red")),
    ("5", Literal(5)),
    ("true", Literal(True)),
    ("red", Literal("red")),
    ('"12:30"', Literal("12:30")),
])
def test_has_value_restriction(workbook, value, expected):
    g = build(workbook(classes=[dict(id="ex:A", OWL_restriction_Property="ex:p",
                                     OWL_restriction_constraint="owl:hasValue", OWL_restriction_Class=value)]))
    assert (only_restriction(g), OWL.hasValue, expected) in g


def test_incomplete_restriction_is_an_error(workbook):
    path = workbook(classes=[dict(id="ex:A", OWL_restriction_Property="ex:p",
                                  OWL_restriction_constraint="owl:someValuesFrom")])
    with pytest.raises(ValueError, match="Incomplete restriction"):
        build(path)


def test_unknown_constraint_is_an_error(workbook):
    path = workbook(classes=[dict(id="ex:A", OWL_restriction_Property="ex:p",
                                  OWL_restriction_constraint="owl:sameAs", OWL_restriction_Class="ex:B")])
    with pytest.raises(ValueError, match="Unsupported restriction constraint"):
        build(path)


def test_blank_rows_are_skipped(workbook):
    g = build(workbook(classes=[dict(id="ex:A"), {}, dict(id="ex:B")]))
    assert {ex("A"), ex("B")} <= set(g.subjects(RDF.type, OWL.Class))


def test_row_without_id_reports_location(workbook):
    with pytest.raises(ValueError, match="classes row 3: missing id"):
        build(workbook(classes=[dict(id="ex:A"), dict(label_en="orphan")]))


def test_duplicate_ids_are_rejected(workbook):
    with pytest.raises(ValueError, match="object_properties row 2: duplicate id 'ex:A'.*classes row 2"):
        build(workbook(classes=[dict(id="ex:A")], ops=[dict(id="ex:A")]))


def test_invalid_iri_is_rejected_early(workbook):
    with pytest.raises(ValueError, match="classes row 2: Invalid IRI"):
        build(workbook(classes=[dict(id="ex:Bad Name")]))


def test_unknown_prefix(workbook):
    with pytest.raises(ValueError, match="Unknown prefix 'nope'"):
        build(workbook(classes=[dict(id="ex:A", parent="nope:B")]))


def test_absolute_and_bracketed_iris(workbook):
    g = build(workbook(classes=[dict(id="ex:A", parent="urn:x:y; <https://other.org/B>")]))
    assert (ex("A"), RDFS.subClassOf, URIRef("urn:x:y")) in g
    assert (ex("A"), RDFS.subClassOf, URIRef("https://other.org/B")) in g


def test_external_prefixes_declare_without_import(workbook):
    g = build(workbook(meta=dict(externalPrefixes="qudt=http://qudt.org/schema/qudt/"),
                       classes=[dict(id="ex:A", parent="qudt:Unit")]))
    assert (ex("A"), RDFS.subClassOf, URIRef("http://qudt.org/schema/qudt/Unit")) in g
    assert not list(g.objects(None, OWL.imports))


def test_imports_with_prefix_and_bare_iri(workbook):
    g = build(workbook(meta=dict(importsOnto=" core = https://ex.org/core/ ; https://ex.org/other/"),
                       classes=[dict(id="ex:A", parent="core:B")]))
    assert set(g.objects(URIRef(EX), OWL.imports)) == {URIRef("https://ex.org/core/"), URIRef("https://ex.org/other/")}
    assert (ex("A"), RDFS.subClassOf, URIRef("https://ex.org/core/B")) in g


def test_workbook_separates_ontology_iri_prefixes_and_imports(workbook):
    ontology = URIRef("urn:demo:ontology/project")
    term = URIRef("urn:demo:term/ProjectStatus")
    imported = URIRef("urn:demo:ontology/person")
    g = build(workbook(
        meta=dict(prefix="", ontoIRI=str(ontology), defaultPrefix="demo",
                  prefixes="demo=urn:demo:term/", importsOnto=str(imported)),
        classes=[dict(id="demo:ProjectStatus")],
    ))
    assert (ontology, RDF.type, OWL.Ontology) in g
    assert (term, RDF.type, OWL.Class) in g
    assert (ontology, OWL.imports, imported) in g


def test_bad_import_entry(workbook):
    with pytest.raises(ValueError, match="metadata row 2: metadata.importsOnto"):
        build(workbook(meta=dict(importsOnto="core")))


def test_conflicting_prefix(workbook):
    with pytest.raises(ValueError, match="already bound"):
        build(workbook(meta=dict(externalPrefixes="ex=https://elsewhere.org/")))


def test_prefix_is_trimmed(workbook):
    g = build(workbook(meta=dict(prefix=" ex "), classes=[dict(id="ex:A")]))
    assert (ex("A"), RDF.type, OWL.Class) in g


def test_prefixes_do_not_leak_between_builds(workbook):
    build(workbook(meta=dict(externalPrefixes="qudt=http://qudt.org/schema/qudt/")))
    with pytest.raises(ValueError, match="Unknown prefix 'qudt'"):
        build(workbook(classes=[dict(id="ex:A", parent="qudt:Unit")]))


def test_metadata_fields(workbook):
    g = build(workbook(meta=dict(license="https://creativecommons.org/licenses/by/4.0/", versionInfo="0.10")))
    onto = URIRef(EX)
    assert (onto, DCTERMS.license, URIRef("https://creativecommons.org/licenses/by/4.0/")) in g
    assert (onto, OWL.versionIRI, URIRef("https://ex.org/o/0.10")) in g
    assert (onto, DCTERMS.created, Literal("2025-01-01", datatype=XSD.date)) in g


def test_text_license_stays_literal(workbook):
    g = build(workbook(meta=dict(license="CC BY 4.0")))
    assert (URIRef(EX), DCTERMS.license, Literal("CC BY 4.0")) in g


@pytest.mark.parametrize("value, expected", [
    (45658, date(2025, 1, 1)),          # Excel serial date
    (1735689600, date(2025, 1, 1)),     # Unix seconds
    ("2025-01-01T23:00:00+00:00", date(2025, 1, 1)),
    (date(2025, 1, 1), date(2025, 1, 1)),
])
def test_parse_date_value(value, expected):
    assert gen._parse_date_value(value) == expected


def test_write_refuses_overwrite_and_is_atomic(workbook, tmp_path):
    out = tmp_path / "out.ttl"
    assert gen.main([str(workbook(classes=[dict(id="ex:A")])), str(out)]) == 0
    original = out.read_text()
    assert gen.main([str(workbook(classes=[dict(id="ex:B")])), str(out)]) == 1
    assert out.read_text() == original
    # A failing build with --force must leave the existing file untouched.
    assert gen.main([str(workbook(classes=[dict(id="ex:Bad Name")])), str(out), "--force"]) == 1
    assert out.read_text() == original
    assert gen.main([str(workbook(classes=[dict(id="ex:B")])), str(out), "--force"]) == 0
    assert (ex("B"), RDF.type, OWL.Class) in Graph().parse(out)
    assert not list(tmp_path.glob(".out.ttl.*"))


def test_written_files_get_normal_permissions(workbook, tmp_path):
    """New files follow the umask (not mkstemp's 0600); replaced files keep their mode."""
    import os
    out = tmp_path / "out.ttl"
    old_umask = os.umask(0o022)
    try:
        assert gen.main([str(workbook(classes=[dict(id="ex:A")])), str(out)]) == 0
    finally:
        os.umask(old_umask)
    assert out.stat().st_mode & 0o777 == 0o644
    out.chmod(0o664)
    assert gen.main([str(workbook(classes=[dict(id="ex:B")])), str(out), "--force"]) == 0
    assert out.stat().st_mode & 0o777 == 0o664


def test_repo_workbook_builds():
    g = build(ROOT / "tests/fixtures/tbox.xlsx")
    assert len(g) > 0


BUILTIN_PREFIXES = {prefix: str(namespace) for prefix, namespace in gen.BUILTIN_NS.items()}


def test_normalized_export_adds_standard_builtin_prefixes():
    """Exports name the standard built-in bindings explicitly, once each, with declared ones kept."""
    project = {
        "format": "simple-ontology/1",
        "metadata": {"title": "Builtins", "prefix": "", "ontoIRI": EX, "versionInfo": "1.0",
                     "prefixes": ["ex=https://example.org/terms/", "geo=http://www.opengis.net/ont/geosparql#"]},
        "classes": [{"id": "ex:A", "label_en": "A"}],
        "object_properties": [], "data_properties": [], "annotation_properties": [], "datatypes": [],
        "restrictions": [],
    }
    normalized = gen._normalized_project(gen._project_rows(project))
    prefixes = normalized["metadata"]["prefixes"]
    assert "ex=https://example.org/terms/" in prefixes
    assert "geo=http://www.opengis.net/ont/geosparql#" in prefixes
    for prefix, namespace in BUILTIN_PREFIXES.items():
        assert f"{prefix}={namespace}" in prefixes
    assert len(prefixes) == len(set(prefixes))  # no duplicated built-in or declared binding


def test_exported_prefixes_keep_declared_bindings_once():
    """Declared bindings survive an export, deduplicated, and built-ins are only added when missing."""
    declared = ["ex=https://example.org/terms/", "ex=https://example.org/terms/", "rdf=http://www.w3.org/1999/02/22-rdf-syntax-ns#"]
    assert gen.exported_prefixes(declared) == [
        "ex=https://example.org/terms/", "rdf=http://www.w3.org/1999/02/22-rdf-syntax-ns#",
        "rdfs=http://www.w3.org/2000/01/rdf-schema#", "owl=http://www.w3.org/2002/07/owl#",
        "xsd=http://www.w3.org/2001/XMLSchema#", "skos=http://www.w3.org/2004/02/skos/core#",
        "dcterms=http://purl.org/dc/terms/", "sh=http://www.w3.org/ns/shacl#",
    ]


def test_exported_prefixes_keep_a_declared_builtin_binding():
    """A built-in the project re-declares keeps that binding instead of the default one."""
    entries = gen.exported_prefixes(["xsd=http://example.org/xsd#"])
    assert entries[0] == "xsd=http://example.org/xsd#"
    assert entries.count("xsd=http://example.org/xsd#") == 1


def test_cli_json_export_names_standard_builtin_prefixes(tmp_path):
    """The JSON a CLI run writes carries the built-in bindings alongside the project's own."""
    source = tmp_path / "project.json"
    source.write_text(json.dumps({
        "format": "simple-ontology/1",
        "metadata": {"title": "Builtins", "prefix": "", "ontoIRI": EX, "versionInfo": "1.0",
                     "prefixes": ["ex=https://example.org/terms/"]},
        "classes": [{"id": "ex:A", "label_en": "A"}],
        "object_properties": [], "data_properties": [], "annotation_properties": [], "datatypes": [],
        "restrictions": [],
    }), encoding="utf-8")
    out = tmp_path / "out.json"
    assert gen.main([str(source), str(out)]) == 0
    document = json.loads(out.read_text(encoding="utf-8"))
    prefixes = document["metadata"]["prefixes"]
    for prefix, namespace in BUILTIN_PREFIXES.items():
        assert f"{prefix}={namespace}" in prefixes
    assert len(prefixes) == len(set(prefixes))


def test_cli_workbook_export_names_standard_builtin_prefixes(workbook, tmp_path):
    """The JSON a CLI run writes from a workbook carries the built-in bindings."""
    out = tmp_path / "out.json"
    assert gen.main([str(workbook(classes=[dict(id="ex:A")])), str(out)]) == 0
    document = json.loads(out.read_text(encoding="utf-8"))
    assert document["metadata"]["prefixes"] == [f"{prefix}={gen.BUILTIN_PREFIXES[prefix]}"
                                                for prefix in gen.BUILTIN_PREFIX_ORDER]


def test_written_ttl_declares_every_used_prefix(tmp_path):
    """The exported Turtle declares every prefix the graph uses, built-ins included, and stays isomorphic."""
    source = tmp_path / "project.json"
    source.write_text(json.dumps({
        "format": "simple-ontology/1",
        "metadata": {"title": "Builtins", "prefix": "", "ontoIRI": "https://example.org/o/", "versionInfo": "1.0",
                     "prefixes": ["ex=https://example.org/terms/"]},
        "classes": [{"id": "ex:A", "label_en": "A", "definition_en": "d"}],
        "object_properties": [], "data_properties": [{"id": "ex:area", "domain": ["ex:A"], "range_datatype": "xsd:decimal"},
                                                        {"id": "ex:speaker", "domain": ["ex:A"], "range_datatype": "rdf:langString"}],
        "annotation_properties": [], "datatypes": [], "restrictions": [],
        "node_shapes": [{"id": "ex:AShape", "targetClass": ["ex:A"]}],
    }), encoding="utf-8")
    out = tmp_path / "out.ttl"
    assert gen.main([str(source), str(out)]) == 0
    ttl = out.read_text(encoding="utf-8")
    for prefix, namespace in BUILTIN_PREFIXES.items():
        assert f"@prefix {prefix}: <{namespace}> ." in ttl, f"used built-in prefix {prefix} is not declared"
    assert "@prefix ex: <https://example.org/terms/> ." in ttl
    assert isomorphic(Graph().parse(data=ttl, format="turtle"), gen.build_from_json(source))
