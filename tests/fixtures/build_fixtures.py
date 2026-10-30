"""Build the test ontologies in tests/fixtures from the rows below.

Two fictional ontologies: `core` and `bldg` (the "tbox"), which imports core and
uses its terms. Each is written as a hand-made style workbook (`<name>.xlsx`),
then converted by the generator to `<name>.ttl` and `<name>.json`. The workbooks
keep the quirks of real ones: core uses the legacy metadata columns (`prefix`,
`externalPrefixes`) and legacy restriction columns on `classes`, both have an
Excel date in `createdOn` and an extra `_support_table` sheet.

    uv run python tests/fixtures/build_fixtures.py
"""

from __future__ import annotations

import datetime
import importlib.util
from pathlib import Path

from openpyxl import Workbook

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
CORE = "https://example.org/onto/core/"
BLDG = "https://example.org/onto/bldg/"


def c(id, en, de, definition, parent="", disjoint="", **extra):
    return {"id": id, "label_en": en, "label_de": de, "definition_en": definition,
            "disjointWith": disjoint, "parent": parent, **extra}


def op(id, en, de, definition, domain, range, inverse="", parent=""):
    return {"id": id, "label_en": en, "label_de": de, "definition_en": definition,
            "domain": domain, "range": range, "inverseOf": inverse, "parent": parent}


def dp(id, en, de, definition, domain, datatype, parent=""):
    return {"id": id, "label_en": en, "label_de": de, "definition_en": definition,
            "domain": domain, "range_datatype": datatype, "parent": parent}


LEGACY = ("OWL_restriction_Property", "OWL_restriction_constraint", "OWL_restriction_Class")

