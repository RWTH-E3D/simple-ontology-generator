"""The project templates in data/ (scripts/build-template.py): an empty one and an example, as JSON and workbook."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import pytest
from openpyxl import load_workbook
from rdflib.compare import isomorphic

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"


def _load(name: str, path: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


gen = _load("template_generator", "scripts/simple-ontology-generator.py")
build_template = _load("build_template", "scripts/build-template.py")


def _project(name: str) -> dict:
    return json.loads((DATA / f"{name}.json").read_text(encoding="utf-8"))


def _values(book) -> dict[str, list[tuple]]:
    return {sheet.title: list(sheet.iter_rows(values_only=True)) for sheet in book}


def _columns(project: dict) -> dict[str, list[str]]:
    return {name: list(rows if name == "metadata" else rows[0]) for name, rows in project.items() if name != "format"}


def test_data_holds_only_the_templates():
    assert sorted(p.name for p in DATA.iterdir()) == ["example.json", "example.xlsx", "template.json", "template.xlsx"]


def test_templates_use_every_sheet():
    example, empty = _project("example"), _project("template")
    assert list(example) == list(empty) and set(example) == {"format", *gen.ALL_SHEETS}
    assert list(empty["metadata"]) == list(example["metadata"])
    assert _columns(example)["restrictions"] == list(gen.RESTRICTION_COLUMNS)


def test_empty_template_has_no_values():
    """Blank rows would open in the Canvas as terms without an id."""
    empty = _project("template")
    assert not any(empty["metadata"].values())
    assert all(empty[name] == [] for name in gen.ALL_SHEETS if name != "metadata")


def test_example_builds_without_warnings():
    warnings, notes = [], []
    assert len(gen.build_from_json(DATA / "example.json", warnings, notes)) > 0
    assert warnings == [] and notes == []


@pytest.mark.parametrize("name", ["template", "example"])
def test_workbooks_are_up_to_date(name, tmp_path):
    """Editing data/<name>.json needs `uv run python scripts/build-template.py`."""
    columns_from = _project("example") if name == "template" else None
    build_template.build(_project(name), columns_from).save(tmp_path / "expected.xlsx")
    assert _values(load_workbook(DATA / f"{name}.xlsx")) == _values(load_workbook(tmp_path / "expected.xlsx"))


def test_example_workbook_builds_the_same_ontology():
    warnings, notes = [], []
    assert isomorphic(gen.build_from_excel(DATA / "example.xlsx", warnings, notes),
                      gen.build_from_json(DATA / "example.json"))
    assert warnings == [] and notes == []


def test_empty_workbook_has_the_example_columns_and_no_rows():
    example, empty = load_workbook(DATA / "example.xlsx"), load_workbook(DATA / "template.xlsx")
    for name in gen.ALL_SHEETS:
        assert empty[name].max_row == 1
        assert [cell.value for cell in empty[name][1]] == [cell.value for cell in example[name][1]]
    assert empty["classes"].data_validations.dataValidation


def test_restriction_property_dropdown_offers_both_property_kinds():
    book = load_workbook(DATA / "example.xlsx")
    rule = next(rule for rule in book["restrictions"].data_validations.dataValidation if "B2" in rule)
    assert rule.formula1 == "available_property"
    support = book["_support_table"]
    column = [cell.value for cell in support[1]].index("properties") + 1
    formula = support.cell(2, column).value
    assert "object_properties!" in formula and "data_properties!" in formula
