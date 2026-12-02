"""Browser end-to-end test of the editor (tests/e2e/editor.e2e.js).

Runs only when Node and Playwright are installed:

    cd tests/e2e && npm install && npx playwright install chromium

It is skipped when Node, Playwright, Chromium or Chromium's system libraries
are missing, so the Python test suite does not depend on Node. Any other
browser start-up failure fails the test.
"""

from __future__ import annotations

import importlib.util
import os
import shutil
import subprocess
import threading
from pathlib import Path

import pytest
from rdflib import Graph

ROOT = Path(__file__).resolve().parent.parent
E2E = ROOT / "tests" / "e2e"
NODE = shutil.which("node")


def _playwright_installed() -> bool:
    if not NODE:
        return False
    found = subprocess.run([NODE, "-e", "require.resolve('playwright')"], cwd=E2E, capture_output=True)
    return found.returncode == 0


def _browser_check() -> tuple[str, str]:
    """(reason to skip, launch error): why headless Chromium cannot start here.

    Only a missing installation is a reason to skip; any other failure is
    returned as a launch error so the test fails with it.
    """
    if not _playwright_installed():
        return "needs Node and `npm install` in tests/e2e", ""
    probe = subprocess.run(
        [NODE, "-e", "require('playwright').chromium.launch().then((b) => b.close())"],
        cwd=E2E, capture_output=True, text=True, timeout=120)
    if probe.returncode == 0:
        return "", ""
    if "Executable doesn't exist" in probe.stderr:
        return "Chromium is not installed: run `npx playwright install chromium` in tests/e2e", ""
    if "error while loading shared libraries" in probe.stderr:
        return ("Chromium is missing system libraries: run `npx playwright install-deps chromium` "
                "(or put them on LD_LIBRARY_PATH)"), ""
    return "", "headless Chromium does not start:\n" + probe.stderr.strip()[-3000:]


_SKIP, _LAUNCH_ERROR = _browser_check()


@pytest.mark.skipif(not NODE, reason="needs Node")
def test_open_imports_node():
    run = subprocess.run([NODE, "open-imports.test.js"], cwd=E2E, capture_output=True, text=True, timeout=120)
    print(run.stdout)
    assert run.returncode == 0, run.stdout + run.stderr


def _module(name: str, filename: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.mark.skipif(bool(_SKIP), reason=_SKIP)
def test_editor_end_to_end(tmp_path):
    assert not _LAUNCH_ERROR, _LAUNCH_ERROR
    gen = _module("generator_e2e", "simple-ontology-generator.py")
    server_module = _module("gui_server_e2e", "gui-server.py")
    tbox_json = tmp_path / "tbox.json"
    assert gen.main([str(ROOT / "tests/fixtures/tbox.xlsx"), str(tbox_json)]) == 0

    server = server_module.create_server(0, {"core": ROOT / "tests/fixtures/core.ttl"})
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        env = {
            **os.environ,
            "BASE_URL": f"http://127.0.0.1:{server.server_port}/",
            "TBOX_JSON": str(tbox_json),
            "TBOX_TTL": str(ROOT / "tests/fixtures/tbox.ttl"),
            "TBOX_TRIPLES": str(len(Graph().parse(ROOT / "tests/fixtures/tbox.ttl"))),
            "OUT_DIR": str(tmp_path / "artifacts"),
            "IMPORTS": "1",
        }
        run = subprocess.run([NODE, "editor.e2e.js"], cwd=E2E, env=env, capture_output=True, text=True, timeout=900)
    finally:
        server.shutdown()
        server.server_close()
        thread.join()
    failures = [line for line in run.stdout.splitlines() if line.startswith("FAIL")]
    passes = sum(line.startswith("PASS") for line in run.stdout.splitlines())
    print(f"\n{passes} browser checks passed, {len(failures)} failed")
    print("\n".join(line for line in run.stdout.splitlines() if not line.startswith("PASS")))
    assert run.returncode == 0 and not failures and passes > 0, (
        "\n".join(failures) or run.stdout[-3000:]) + "\n" + run.stderr[-3000:]


@pytest.mark.skipif(bool(_SKIP), reason=_SKIP)
def test_data_property_reuse():
    assert not _LAUNCH_ERROR, _LAUNCH_ERROR
    server_module = _module("gui_server_reuse", "gui-server.py")
    server = server_module.create_server(0, {})
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        run = subprocess.run(
            [NODE, "data-property-reuse.test.js"], cwd=E2E,
            env={**os.environ, "BASE_URL": f"http://127.0.0.1:{server.server_port}/"},
            capture_output=True, text=True, timeout=120)
    finally:
        server.shutdown()
        server.server_close()
        thread.join()
    assert run.returncode == 0, run.stdout + run.stderr


@pytest.mark.skipif(bool(_SKIP), reason=_SKIP)
def test_union_fillers():
    assert not _LAUNCH_ERROR, _LAUNCH_ERROR
    server_module = _module("gui_server_union", "gui-server.py")
    server = server_module.create_server(0, {})
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        run = subprocess.run(
            [NODE, "union-fillers.test.js"], cwd=E2E,
            env={**os.environ, "BASE_URL": f"http://127.0.0.1:{server.server_port}/"},
            capture_output=True, text=True, timeout=120)
    finally:
        server.shutdown()
        server.server_close()
        thread.join()
    assert run.returncode == 0, run.stdout + run.stderr


@pytest.mark.skipif(bool(_SKIP), reason=_SKIP)
def test_shacl_shapes_view():
    assert not _LAUNCH_ERROR, _LAUNCH_ERROR
    server_module = _module("gui_server_shacl", "gui-server.py")
    server = server_module.create_server(0, {})
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        run = subprocess.run(
            [NODE, "shacl-shapes.test.js"], cwd=E2E,
            env={**os.environ, "BASE_URL": f"http://127.0.0.1:{server.server_port}/"},
            capture_output=True, text=True, timeout=180)
    finally:
        server.shutdown()
        server.server_close()
        thread.join()
    assert run.returncode == 0, run.stdout + run.stderr