PROJECTS = {
    "core": {
        "metadata": [{
            "title": "Example Core Ontology",
            "description": "A fictional upper ontology for the test suite.",
            "prefix": "core", "ontoIRI": CORE, "versionInfo": "0.4.0", "importsOnto": "",
            "createdBy": "Jane Doe; John Roe", "contributedBy": "Alex Poe",
            "createdOn": datetime.datetime(2024, 8, 27), "license": "", "externalPrefixes": "",
        }],
        "classes": [
            c("core:System", "System", "System", "An identifiable entity with a boundary, made of components."),
            c("core:Component", "Component", "Komponente", "A part of a system."),
            c("core:Space", "Space", "Raum", "A delimited region that systems can occupy."),
            c("core:TemporalReference", "Temporal Reference", "Zeitbezug", "A point or interval in time."),
            c("core:Unit", "Unit", "Einheit", "A unit of measurement."),
            c("core:Process", "Process", "Prozess", "Something that happens over time.", disjoint="core:System"),
            {**c("core:SpatialRepresentation", "Spatial Representation", "Räumliche Darstellung",
                 "A geometric representation of a space."),
             "OWL_restriction_Property": "core:hasRepresentationCharacteristic",
             "OWL_restriction_constraint": "owl:allValuesFrom",
             "OWL_restriction_Class": "core:StaticCharacteristic"},
            c("core:RepresentationCharacteristic", "Representation Characteristic", "Darstellungsmerkmal",
              "A property of a representation."),
            c("core:StaticCharacteristic", "Static Characteristic", "Statisches Merkmal",
              "A characteristic that does not change.", parent="core:RepresentationCharacteristic",
              disjoint="core:DynamicCharacteristic"),
            c("core:DynamicCharacteristic", "Dynamic Characteristic", "Dynamisches Merkmal",
              "A characteristic that changes over time.", parent="core:RepresentationCharacteristic"),
            c("core:Measurement", "Measurement", "Messung", "A measured value with a unit."),
        ],
        "object_properties": [
            op("core:hasComponent", "has component", "hat Komponente", "Relates a system to its parts.",
               "core:System", "core:Component", inverse="core:isComponentOf"),
            op("core:isComponentOf", "is component of", "ist Komponente von", "Relates a part to its system.",
               "core:Component", "core:System"),
            op("core:locatedIn", "located in", "befindet sich in", "Relates a system to the space it occupies.",
               "core:System", "core:Space"),
            op("core:hasSubspace", "has subspace", "hat Teilraum", "Relates a space to a space inside it.",
               "core:Space", "core:Space"),
            op("core:hasUnit", "has unit", "hat Einheit", "Relates a measurement to its unit.",
               "core:Measurement", "core:Unit"),
            op("core:hasTemporalReference", "has temporal reference", "hat Zeitbezug",
               "Relates a measurement to when it was taken.", "core:Measurement", "core:TemporalReference"),
            op("core:hasSpatialRepresentation", "has spatial representation", "hat räumliche Darstellung",
               "Relates a space to its geometry.", "core:Space", "core:SpatialRepresentation"),
            op("core:hasRepresentationCharacteristic", "has representation characteristic", "hat Darstellungsmerkmal",
               "Relates a representation to its characteristics.", "core:SpatialRepresentation",
               "core:RepresentationCharacteristic"),
            op("core:hasMeasurement", "has measurement", "hat Messung", "Relates a system to a measurement of it.",
               "core:System", "core:Measurement"),
        ],
        "data_properties": [
            dp("core:value", "value", "Wert", "The numeric value of a measurement.", "core:Measurement", "xsd:decimal"),
            dp("core:name", "name", "Name", "A human-readable name.", "", "xsd:string"),
            dp("core:timestamp", "timestamp", "Zeitstempel", "When something happened.",
               "core:TemporalReference", "xsd:dateTime"),
        ],
        "_support_table": [{"owlConstraints": value} for value in
                           ("owl:allValuesFrom", "owl:someValuesFrom", "owl:hasValue")],
    },
    "tbox": {
        "metadata": [{
            "title": "Example Building Ontology",
            "description": "A fictional building ontology for the test suite; it imports the example core.",
            "defaultPrefix": "bldg", "ontoIRI": BLDG, "versionInfo": "0.2.0", "importsOnto": CORE,
            "createdBy": "Jane Doe", "contributedBy": "Alex Poe",
            "createdOn": datetime.datetime(2025, 1, 14), "license": "",
            "prefixes": f"bldg={BLDG}; core={CORE}; qudt=http://qudt.org/schema/qudt/",
        }],
        "classes": [
            c("bldg:Building", "Building", "Gebäude", "A structure with a roof and walls.", parent="core:System",
              definition_de="Ein Bauwerk mit Dach und Wänden."),
            c("bldg:Site", "Site", "Grundstück", "The land a building stands on.", parent="core:Space"),
            c("bldg:Storey", "Storey", "Geschoss", "A horizontal level of a building.", parent="core:Space"),
            c("bldg:Room", "Room", "Raum", "A space enclosed by walls.", parent="core:Space",
              disjoint="bldg:Storey"),
            c("bldg:Zone", "Zone", "Zone", "A group of spaces with shared conditions.", parent="core:Space"),
            c("bldg:Element", "Building Element", "Bauteil", "A physical part of a building.",
              parent="core:Component"),
            c("bldg:Wall", "Wall", "Wand", "A vertical element that encloses a space.", parent="bldg:Element",
              disjoint="bldg:Window; bldg:Door"),
            c("bldg:Window", "Window", "Fenster", "An opening that lets in light.", parent="bldg:Element"),
            c("bldg:Door", "Door", "Tür", "An opening for passage.", parent="bldg:Element"),
            c("bldg:Slab", "Slab", "Decke", "A horizontal element between storeys.", parent="bldg:Element"),
            c("bldg:Roof", "Roof", "Dach", "The element that covers a building.", parent="bldg:Element"),
            c("bldg:Device", "Device", "Gerät", "A technical device installed in a building.",
              parent="core:Component"),
            c("bldg:Sensor", "Sensor", "Sensor", "A device that measures a quantity.", parent="bldg:Device"),
            c("bldg:Meter", "Meter", "Zähler", "A sensor that counts consumption.", parent="bldg:Sensor"),
        ],
        "object_properties": [
            op("bldg:hasStorey", "has storey", "hat Geschoss", "Relates a building to its storeys.",
               "bldg:Building", "bldg:Storey", inverse="bldg:isStoreyOf", parent="core:hasComponent"),
            op("bldg:isStoreyOf", "is storey of", "ist Geschoss von", "Relates a storey to its building.",
               "bldg:Storey", "bldg:Building"),
            op("bldg:hasRoom", "has room", "hat Raum", "Relates a storey to a room on it.",
               "bldg:Storey", "bldg:Room", parent="core:hasSubspace"),
            op("bldg:hasElement", "has element", "hat Bauteil", "Relates a space to an element bounding it.",
               "core:Space", "bldg:Element"),
            op("bldg:servesZone", "serves zone", "versorgt Zone", "Relates a device to the zone it serves.",
               "bldg:Device", "bldg:Zone"),
            op("bldg:hasQuantityKind", "has quantity kind", "hat Größenart",
               "Relates a sensor to the kind of quantity it measures.", "bldg:Sensor", "qudt:QuantityKind"),
        ],
        "data_properties": [
            dp("bldg:area", "area", "Fläche", "The floor area in square metres.", "bldg:Room", "xsd:decimal"),
            dp("bldg:height", "height", "Höhe", "The height of a storey in metres.", "bldg:Storey", "xsd:decimal"),
            dp("bldg:serialNumber", "serial number", "Seriennummer", "The serial number of a device.",
               "bldg:Device", "xsd:string", parent="core:name"),
        ],
        "_support_table": [{"datatypes": value} for value in ("xsd:string", "xsd:decimal", "xsd:dateTime")],
    },
}


def write_workbook(sheets: dict[str, list[dict]], path: Path) -> None:
    book = Workbook()
    book.remove(book.active)
    for name, rows in sheets.items():
        columns = list(dict.fromkeys(column for row in rows for column in row))
        if name == "classes":  # legacy columns sit between the others, as in the old template
            columns = [column for column in columns if column not in LEGACY]
            columns[columns.index("disjointWith") + 1:columns.index("disjointWith") + 1] = (
                [column for column in LEGACY if any(column in row for row in rows)])
        sheet = book.create_sheet(name)
        sheet.append(columns)
        for row in rows:
            sheet.append([row.get(column) or None for column in columns])
    book.save(path)


def main() -> int:
    spec = importlib.util.spec_from_file_location("fixture_generator", ROOT / "scripts/simple-ontology-generator.py")
    gen = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(gen)
    for name, sheets in PROJECTS.items():
        workbook = HERE / f"{name}.xlsx"
        write_workbook(sheets, workbook)
        for suffix in (".ttl", ".json"):
            if gen.main([str(workbook), str(HERE / f"{name}{suffix}"), "--force", "--no-catalog"]) != 0:
                return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
