"""Union fillers in class restrictions and data property range unions (#11)."""
import importlib.util
import json
from pathlib import Path

import pytest
from rdflib import BNode, Literal, Namespace, URIRef
from rdflib.collection import Collection
from rdflib.compare import isomorphic
from rdflib.namespace import OWL, RDF, RDFS, XSD

spec = importlib.util.spec_from_file_location('union_generator', Path(__file__).resolve().parents[1] / 'scripts/simple-ontology-generator.py')
gen = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gen)

CORE = Namespace('https://example.org/core#')
SCHEMA = Namespace('https://schema.org/')


def project(**sheets):
    return {
        'metadata': {'ontoIRI': 'https://example.org/core', 'defaultPrefix': 'core',
                     'prefixes': ['core=https://example.org/core#', 'schema=https://schema.org/']},
        'classes': [{'id': 'core:Publication'}, {'id': 'core:Person'}, {'id': 'core:Organization'}],
        **sheets,
    }


def restriction_filler(graph, cls, predicate):
    (node,) = [n for n in graph.objects(cls, RDFS.subClassOf) if (n, RDF.type, OWL.Restriction) in graph]
    return graph.value(node, predicate)


def members(graph, node, kind):
    assert isinstance(node, BNode) and (node, RDF.type, kind) in graph
    return set(Collection(graph, graph.value(node, OWL.unionOf)))


def roundtrip(graph):
    warnings = []
    imported = gen.import_graph(graph, warnings)
    assert not warnings
    assert isomorphic(gen.build_from_rows(imported), graph)
    return imported


def test_external_property_restriction_takes_a_class_union():
    graph = gen.build_from_rows(project(restrictions=[{
        'class_id': 'core:Publication', 'property': 'schema:author', 'constraint': 'owl:allValuesFrom',
        'value': ['schema:Person', 'schema:Organization']}]))
    filler = restriction_filler(graph, CORE.Publication, OWL.allValuesFrom)
    assert members(graph, filler, OWL.Class) == {SCHEMA.Person, SCHEMA.Organization}
    assert not list(graph.triples((SCHEMA.author, RDFS.domain, None)))
    imported = roundtrip(graph)
    assert imported['restrictions'][0]['value'] == ['schema:Person', 'schema:Organization']


def test_data_property_restriction_takes_a_datatype_union():
    graph = gen.build_from_rows(project(
        data_properties=[{'id': 'core:identifier', 'range_datatype': 'xsd:string'}],
        restrictions=[{'class_id': 'core:Publication', 'property': 'core:identifier',
                       'constraint': 'owl:someValuesFrom', 'value': 'xsd:string; xsd:anyURI'}]))
    filler = restriction_filler(graph, CORE.Publication, OWL.someValuesFrom)
    assert members(graph, filler, RDFS.Datatype) == {XSD.string, XSD.anyURI}
    roundtrip(graph)


def test_external_datatype_union_is_typed_as_datatype():
    graph = gen.build_from_rows(project(restrictions=[{
        'class_id': 'core:Publication', 'property': 'schema:identifier', 'constraint': 'owl:allValuesFrom',
        'value': ['xsd:string', 'xsd:anyURI']}]))
    members(graph, restriction_filler(graph, CORE.Publication, OWL.allValuesFrom), RDFS.Datatype)
    with pytest.raises(ValueError, match='mixes classes and datatypes'):
        gen.build_from_rows(project(restrictions=[{
            'class_id': 'core:Publication', 'property': 'schema:identifier', 'constraint': 'owl:allValuesFrom',
            'value': ['xsd:string', 'schema:Thing']}]))


def test_qualified_cardinality_takes_a_union():
    graph = gen.build_from_rows(project(
        object_properties=[{'id': 'core:hasAuthor'}],
        restrictions=[{'class_id': 'core:Publication', 'property': 'core:hasAuthor', 'constraint': 'owl:minCardinality',
                       'value': '1', 'onClass': ['core:Person', 'core:Organization']}]))
    filler = restriction_filler(graph, CORE.Publication, OWL.onClass)
    assert members(graph, filler, OWL.Class) == {CORE.Person, CORE.Organization}
    imported = roundtrip(graph)
    assert imported['restrictions'][0]['onClass'] == ['core:Person', 'core:Organization']


@pytest.mark.parametrize('constraint, value', [('owl:hasValue', ['core:a', 'core:b']), ('owl:minCardinality', ['1', '2'])])
def test_only_class_constraints_take_a_union(constraint, value):
    with pytest.raises(ValueError, match='takes one value'):
        gen.build_from_rows(project(object_properties=[{'id': 'core:hasAuthor'}], restrictions=[{
            'class_id': 'core:Publication', 'property': 'core:hasAuthor', 'constraint': constraint, 'value': value}]))


def test_has_value_literal_is_not_split_at_semicolons():
    graph = gen.build_from_rows(project(
        data_properties=[{'id': 'core:note'}],
        restrictions=[{'class_id': 'core:Publication', 'property': 'core:note',
                       'constraint': 'owl:hasValue', 'value': '"a; b"'}]))
    assert restriction_filler(graph, CORE.Publication, OWL.hasValue) == Literal('a; b')


def test_data_property_range_union():
    graph = gen.build_from_rows(project(data_properties=[
        {'id': 'core:identifier', 'range_datatype': ['xsd:string', 'xsd:anyURI'], 'range_mode': 'union'},
        {'id': 'core:code', 'range_datatype': ['xsd:string', 'xsd:token']}]))
    assert members(graph, graph.value(CORE.identifier, RDFS.range), RDFS.Datatype) == {XSD.string, XSD.anyURI}
    assert set(graph.objects(CORE.code, RDFS.range)) == {XSD.string, XSD.token}
    imported = roundtrip(graph)
    rows = {row['id']: row for row in imported['data_properties']}
    assert (rows['core:identifier']['range_datatype'], rows['core:identifier']['range_mode']) == (['xsd:string', 'xsd:anyURI'], 'union')
    assert (rows['core:code']['range_datatype'], rows['core:code']['range_mode']) == (['xsd:string', 'xsd:token'], '')


def test_json_keeps_single_values_as_strings(tmp_path):
    rows = gen._project_rows(project(
        data_properties=[{'id': 'core:identifier', 'range_datatype': 'xsd:string; xsd:anyURI', 'range_mode': 'union'},
                         {'id': 'core:title', 'range_datatype': 'xsd:string'}],
        restrictions=[{'class_id': 'core:Publication', 'property': 'schema:author',
                       'constraint': 'owl:allValuesFrom', 'value': 'schema:Person; schema:Organization'},
                      {'class_id': 'core:Publication', 'property': 'core:title', 'constraint': 'owl:someValuesFrom',
                       'value': 'xsd:string'}]))
    gen.write_json(rows, tmp_path / 'out.json')
    out = json.loads((tmp_path / 'out.json').read_text())
    assert [p['range_datatype'] for p in out['data_properties']] == [['xsd:string', 'xsd:anyURI'], 'xsd:string']
    assert [r['value'] for r in out['restrictions']] == [['schema:Person', 'schema:Organization'], 'xsd:string']
    assert [r['onClass'] for r in out['restrictions']] == ['', '']
