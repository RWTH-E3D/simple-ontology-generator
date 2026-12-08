"""Editable Manchester class definitions across the file formats."""

import importlib.util
import json
from pathlib import Path

import pytest
from openpyxl import load_workbook
from owlrl import DeductiveClosure, OWLRL_Semantics
from rdflib import BNode, Graph, Namespace, OWL, RDF, RDFS
from rdflib.compare import isomorphic

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("generator_manchester", ROOT / "scripts/simple-ontology-generator.py")
gen = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gen)

EX = Namespace("https://example.org/family#")
ONTOLOGY = "https://example.org/family"
FIELD = "equivalentClassExpression"
PARENT = "ex:Person and (ex:hasChild some ex:Person)"
PARENT_WITHOUT_GROUP = "ex:Person and ex:hasChild some ex:Person"
NESTED = "ex:Person and ex:hasChild some (ex:Person and ex:hasChild some ex:Person)"
ADDITIONAL = "ex:hasChild some ex:Person"
EXTENDED = "ex:hasChild only (ex:Person or {ex:Alice, ex:Bob})"


def project(expression=PARENT):
    return {
        "metadata": {"ontoIRI": ONTOLOGY, "defaultPrefix": "ex"},
        "classes": [{"id": "ex:Parent", FIELD: expression}, {"id": "ex:Person"}],
        "object_properties": [{"id": "ex:hasChild"}],
        "data_properties": [{"id": "ex:age", "range_datatype": "xsd:integer"}],
    }


def reference_graph(expression):
    return Graph().parse(data=f"""
        @prefix ex: <{EX}> .
        @prefix owl: <{OWL}> .
        @prefix rdfs: <{RDFS}> .
        @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
        <{ONTOLOGY}> a owl:Ontology .
        ex:Person a owl:Class .
        ex:hasChild a owl:ObjectProperty .
        ex:age a owl:DatatypeProperty ; rdfs:range xsd:integer .
        ex:Parent a owl:Class ; owl:equivalentClass {expression} .
    """, format="turtle")


SOME_PERSON = "[ a owl:Restriction ; owl:onProperty ex:hasChild ; owl:someValuesFrom ex:Person ]"
PARENT_RDF = f"[ a owl:Class ; owl:intersectionOf ( ex:Person {SOME_PERSON} ) ]"
NESTED_RDF = (
    "[ a owl:Class ; owl:intersectionOf ( ex:Person "
    "[ a owl:Restriction ; owl:onProperty ex:hasChild ; "
    f"owl:someValuesFrom {PARENT_RDF} ] ) ]"
)
EXTENDED_RDF = (
    "[ a owl:Restriction ; owl:onProperty ex:hasChild ; owl:allValuesFrom "
    "[ a owl:Class ; owl:unionOf ( ex:Person [ a owl:Class ; owl:oneOf ( ex:Alice ex:Bob ) ] ) ] ]"
)


@pytest.mark.parametrize("suffix", ["json", "xlsx"])
@pytest.mark.parametrize("multiple", [False, True])
def test_author_export_import_edit_export(suffix, multiple, tmp_path):
    source = tmp_path / f"family.{suffix}"
    definitions = [PARENT, EXTENDED] if multiple else [PARENT]
    p = project(definitions if multiple else PARENT)
    if suffix == "json":
        source.write_text(json.dumps(p))
    else:
        p["classes"][0][FIELD] = ";\n".join(definitions)
        workbook = load_workbook(ROOT / "data/template.xlsx")
        for sheet in ("metadata", "classes", "object_properties", "data_properties"):
            headers = [cell.value for cell in workbook[sheet][1]]
            rows = [p[sheet]] if sheet == "metadata" else p[sheet]
            for row in rows:
                workbook[sheet].append([row.get(column) for column in headers])
        workbook.save(source)

    ttl, editable, edited_ttl = (tmp_path / name for name in ("family.ttl", "editable.json", "edited.ttl"))
    if suffix == "xlsx":
        assert gen.main([str(source), str(editable)]) == 0
        assert json.loads(editable.read_text())["classes"][0][FIELD] == (definitions if multiple else PARENT)
        editable.unlink()
    assert gen.main([str(source), str(ttl)]) == 0
    expected = reference_graph(f"{PARENT_RDF}, {EXTENDED_RDF}" if multiple else PARENT_RDF)
    assert isomorphic(Graph().parse(ttl), expected)
    assert gen.main([str(ttl), str(editable)]) == 0
    imported = json.loads(editable.read_text())
    parent = next(c for c in imported["classes"] if c["id"] == "ex:Parent")
    assert parent[FIELD] == ([PARENT_WITHOUT_GROUP, EXTENDED] if multiple else PARENT_WITHOUT_GROUP)
    parent[FIELD] = [NESTED, EXTENDED] if multiple else NESTED
    editable.write_text(json.dumps(imported))
    assert gen.main([str(editable), str(edited_ttl)]) == 0
    edited = Graph().parse(edited_ttl)
    assert isomorphic(edited, reference_graph(f"{NESTED_RDF}, {EXTENDED_RDF}" if multiple else NESTED_RDF))
    warnings = []
    roundtrip = gen.import_graph(edited, warnings)
    assert not warnings
    assert next(c for c in roundtrip["classes"] if c["id"] == "ex:Parent")[FIELD] == parent[FIELD]
    assert isomorphic(gen.build_from_rows(roundtrip), edited)


