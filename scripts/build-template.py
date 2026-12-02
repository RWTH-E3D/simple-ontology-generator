"""Build the workbook templates in data/ from their JSON versions.

data/example.json (a small example ontology) and data/template.json (the same
sheets with no rows) are written by hand and are the single source. The example's
sheets, column order (the keys of each sheet's first row) and rows become
data/example.xlsx; data/template.xlsx gets the same sheets and columns, without
rows. Header styling and dropdowns are added here.

    uv run python scripts/build-template.py

Then run scripts/build-skill.py to copy all four files into the skill.
"""

from __future__ import annotations

import json
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter, quote_sheetname
from openpyxl.workbook.defined_name import DefinedName
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = Path(__file__).resolve().parent.parent
EXAMPLE = ROOT / "data" / "example.json"
TEMPLATE = ROOT / "data" / "template.json"

SUPPORT = "_support_table"
LAST_ROW = 1048576
# Rows of a sheet that a named list covers, so dropdowns include terms added later.
LIST_ROWS = 1000

CONSTRAINTS = ("owl:someValuesFrom", "owl:allValuesFrom", "owl:hasValue",
               "owl:minCardinality", "owl:maxCardinality", "owl:cardinality")
CHARACTERISTICS = ("owl:FunctionalProperty", "owl:InverseFunctionalProperty", "owl:TransitiveProperty",
                   "owl:SymmetricProperty", "owl:AsymmetricProperty", "owl:ReflexiveProperty",
                   "owl:IrreflexiveProperty")
DATATYPES = ("xsd:string", "xsd:boolean", "xsd:decimal", "xsd:integer", "xsd:double", "xsd:float",
             "xsd:date", "xsd:dateTime", "xsd:dateTimeStamp", "xsd:time", "xsd:duration", "xsd:anyURI",
             "xsd:int", "xsd:long", "xsd:short", "xsd:byte", "xsd:nonNegativeInteger",
             "xsd:positiveInteger", "xsd:nonPositiveInteger", "xsd:negativeInteger",
             "xsd:unsignedInt", "xsd:unsignedLong", "xsd:unsignedShort", "xsd:unsignedByte",
             "xsd:normalizedString", "xsd:token", "xsd:language", "xsd:Name", "xsd:NCName",
             "xsd:NMTOKEN", "xsd:base64Binary", "xsd:hexBinary", "rdf:langString", "rdf:PlainLiteral",
             "rdf:XMLLiteral", "rdfs:Literal", "owl:rational", "owl:real")
SUPPORT_COLUMNS = {"owlConstraints": CONSTRAINTS, "datatypes": DATATYPES, "characteristics": CHARACTERISTICS}

# Named lists: name -> (sheet, column) of the values offered.
LISTS = {
    "available_classes": ("classes", "id"),
    "available_object_property": ("object_properties", "id"),
    "available_property": (SUPPORT, "properties"),
    "available_data_property": ("data_properties", "id"),
    "available_annotation_property": ("annotation_properties", "id"),
    "available_owl_constraints": (SUPPORT, "owlConstraints"),
    "available_datatypes": (SUPPORT, "datatypes"),
    "available_characteristics": (SUPPORT, "characteristics"),
    "available_node_shapes": ("node_shapes", "id"),
    "available_property_shapes": ("property_shapes", "id"),
}
MODES = '"intersection,union"'
BOOLEAN = '"true,false"'
# Dropdowns: sheet -> {column: list}. A strict list rejects other values; the
# others only suggest, because those cells may hold several `;`-separated values
# or terms from other vocabularies.
DROPDOWNS = {
    "classes": {"parent": "available_classes", "equivalentTo": "available_classes",
                "disjointWith": "available_classes"},
    "restrictions": {"class_id": "available_classes", "property": "available_property",
                     "onClass": "available_classes", "onDataRange": "available_datatypes"},
    "object_properties": {"domain": "available_classes", "range": "available_classes",
                          "inverseOf": "available_object_property", "parent": "available_object_property",
                          "characteristics": "available_characteristics",
                          "equivalentTo": "available_object_property",
                          "disjointWith": "available_object_property"},
    "data_properties": {"domain": "available_classes", "range_datatype": "available_datatypes",
                        "parent": "available_data_property", "characteristics": '"owl:FunctionalProperty"',
                        "equivalentTo": "available_data_property", "disjointWith": "available_data_property"},
    "annotation_properties": {"parent": "available_annotation_property"},
    "node_shapes": {"targetClass": "available_classes", "targetSubjectsOf": "available_property",
                    "targetObjectsOf": "available_property", "property": "available_property_shapes"},
    "property_shapes": {"shape": "available_node_shapes", "path": "available_property",
                        "datatype": "available_datatypes", "class": "available_classes",
                        "targetClass": "available_classes"},
}
STRICT = {"constraint": "available_owl_constraints", "domain_mode": MODES, "range_mode": MODES,
          "deprecated": BOOLEAN, "deactivated": BOOLEAN,
          "severity": '"sh:Violation,sh:Warning,sh:Info"',
          "nodeKind": '"sh:IRI,sh:BlankNode,sh:Literal,sh:BlankNodeOrIRI,sh:BlankNodeOrLiteral,sh:IRIOrLiteral"'}

