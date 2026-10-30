"""Ontology bundle export: POST /api/bundle returns a ZIP of Turtle files and a catalog."""

from __future__ import annotations

import importlib.util
import io
import json
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from urllib.parse import unquote

import pytest
from rdflib import Graph, URIRef
from rdflib.compare import isomorphic
from rdflib.namespace import OWL

ROOT = Path(__file__).resolve().parent.parent


def _module(name: str, filename: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


gen = _module("generator_bundle_tests", "simple-ontology-generator.py")
server_module = _module("gui_server_bundle_tests", "gui-server.py")
CATALOG_NS = "{urn:oasis:names:tc:entity:xmlns:xml:catalog}"


def project(iri: str, prefix: str = "ex", **metadata):
    """A small valid project whose ontology IRI is iri."""
    return {
        "format": "simple-ontology/1",
        "metadata": {"title": "Example", "prefix": prefix, "ontoIRI": iri, **metadata},
        "classes": [{"id": f"{prefix}:Room", "label_en": "Room"}],
    }


def post(value, *, raw: bytes | None = None, length: int | None = None, header=True):
    """Call the handler in memory, as tests/test_json_server.py does without sockets."""
    body = raw if raw is not None else json.dumps(value).encode("utf-8")

    class MemoryHandler:
        _send_json = server_module.Handler._send_json

        def __init__(self):
            self.path = "/api/bundle"
            self.headers = {"Content-Length": str(len(body) if length is None else length)}
            if header:
                self.headers["X-Ontology-Canvas"] = "1"
            self.rfile = io.BytesIO(body)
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

    handler = MemoryHandler()
    server_module.Handler.do_POST(handler)
    return handler.status, handler.response_headers, handler.wfile.getvalue()


def bundle(*entries):
    return {"projects": [{"name": name, "project": value} for name, value in entries]}


def catalog_map(archive: zipfile.ZipFile) -> dict[str, str]:
    root = ET.fromstring(archive.read("catalog-v001.xml"))
    return {e.get("name"): e.get("uri") for e in root.iter(f"{CATALOG_NS}uri")}


def error(body: bytes) -> str:
    return json.loads(body)["error"]


def test_bundle_zip_has_one_turtle_per_project_and_a_catalog():
    core = project("https://example.org/core", versionIRI="https://example.org/core/1.0")
    ext = project("https://example.org/ext", "ext", importsOnto="https://example.org/core")
    status, headers, body = post(bundle(("core.json", core), ("ext.json", ext)))
    assert status == 200
    assert headers["Content-Type"] == "application/zip"
    assert headers["Content-Disposition"] == 'attachment; filename="ontology-bundle.zip"'
    assert json.loads(headers["X-Ontology-Warnings"]) == []
    with zipfile.ZipFile(io.BytesIO(body)) as archive:
        assert sorted(archive.namelist()) == ["catalog-v001.xml", "core.ttl", "ext.ttl"]
        assert isomorphic(Graph().parse(data=archive.read("core.ttl"), format="turtle"),
                          gen.build_from_rows(core))
        assert catalog_map(archive) == {
            "https://example.org/core": "core.ttl",
            "https://example.org/core/1.0": "core.ttl",
            "https://example.org/ext": "ext.ttl",
        }


def test_derived_version_iri_is_mapped_too():
    value = project("https://example.org/core", versionInfo="2.1")
    status, _, body = post(bundle(("core.json", value)))
    assert status == 200
    graph = gen.build_from_rows(value)
    version = next(graph.objects(URIRef("https://example.org/core"), OWL.versionIRI))
    with zipfile.ZipFile(io.BytesIO(body)) as archive:
        assert catalog_map(archive)[str(version)] == "core.ttl"


def test_extracted_bundle_resolves_imports_offline(tmp_path):
    core = project("https://example.org/core", versionIRI="https://example.org/core/1.0")
    ext = project("https://example.org/ext", "ext", importsOnto="https://example.org/core/1.0")
    status, _, body = post(bundle(("My Core.json", core), ("ext.json", ext)))
    assert status == 200
    with zipfile.ZipFile(io.BytesIO(body)) as archive:
        archive.extractall(tmp_path)
    mapping, warnings = gen.read_catalog(tmp_path / "catalog-v001.xml")
    assert warnings == []
    assert mapping["https://example.org/core/1.0"] == tmp_path / "My Core.ttl"
    for iri, local in mapping.items():
        assert local.exists() and gen.declaration_warnings(iri, local) == []
    # The catalog URI is percent-encoded; it decodes to the actual entry name.
    with zipfile.ZipFile(io.BytesIO(body)) as archive:
        assert catalog_map(archive)["https://example.org/core"] == "My%20Core.ttl"
        assert unquote("My%20Core.ttl") in archive.namelist()


def test_external_imports_are_warned_not_copied():
    value = project("https://example.org/core", importsOnto="http://www.w3.org/2006/time")
    status, headers, body = post(bundle(("core.json", value)))
    assert status == 200
    warnings = json.loads(headers["X-Ontology-Warnings"])
    assert any("core.ttl" in w and "http://www.w3.org/2006/time" in w and "not in the bundle" in w
               for w in warnings)
    with zipfile.ZipFile(io.BytesIO(body)) as archive:
        assert sorted(archive.namelist()) == ["catalog-v001.xml", "core.ttl"]
        assert "http://www.w3.org/2006/time" not in catalog_map(archive)


@pytest.mark.parametrize("hint, expected", [
    ("core.json", "core.ttl"),
    ("core.TTL", "core.ttl"),
    ("../../etc/passwd", "passwd.ttl"),
    ("..\\..\\Windows\\win.ini", "win.ini.ttl"),
    ("/abs/path/x.json", "x.ttl"),
    ("..", "ontology.ttl"),
    ("", "ontology.ttl"),
    (None, "ontology.ttl"),
    ("CON", "CON_.ttl"),
    ("nul.json", "nul_.ttl"),
    ("com1.txt", "com1.txt_.ttl"),
    ('a<b>c:d"e|f?g*h\x00.json', "a_b_c_d_e_f_g_h_.ttl"),
    (" .hidden. ", "hidden.ttl"),
    ("Gebäude.json", "Gebäude.ttl"),
])
def test_bundle_filename_is_a_safe_basename(hint, expected):
    assert server_module.bundle_filename(hint) == expected


def test_casefold_collisions_and_traversal_names_are_disambiguated():
    entries = [(name, project(f"https://example.org/o{i}", f"p{i}"))
               for i, name in enumerate(["Core.json", "core.json", "x/CORE.ttl", "../core", "catalog-v001.xml"])]
    status, _, body = post(bundle(*entries))
    assert status == 200
    with zipfile.ZipFile(io.BytesIO(body)) as archive:
        names = archive.namelist()
        assert names == ["Core.ttl", "core-2.ttl", "CORE-3.ttl", "core-4.ttl", "catalog-v001.xml.ttl",
                         "catalog-v001.xml"]
        assert all("/" not in n and "\\" not in n and not n.startswith(".") for n in names)
        assert catalog_map(archive)["https://example.org/o1"] == "core-2.ttl"


def test_duplicate_ontology_or_version_iris_are_rejected():
    status, _, body = post(bundle(("a.json", project("https://example.org/same")),
                                  ("b.json", project("https://example.org/same", "b"))))
    assert status == 400
    assert "https://example.org/same" in error(body) and "projects[2] (b.json)" in error(body)
    # A version IRI clashing with another project's ontology IRI is a duplicate too.
    status, _, body = post(bundle(
        ("a.json", project("https://example.org/a")),
        ("b.json", project("https://example.org/b", "b", versionIRI="https://example.org/a"))))
    assert status == 400 and "https://example.org/a" in error(body)


@pytest.mark.parametrize("value, message", [
    ({"projects": []}, "no projects"),
    ({}, '"projects" list'),
    ([], '"projects" list'),
    ({"projects": [{"name": "x.json"}]}, 'projects[1]: expected an object with a "project" object'),
    ({"projects": ["nope"]}, "projects[1]"),
    ({"projects": [{"name": 3, "project": {}}]}, "name must be a string"),
])
def test_invalid_bundle_requests_are_400(value, message):
    status, headers, body = post(value)
    assert status == 400 and headers["Content-Type"].startswith("application/json")
    assert message in error(body)


def test_too_many_projects_is_400():
    entries = [(f"p{i}.json", project(f"https://example.org/o{i}", f"p{i}")) for i in range(51)]
    status, _, body = post(bundle(*entries))
    assert status == 400 and "at most 50" in error(body)
    status, _, _ = post(bundle(*entries[:50]))
    assert status == 200


def test_one_invalid_project_blocks_the_whole_export():
    bad = project("https://example.org/bad", "bad")
    bad["classes"] = [{"id": "nope:Room"}]
    status, headers, body = post(bundle(("good.json", project("https://example.org/good")),
                                        ("bad.json", bad)))
    assert status == 400 and headers["Content-Type"].startswith("application/json")
    assert "projects[2] (bad.json)" in error(body) and "classes row 1" in error(body)


def test_project_without_ontology_iri_cannot_enter_bundle():
    status, _, body = post(bundle(("empty.json", {"format": "simple-ontology/1", "classes": []})))
    assert status == 400 and "Ontology IRI is required" in error(body)


def test_malformed_json_is_400():
    status, _, body = post(None, raw=b"{not json")
    assert status == 400 and json.loads(body)["error"]


def test_request_body_gate_and_header_are_kept():
    status, _, body = post(None, raw=b"", length=server_module.MAX_BODY + 1)
    assert status == 413 and "10 MB" in error(body)
    status, _, _ = post(bundle(("a.json", project("https://example.org/a"))), header=False)
    assert status == 403


def test_aggregate_turtle_cap_is_413(monkeypatch):
    monkeypatch.setattr(server_module, "MAX_BUNDLE_TURTLE", 200)
    status, _, body = post(bundle(("a.json", project("https://example.org/a")),
                                  ("b.json", project("https://example.org/b", "b"))))
    assert status == 413 and "50 MB" in error(body)


def test_bundle_never_touches_the_server_filesystem(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    secret = tmp_path / "secret.ttl"
    secret.write_text("<urn:a> <urn:b> <urn:c> .", encoding="utf-8")
    value = project("https://example.org/a", importsOnto=secret.as_uri())
    status, headers, body = post(bundle((str(secret), value)))
    assert status == 200
    assert sorted(p.name for p in tmp_path.iterdir()) == ["secret.ttl"]
    with zipfile.ZipFile(io.BytesIO(body)) as archive:
        assert sorted(archive.namelist()) == ["catalog-v001.xml", "secret.ttl"]
        assert b"urn:a" not in archive.read("secret.ttl")
    assert any("not in the bundle" in w for w in json.loads(headers["X-Ontology-Warnings"]))


def test_other_endpoints_still_work():
    value = project("https://example.org/a")
    for endpoint in ("/api/validate", "/api/ttl"):
        handler_status = None
        body = json.dumps(value).encode()

        class MemoryHandler:
            _send_json = server_module.Handler._send_json
            path = endpoint
            headers = {"Content-Length": str(len(body)), "X-Ontology-Canvas": "1"}
            rfile = io.BytesIO(body)
            wfile = io.BytesIO()
            response_headers: dict = {}

            def send_response(self, status):
                nonlocal handler_status
                handler_status = status

            def send_header(self, name, value):
                self.response_headers[name] = value

            def end_headers(self):
                pass

        server_module.Handler.do_POST(MemoryHandler())
        assert handler_status == 200