def test_precedence_and_legacy_axioms():
    p = project()
    p["classes"][0].update(equivalentTo=["ex:Caregiver"],
                           OWL_restriction_Property="ex:hasChild",
                           OWL_restriction_constraint="owl:someValuesFrom",
                           OWL_restriction_Class="ex:Person")
    p["classes"].append({"id": "ex:Caregiver"})
    p["restrictions"] = [{"class_id": "ex:Parent", "property": "ex:hasChild",
                          "constraint": "owl:allValuesFrom", "value": "ex:Person"}]
    original = gen.build_from_rows(p)
    p["classes"][0][FIELD] = PARENT_WITHOUT_GROUP
    assert isomorphic(gen.build_from_rows(p), original)
    assert (EX.Parent, OWL.equivalentClass, EX.Caregiver) in original
    assert len(list(original.objects(EX.Parent, RDFS.subClassOf))) == 2
    warnings = []
    imported = gen.import_graph(original, warnings)
    assert not warnings
    assert isomorphic(gen.build_from_rows(imported), original)


def test_owl_reasoner_requires_equivalence_for_classification():
    equivalent, subclass = project(), project("")
    subclass["classes"][0]["parent"] = ["ex:Person"]
    subclass["restrictions"] = [{"class_id": "ex:Parent", "property": "ex:hasChild",
                                 "constraint": "owl:someValuesFrom", "value": "ex:Person"}]
    for source, should_infer in ((equivalent, True), (subclass, False)):
        graph = Graph().parse(data=gen.build_from_rows(source).serialize(format="turtle"), format="turtle")
        graph.add((EX.Alice, RDF.type, EX.Person))
        graph.add((EX.Bob, RDF.type, EX.Person))
        graph.add((EX.Alice, EX.hasChild, EX.Bob))
        DeductiveClosure(OWLRL_Semantics).expand(graph)
        assert ((EX.Alice, RDF.type, EX.Parent) in graph) is should_infer
        assert (EX.Bob, RDF.type, EX.Parent) not in graph


@pytest.mark.parametrize(("expression", "error"), [
    ("ex:Person and (ex:hasChild some ex:Person", "expected '\\)'"),
    ("ex:Person and", "expected a class expression"),
    ("ex:Person ex:Person", "expected 'and'"),
    ("ex:hasChild Self", "unsupported construct 'Self'"),
    ("inverse ex:hasChild some ex:Person", "unsupported construct 'inverse'"),
    ("ex:Person that ex:hasChild some ex:Person", "unsupported construct 'that'"),
    ("ex:Person or", "expected a class expression"),
    ("not not ex:Person", "expected a class expression"),
    ("ex:hasChild only", "expected a class expression"),
    ("ex:hasChild min -1 ex:Person", "expected a non-negative integer"),
    ("ex:hasChild max 1.5 ex:Person", "expected a non-negative integer"),
    ("ex:hasChild exactly", "expected a non-negative integer"),
    ("ex:hasChild value", "for a named individual"),
    ('ex:hasChild value "Bob"', "for a named individual"),
    ("ex:hasChild value ex:Person", "must be a named individual"),
    ("ex:hasChild value owl:Thing", "must be a named individual"),
    ("ex:hasChild value rdfs:label", "must be a named individual"),
    ("ex:age value ex:Bob", "must be an object property"),
    ("ex:hasChild exactly 1 xsd:string", "must be a class"),
    ("{}", "for a named individual"),
    ("{ex:Bob,}", "for a named individual"),
    ("{ex:Bob ex:Alice}", "in the individual enumeration"),
    ("{ex:Bob, ex:age}", "must be a named individual"),
    ("{wrong:Bob}", "unknown prefix 'wrong'"),
    ("ex:Person and missing:Person", "unknown prefix 'missing'"),
    ("ex:Person and ex:Missing", "unknown class 'ex:Missing'"),
    ("ex:missing some ex:Person", "unknown object property 'ex:missing'"),
    ("ex:age some xsd:integer", "must be an object property"),
    ("ex:hasChild some ex:age", "must be a class"),
    ("ex:hasChild some xsd:string", "must be a class"),
    ("(ex:Parent)", "cannot be equivalent to itself"),
    ("(" * 150 + "ex:Person" + ")" * 150, "nesting exceeds"),
])
def test_actionable_validation(expression, error):
    with pytest.raises(ValueError, match=r"classes row 1: equivalentClassExpression: .*" + error):
        gen.build_from_rows(project(expression))