HEADER_FONT = Font(bold=True, color="FFFFFF")
HEADER_FILL = PatternFill("solid", fgColor="305496")


def cell_value(value) -> str:
    """A JSON cell as workbook text: lists become `;`-separated values."""
    return "; ".join(value) if isinstance(value, list) else value


def _header(sheet, columns: list[str]) -> None:
    sheet.append(columns)
    for index, column in enumerate(columns, 1):
        cell = sheet.cell(1, index)
        cell.font, cell.fill = HEADER_FONT, HEADER_FILL
        sheet.column_dimensions[get_column_letter(index)].width = max(14, len(column) + 4)
    sheet.freeze_panes = "A2"


def _dropdown(sheet, column: str, formula: str, strict: bool) -> None:
    letter = get_column_letter([cell.value for cell in sheet[1]].index(column) + 1)
    rule = DataValidation(type="list", formula1=formula, allow_blank=True,
                          showErrorMessage=strict, showInputMessage=False)
    rule.add(f"{letter}2:{letter}{LAST_ROW}")
    sheet.add_data_validation(rule)


def _property_formula(row: int) -> str:
    """The row-th entry of the object property ids followed by the data property ids."""
    objects, data = (f"{sheet}!$A$2:$A${LIST_ROWS}" for sheet in ("object_properties", "data_properties"))
    k = row - 1
    return (f'=IFERROR(T(IF({k}<=COUNTA({objects}),INDEX({objects},{k}),'
            f'INDEX({data},{k}-COUNTA({objects})))),"")')


def _rows(project: dict, name: str) -> list[dict]:
    return [project[name]] if name == "metadata" else project[name]


def build(project: dict, columns_from: dict | None = None) -> Workbook:
    """The template workbook for a JSON project; columns_from supplies the columns of empty sheets."""
    layout = columns_from or project
    book = Workbook()
    book.remove(book.active)
    columns = {}
    for name in layout:
        if name == "format":
            continue
        sheet = book.create_sheet(name)
        columns[name] = list(_rows(layout, name)[0])
        _header(sheet, columns[name])
        for row in _rows(project, name):
            if list(row) != columns[name]:
                raise ValueError(f"{name}: every row needs the columns {columns[name]}, in that order")
            if any(row.values()):
                sheet.append([cell_value(row[column]) for column in columns[name]])
    support = book.create_sheet(SUPPORT)
    columns[SUPPORT] = [*SUPPORT_COLUMNS, "properties"]
    _header(support, columns[SUPPORT])
    for index, values in enumerate(SUPPORT_COLUMNS.values(), 1):
        for row, value in enumerate(values, 2):
            support.cell(row, index, value)
    # Excel lists take one range, so the property dropdown reads a column that
    # stacks both property sheets' ids.
    for row in range(2, 2 * LIST_ROWS):
        support.cell(row, len(columns[SUPPORT]), _property_formula(row))
    for name, (sheet, column) in LISTS.items():
        letter = get_column_letter(columns[sheet].index(column) + 1)
        if sheet != SUPPORT:
            last = LIST_ROWS
        elif column in SUPPORT_COLUMNS:
            last = len(SUPPORT_COLUMNS[column]) + 1
        else:
            last = 2 * LIST_ROWS - 1
        book.defined_names[name] = DefinedName(name, attr_text=f"{quote_sheetname(sheet)}!${letter}$2:${letter}${last}")
    for name, sheet_columns in columns.items():
        for column in sheet_columns:
            if column in STRICT:
                _dropdown(book[name], column, STRICT[column], strict=True)
            elif column in DROPDOWNS.get(name, {}):
                _dropdown(book[name], column, DROPDOWNS[name][column], strict=False)
    return book


def main() -> int:
    example = json.loads(EXAMPLE.read_text(encoding="utf-8"))
    template = json.loads(TEMPLATE.read_text(encoding="utf-8"))
    for project, columns_from, target in ((example, None, EXAMPLE), (template, example, TEMPLATE)):
        build(project, columns_from).save(target.with_suffix(".xlsx"))
        print(f"Wrote {target.with_suffix('.xlsx').relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
