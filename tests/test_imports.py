"""Local imports: XML catalogs written by the generator and /api/imports (docs/imports.md)."""

from __future__ import annotations

import importlib.util
import json
import shutil
import threading
import xml.etree.ElementTree as ET
from contextlib import contextmanager
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import pytest

ROOT = Path(__file__).resolve().parent.parent
CORE = "https://example.org/onto/core/"
NS = "{urn:oasis:names:tc:entity:xmlns:xml:catalog}"


def _module(name: str, filename: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


gen = _module("generator_import_tests", "simple-ontology-generator.py")
server_module = _module("gui_server_import_tests", "gui-server.py")


def uris(catalog: Path) -> dict[str, str]:
    root = ET.parse(catalog).getroot()
    return {el.get("name"): el.get("uri") for el in root.iter(f"{NS}uri")}


@pytest.fixture
def out(tmp_path):
    """An output directory holding a copy of core.ttl."""
    directory = tmp_path / "out"
    directory.mkdir()
    shutil.copy(ROOT / "tests/fixtures/core.ttl", directory / "core.ttl")
    return directory


def generate(out_dir: Path, *extra: str, capsys=None) -> tuple[int, str]:
    code = gen.main([str(ROOT / "tests/fixtures/tbox.xlsx"), str(out_dir / "tbox.ttl"), "--force", *extra])
    return code, capsys.readouterr().err if capsys else ""


def test_catalog_written_with_relative_path(out, capsys):
    code, err = generate(out, "--import-map", f"core={out / 'core.ttl'}", capsys=capsys)
    assert code == 0, err
    assert uris(out / "catalog-v001.xml") == {CORE: "core.ttl"}
    assert [line for line in err.splitlines() if "warning" in line] == []


def test_catalog_relative_path_to_another_directory(tmp_path, capsys):
    target = tmp_path / "build"
    target.mkdir()
    code, err = generate(target, "--import-map", f"{CORE}={ROOT / 'tests/fixtures/core.ttl'}", capsys=capsys)
    assert code == 0, err
    entry = uris(target / "catalog-v001.xml")[CORE]
    assert not Path(entry).is_absolute() and (target / entry).resolve() == (ROOT / "tests/fixtures/core.ttl").resolve()


def test_no_mapping_warns_and_writes_nothing(out, capsys):
    code, err = generate(out, capsys=capsys)
    assert code == 0
    assert f"imports {CORE}: no import map entry" in err
    assert not (out / "catalog-v001.xml").exists()


def test_no_catalog_option(out, capsys):
    code, _ = generate(out, "--import-map", f"core={out / 'core.ttl'}", "--no-catalog", capsys=capsys)
    assert code == 0
    assert not (out / "catalog-v001.xml").exists()


def test_missing_file_and_mismatched_ontology_warn(out, tmp_path, capsys):
    _, err = generate(out, "--import-map", f"core={tmp_path / 'nope.ttl'}", capsys=capsys)
    assert "does not exist" in err
    assert uris(out / "catalog-v001.xml") == {CORE: "../nope.ttl"}  # ready once the file is created
    other = tmp_path / "other.ttl"
    other.write_text("@prefix owl: <http://www.w3.org/2002/07/owl#> . <https://x.org/o/> a owl:Ontology .")
    _, err = generate(out, "--import-map", f"core={other}", capsys=capsys)
    assert "declares owl:Ontology https://x.org/o/, not https://example.org/onto/core/" in err
    assert CORE in uris(out / "catalog-v001.xml")  # still written: the user asked for it


def test_version_iri_counts_as_the_import(out, tmp_path, capsys):
    versioned = tmp_path / "core-v.ttl"
    versioned.write_text(f"@prefix owl: <http://www.w3.org/2002/07/owl#> . "
                         f"<https://x.org/core> a owl:Ontology ; owl:versionIRI <{CORE}> .")
    _, err = generate(out, "--import-map", f"core={versioned}", capsys=capsys)
    assert "declares owl:Ontology" not in err


PROTEGE = f"""<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<catalog prefer="public" xmlns="urn:oasis:names:tc:entity:xmlns:xml:catalog">
    <!-- kept by the merge -->
    <group id="Folder Repository, directory=file:////wsl.localhost/Ubuntu/x/, recursive=true" prefer="public" xml:base=""/>
    <uri id="User Entered Import Resolution" name="https://other.org/o/" uri="other.ttl"/>
    <uri id="User Entered Import Resolution" name="{CORE}" uri="old/core.ttl"/>
</catalog>
"""


def test_merge_keeps_existing_entries_and_only_import_map_overrides(out, capsys):
    catalog = out / "catalog-v001.xml"
    catalog.write_text(PROTEGE, encoding="utf-8")
    # The existing entry for core wins over a --catalog mapping ...
    other_catalog = out / "other-catalog.xml"
    other_catalog.write_text(f'<catalog xmlns="urn:oasis:names:tc:entity:xmlns:xml:catalog">'
                             f'<uri name="{CORE}" uri="core.ttl"/></catalog>')
    _, err = generate(out, "--catalog", str(other_catalog), capsys=capsys)
    assert uris(catalog)[CORE] == "old/core.ttl"
    assert "folder repository group" in err
    # ... but an explicit --import-map updates it, keeping everything else.
    _, err = generate(out, "--import-map", f"core={out / 'core.ttl'}", capsys=capsys)
    assert "updated to 'core.ttl'" in err
    text = catalog.read_text(encoding="utf-8")
    assert uris(catalog) == {"https://other.org/o/": "other.ttl", CORE: "core.ttl"}
    assert "kept by the merge" in text and "Folder Repository" in text


def test_unchanged_catalog_is_not_rewritten(out, capsys):
    generate(out, "--import-map", f"core={out / 'core.ttl'}", capsys=capsys)
    catalog = out / "catalog-v001.xml"
    catalog.write_text(catalog.read_text() + "<!-- marker -->\n")
    generate(out, "--import-map", f"core={out / 'core.ttl'}", capsys=capsys)
    assert catalog.read_text().endswith("<!-- marker -->\n")


def test_catalog_with_doctype_is_rejected(out, capsys):
    (out / "catalog-v001.xml").write_text(
        '<?xml version="1.0"?><!DOCTYPE c [<!ENTITY x "y">]><catalog xmlns="urn:oasis:names:tc:entity:xmlns:xml:catalog"/>')
    code, err = generate(out, "--import-map", f"core={out / 'core.ttl'}", capsys=capsys)
    assert code == 1 and "DOCTYPE" in err


def test_read_catalog_resolves_xml_base_and_groups(tmp_path):
    catalog = tmp_path / "c.xml"
    catalog.write_text('<catalog xmlns="urn:oasis:names:tc:entity:xmlns:xml:catalog">'
                       '<group xml:base="sub/"><uri name="https://a.org/" uri="a.ttl"/></group>'
                       f'<uri name="https://b.org/" uri="{(tmp_path / "b.ttl").as_uri()}"/></catalog>')
    mapping, warnings = gen.read_catalog(catalog)
    assert mapping["https://a.org/"] == tmp_path / "sub" / "a.ttl"
    assert mapping["https://b.org/"] == tmp_path / "b.ttl"
    assert warnings == []


def test_new_and_updated_entries_resolve_against_xml_base(out, tmp_path, capsys):
    """Entries are written relative to the xml:base that applies to them, so they point to the mapped file."""
    catalog = out / "catalog-v001.xml"
    catalog.write_text(f'<catalog xmlns="urn:oasis:names:tc:entity:xmlns:xml:catalog" xml:base="lib/">'
                       f'<group xml:base="old/"><uri name="https://other.org/o/" uri="o.ttl"/></group></catalog>')
    _, err = generate(out, "--import-map", f"core={out / 'core.ttl'}", capsys=capsys)
    assert uris(catalog)[CORE] == "../core.ttl"
    assert gen.read_catalog(catalog)[0][CORE].resolve() == (out / "core.ttl").resolve()

    catalog.write_text(f'<catalog xmlns="urn:oasis:names:tc:entity:xmlns:xml:catalog" xml:base="lib/">'
                       f'<group xml:base="old/"><uri name="{CORE}" uri="core.ttl"/></group></catalog>')
    _, err = generate(out, "--import-map", f"core={out / 'core.ttl'}", capsys=capsys)
    assert "updated to '../../core.ttl'" in err
    assert gen.read_catalog(catalog)[0][CORE].resolve() == (out / "core.ttl").resolve()


def test_non_local_xml_base_gets_a_file_url(out, capsys):
    catalog = out / "catalog-v001.xml"
    catalog.write_text('<catalog xmlns="urn:oasis:names:tc:entity:xmlns:xml:catalog" xml:base="https://mirror.org/"/>')
    generate(out, "--import-map", f"core={out / 'core.ttl'}", capsys=capsys)
    assert uris(catalog)[CORE] == (out / "core.ttl").resolve().as_uri()
    assert gen.read_catalog(catalog)[0][CORE] == (out / "core.ttl").resolve()


def test_percent_encoded_paths(tmp_path, capsys):
    out = tmp_path / "out"
    (out / "my lib").mkdir(parents=True)
    shutil.copy(ROOT / "tests/fixtures/core.ttl", out / "my lib" / "core 1.ttl")
    generate(out, "--import-map", f"core={out / 'my lib' / 'core 1.ttl'}", capsys=capsys)
    catalog = out / "catalog-v001.xml"
    assert uris(catalog)[CORE] == "my%20lib/core%201.ttl"
    assert gen.read_catalog(catalog)[0][CORE] == out / "my lib" / "core 1.ttl"


def test_read_catalog_ignores_non_local_entries(tmp_path):
    catalog = tmp_path / "c.xml"
    catalog.write_text('<catalog xmlns="urn:oasis:names:tc:entity:xmlns:xml:catalog">'
                       '<uri name="https://a.org/" uri="https://mirror.org/a.ttl"/></catalog>')
    mapping, warnings = gen.read_catalog(catalog)
    assert mapping == {} and "not a local file" in warnings[0]


# ---- /api/imports ----------------------------------------------------------

@contextmanager
def server(import_map=None, catalogs=None):
    try:
        srv = server_module.create_server(0, import_map, catalogs)
    except PermissionError:
        pytest.skip("sockets are not available")
    thread = threading.Thread(target=srv.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{srv.server_port}"
    finally:
        srv.shutdown()
        srv.server_close()
        thread.join()


def post(base, endpoint, body, header=True):
    data = body if isinstance(body, bytes) else json.dumps(body).encode()
    headers = {"Content-Type": "application/json", **({"X-Ontology-Canvas": "1"} if header else {})}
    try:
        with urlopen(Request(base + endpoint, data=data, headers=headers)) as response:
            return response.status, json.loads(response.read())
    except HTTPError as error:
        return error.code, json.loads(error.read())


def tbox_like(imports, prefix="ex", external=()):
    return {"metadata": {"prefix": prefix, "ontoIRI": "https://example.org/o/", "importsOnto": imports,
                         "externalPrefixes": list(external)}}


def test_api_imports_loaded_unmapped_and_error(tmp_path):
    imports = [f"core={CORE}", "https://unmapped.org/o/", "bad=https://bad.org/o/"]
    with server({"core": ROOT / "tests/fixtures/core.ttl", "https://bad.org/o/": tmp_path / "missing.ttl"}) as base:
        status, body = post(base, "/api/imports", tbox_like(imports))
    assert status == 200
    by_iri = {entry["iri"]: entry for entry in body["imports"]}
    core = by_iri[CORE]
    assert core["status"] == "loaded" and core["prefix"] == "core" and core["source"].endswith("tests/fixtures/core.ttl")
    space = next(t for t in core["terms"] if t["id"] == "core:Space")
    assert space["kind"] == "class"
    assert {t["kind"] for t in core["terms"]} >= {"class", "op"}
    assert by_iri["https://unmapped.org/o/"]["status"] == "unmapped"
    assert "--import-map" in by_iri["https://unmapped.org/o/"]["message"]
    assert by_iri["https://bad.org/o/"]["status"] == "error" and "does not exist" in by_iri["https://bad.org/o/"]["message"]


def test_api_imports_uses_the_projects_prefixes(tmp_path):
    with server({CORE: ROOT / "tests/fixtures/core.ttl"}) as base:
        _, body = post(base, "/api/imports", tbox_like([f"c={CORE}"]))
    ids = {t["id"] for t in body["imports"][0]["terms"]}
    assert "c:Space" in ids and not any(i.startswith("core:") for i in ids)


def test_api_imports_follows_imports_transitively_once(tmp_path):
    a, b = tmp_path / "a.ttl", tmp_path / "b.ttl"
    head = "@prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> ."
    a.write_text(f"{head} <https://a.org/> a owl:Ontology ; owl:imports <https://b.org/> . "
                 '<https://a.org/X> a owl:Class ; rdfs:label "x"@en, "x-de"@de .')
    b.write_text(f"{head} <https://b.org/> a owl:Ontology ; owl:imports <https://a.org/> . "
                 "<https://b.org/Y> a owl:Class ; rdfs:subClassOf <https://a.org/X> .")
    with server({"https://a.org/": a, "https://b.org/": b}) as base:
        _, body = post(base, "/api/imports", tbox_like(["a=https://a.org/"], external=["b=https://b.org/"]))
    entries = body["imports"]
    assert [e["iri"] for e in entries] == ["https://a.org/", "https://b.org/"]  # the cycle back to a is not repeated
    assert entries[1]["via"] == "https://a.org/"
    assert entries[0]["terms"][0]["label"] == "x"
    assert entries[1]["terms"][0] == {"id": "b:Y", "kind": "class", "label": "", "parents": ["a:X"]}


def test_api_imports_header_and_body_checks():
    with server() as base:
        assert post(base, "/api/imports", tbox_like([]), header=False)[0] == 403
        assert post(base, "/api/imports", [1, 2])[0] == 400
        assert post(base, "/api/imports", b"not json")[0] == 400
        assert post(base, "/api/imports", tbox_like([])) == (200, {"imports": []})


def test_api_imports_lists_individuals_and_datatypes(tmp_path):
    onto = tmp_path / "a.ttl"
    onto.write_text("@prefix owl: <http://www.w3.org/2002/07/owl#> . "
                    "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> . @prefix a: <https://a.org/> . "
                    "<https://a.org/> a owl:Ontology . a:Color a owl:Class . a:red a owl:NamedIndividual, a:Color . "
                    "a:blue a a:Color . a:percent a rdfs:Datatype .")
    with server({"a": onto}) as base:
        _, body = post(base, "/api/imports", tbox_like(["a=https://a.org/"]))
    kinds = {t["id"]: t["kind"] for t in body["imports"][0]["terms"]}
    assert kinds == {"a:Color": "class", "a:red": "individual", "a:blue": "other", "a:percent": "datatype"}
    assert body["imports"][0]["message"] == ""


def test_api_imports_warns_when_the_file_declares_another_ontology(tmp_path):
    other = tmp_path / "other.ttl"
    other.write_text("@prefix owl: <http://www.w3.org/2002/07/owl#> . <https://x.org/o/> a owl:Ontology .")
    with server({"core": other}) as base:
        _, body = post(base, "/api/imports", tbox_like([f"core={CORE}"]))
    entry = body["imports"][0]
    assert entry["status"] == "loaded"
    assert f"declares owl:Ontology https://x.org/o/, not {CORE}" in entry["message"]


def test_catalog_reference_on_another_windows_drive(tmp_path, monkeypatch):
    def other_drive(path, start):
        raise ValueError("path is on mount 'D:', start on mount 'C:'")
    monkeypatch.setattr(gen.os.path, "relpath", other_drive)
    local = tmp_path / "core.ttl"
    assert gen._catalog_reference(local, tmp_path) == local.resolve().as_uri()