@pytest.mark.parametrize(("expression", "rdf"), [
    ("ex:Person or ex:hasChild some ex:Person and not ex:Person",
     "[ a owl:Class ; owl:unionOf ( ex:Person [ a owl:Class ; owl:intersectionOf ( "
     f"{SOME_PERSON} [ a owl:Class ; owl:complementOf ex:Person ] ) ] ) ]"),
    ("(ex:Person or ex:hasChild some ex:Person) and not (not ex:Person)",
     "[ a owl:Class ; owl:intersectionOf ( "
     f"[ a owl:Class ; owl:unionOf ( ex:Person {SOME_PERSON} ) ] "
     "[ a owl:Class ; owl:complementOf [ a owl:Class ; owl:complementOf ex:Person ] ] ) ]"),
    ("ex:hasChild value ex:Tibbs",
     "[ a owl:Restriction ; owl:onProperty ex:hasChild ; owl:hasValue ex:Tibbs ]"),
    ("{ex:Alice, ex:Bob}", "[ a owl:Class ; owl:oneOf ( ex:Alice ex:Bob ) ]"),
    (EXTENDED, EXTENDED_RDF),
    ("ex:hasChild some ex:hasChild max 2",
     "[ a owl:Restriction ; owl:onProperty ex:hasChild ; owl:someValuesFrom "
     '[ a owl:Restriction ; owl:onProperty ex:hasChild ; owl:maxCardinality "2"^^xsd:nonNegativeInteger ] ]'),
    ("ex:hasChild exactly 9007199254740993",
     '[ a owl:Restriction ; owl:onProperty ex:hasChild ; owl:cardinality "9007199254740993"^^xsd:nonNegativeInteger ]'),
])
def test_extended_operator_mapping_and_round_trip(expression, rdf):
    graph = gen.build_from_rows(project(expression))
    assert isomorphic(graph, reference_graph(rdf))
    warnings = []
    imported = gen.import_graph(Graph().parse(data=gen.serialize_turtle(graph), format="turtle"), warnings)
    assert not warnings
    assert next(c for c in imported["classes"] if c["id"] == "ex:Parent")[FIELD] == expression
    assert isomorphic(gen.build_from_rows(imported), graph)


@pytest.mark.parametrize(("op", "unqualified", "qualified"), [
    ("min", OWL.minCardinality, OWL.minQualifiedCardinality),
    ("max", OWL.maxCardinality, OWL.maxQualifiedCardinality),
    ("exactly", OWL.cardinality, OWL.qualifiedCardinality),
])
def test_cardinality_qualifier_is_optional(op, unqualified, qualified):
    expressions = [f"ex:hasChild {op} 0", f"ex:hasChild {op} 1 (ex:Person or owl:Thing)"]
    graph = gen.build_from_rows(project(expressions))
    blank, = graph.subjects(unqualified, None)
    annotated, = graph.subjects(qualified, None)
    assert graph.value(blank, OWL.onClass) is None
    assert graph.value(blank, unqualified).toPython() == 0
    assert graph.value(annotated, qualified).toPython() == 1
    filler = graph.value(annotated, OWL.onClass)
    assert list(graph.items(graph.value(filler, OWL.unionOf))) == [EX.Person, OWL.Thing]
    warnings = []
    imported = gen.import_graph(graph, warnings)
    assert not warnings
    assert next(c for c in imported["classes"] if c["id"] == "ex:Parent")[FIELD] == expressions
    assert isomorphic(gen.build_from_rows(imported), graph)


def test_expression_cardinality_warns_for_non_simple_property():
    p = project("ex:hasChild min 2 ex:Person")
    p["object_properties"][0]["characteristics"] = ["owl:TransitiveProperty"]
    warnings = []
    gen.build_from_rows(p, warnings)
    assert warnings == ["classes row 1: equivalentClassExpression: non-simple property ex:hasChild used in a cardinality restriction"]


