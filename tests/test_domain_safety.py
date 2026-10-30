"""Global property axioms must be visible to authors reusing vocabularies."""
import importlib.util
from pathlib import Path

from rdflib import URIRef
from rdflib.namespace import RDFS

spec = importlib.util.spec_from_file_location('domain_generator', Path(__file__).resolve().parents[1] / 'scripts/simple-ontology-generator.py')
gen = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gen)


def test_external_domain_and_implicit_intersection_warn_without_rewriting():
    project = {
        'metadata': {'ontoIRI': 'https://example.org/core', 'defaultPrefix': 'core',
                     'prefixes': ['core=https://example.org/core#', 'schema=https://schema.org/',
                                  'dcat=http://www.w3.org/ns/dcat#', 'dcterms=http://purl.org/dc/terms/']},
        'classes': [{'id': 'core:Project'}],
        'object_properties': [{'id': 'schema:author', 'domain': ['dcterms:BibliographicResource']}],
        'data_properties': [{'id': 'dcat:keyword', 'domain': ['core:Project', 'dcterms:BibliographicResource'],
                             'range_datatype': 'xsd:string'}],
    }
    warnings, notes = [], []
    graph = gen.build_from_rows(project, warnings, notes)
    assert (URIRef('https://schema.org/author'), RDFS.domain, URIRef('http://purl.org/dc/terms/BibliographicResource')) in graph
    assert not any('global' in w for w in warnings)
    assert len(notes) == 1 and 'global' in notes[0]
    assert notes[0].startswith('2 properties') and 'schema:author, dcat:keyword' in notes[0]
    assert any('dcat:keyword' in w and 'intersection' in w for w in warnings)

