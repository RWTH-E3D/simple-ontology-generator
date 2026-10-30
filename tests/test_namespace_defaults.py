"""Only inferred term namespaces acquire a separator; ontology identities do not."""
import importlib.util
from pathlib import Path

import pytest
from rdflib import URIRef
from rdflib.namespace import RDF, OWL

spec = importlib.util.spec_from_file_location('namespace_generator', Path(__file__).resolve().parents[1] / 'scripts/simple-ontology-generator.py')
gen = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gen)


@pytest.mark.parametrize('base, namespace', [
    ('https://example.org/core', 'https://example.org/core#'),
    ('https://example.org/core/', 'https://example.org/core/'),
    ('https://example.org/core#', 'https://example.org/core#'),
    ('urn:example:core:', 'urn:example:core:'),
])
def test_derived_term_namespace(base, namespace):
    metadata = {'prefix': 'ex', 'ontoIRI': base}
    graph = gen.build_from_rows({'metadata': metadata, 'classes': [{'id': 'ex:Person'}]})
    assert (URIRef(base), RDF.type, OWL.Ontology) in graph
    assert (URIRef(namespace + 'Person'), RDF.type, OWL.Class) in graph
    assert gen._project_prefixes(metadata)[0]['ex'] == namespace


def test_explicit_separatorless_namespace_is_preserved():
    base = 'https://example.org/core'
    graph = gen.build_from_rows({'metadata': {'ontoIRI': base, 'defaultPrefix': 'ex', 'prefixes': ['ex=' + base]},
                                 'classes': [{'id': 'ex:Person'}]})
    assert (URIRef(base + 'Person'), RDF.type, OWL.Class) in graph