def test_extended_owl_semantics_for_object_values_and_universal():
    p = project("ex:hasChild value ex:Tibbs or {ex:Bob}")
    p["classes"].append({"id": "ex:Supervisor", FIELD: "ex:hasChild only ex:Person"})
    graph = gen.build_from_rows(p)
    graph.add((EX.Alice, EX.hasChild, EX.Tibbs))
    graph.add((EX.Carol, RDF.type, EX.Supervisor))
    graph.add((EX.Carol, EX.hasChild, EX.Dana))
    DeductiveClosure(OWLRL_Semantics).expand(graph)
    assert (EX.Alice, RDF.type, EX.Parent) in graph
    assert (EX.Bob, RDF.type, EX.Parent) in graph
    assert (EX.Dana, RDF.type, EX.Person) in graph
    assert (EX.Carol, RDF.type, EX.Parent) not in graph


def test_reversed_axiom_full_iri_and_unsupported_expression():
    graph = gen.build_from_rows(project(f"<{EX.Person}> and ex:hasChild some owl:Thing"))
    node = graph.value(EX.Parent, OWL.equivalentClass)
    graph.remove((EX.Parent, OWL.equivalentClass, node))
    graph.add((node, OWL.equivalentClass, EX.Parent))
    union = BNode()
    graph.add((EX.Parent, OWL.equivalentClass, union))
    graph.add((union, OWL.unionOf, RDF.nil))
    warnings = []
    imported = gen.import_graph(graph, warnings)
    parent = next(c for c in imported["classes"] if c["id"] == "ex:Parent")
    assert parent[FIELD] == "ex:Person and ex:hasChild some owl:Thing"
    assert warnings[-1] == "not imported: 2 triple(s) total"
    generated = gen.build_from_rows(imported)
    assert isomorphic(generated, gen.build_from_rows(project(parent[FIELD])))


def test_each_independent_definition_is_sufficient():
    p = project([ADDITIONAL, "ex:isGuardianOf some ex:Person"])
    p["object_properties"].append({"id": "ex:isGuardianOf"})
    graph = gen.build_from_rows(p)
    warnings = []
    imported = gen.import_graph(graph, warnings)
    assert not warnings
    graph = gen.build_from_rows(imported)
    graph.add((EX.Alice, EX.hasChild, EX.Bob))
    graph.add((EX.Carol, EX.isGuardianOf, EX.Bob))
    graph.add((EX.Bob, RDF.type, EX.Person))
    DeductiveClosure(OWLRL_Semantics).expand(graph)
    assert (EX.Alice, RDF.type, EX.Parent) in graph
    assert (EX.Carol, RDF.type, EX.Parent) in graph
    assert (EX.Bob, RDF.type, EX.Parent) not in graph


def test_semicolon_inside_full_iri():
    iri = EX["Person;other"]
    first = f"ex:hasChild some <{iri}>"
    p = project(f"{first}; {ADDITIONAL}")
    p["classes"].append({"id": f"<{iri}>"})
    graph = gen.build_from_rows(p)
    warnings = []
    imported = gen.import_graph(graph, warnings)
    parent = next(c for c in imported["classes"] if c["id"] == "ex:Parent")
    assert parent[FIELD] == [first, ADDITIONAL]
    assert not warnings
    assert isomorphic(gen.build_from_rows(imported), graph)


def test_multiple_definitions_report_error_position():
    with pytest.raises(ValueError, match=r"equivalentClassExpression definition 2: .*unknown class"):
        gen.build_from_rows(project([ADDITIONAL, "ex:Missing"]))


@pytest.mark.parametrize(("prefix", "suffix", "count"), [
    ("ex:Person and ", "", 127),
    ("ex:hasChild some (ex:Person and ", ")", 125),
])
def test_maximum_nesting_round_trips(prefix, suffix, count, tmp_path):
    expression = prefix + "ex:hasChild some " * count + "ex:Person" + suffix
    graph = gen.build_from_rows(project(expression))
    ttl = tmp_path / "nested.ttl"
    gen.write_graph(graph, ttl, "turtle")
    warnings = []
    imported = gen.import_graph(Graph().parse(ttl), warnings)
    assert not warnings
    assert next(c for c in imported["classes"] if c["id"] == "ex:Parent")[FIELD] == expression
    rebuilt = gen.build_from_rows(imported)
    assert isomorphic(rebuilt, graph)
    too_deep = prefix + "ex:hasChild some " * (count + 1) + "ex:Person" + suffix
    with pytest.raises(ValueError, match="nesting exceeds 128 levels"):
        gen.build_from_rows(project(too_deep))
