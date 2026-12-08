from __future__ import annotations
import argparse
import json
import math
import os
import re
import sys
import stat
import tempfile
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone, date
from io import BytesIO
from pathlib import Path
import pandas as pd
from rdflib import BNode, Graph, Namespace, URIRef, Literal
from rdflib.collection import Collection
from rdflib.namespace import RDF, RDFS, OWL, XSD, SKOS, DCTERMS, SH
from rdflib.plugins.serializers.turtle import _GEN_QNAME_FOR_DT, TurtleSerializer
from rdflib.term import _is_valid_uri

# ---- Prefixes ----
BUILTIN_NS = {
    "xsd": XSD,
    "rdf": RDF,
    "rdfs": RDFS,
    "owl": OWL,
    "skos": SKOS,
    "dcterms": DCTERMS,
    "sh": SH,
}
# The standard built-in bindings, in the order an export writes them.
BUILTIN_PREFIX_ORDER = ("rdf", "rdfs", "owl", "xsd", "skos", "dcterms", "sh")
BUILTIN_PREFIXES = {prefix: str(BUILTIN_NS[prefix]) for prefix in BUILTIN_PREFIX_ORDER}

PREFIX_RE = re.compile(r"[A-Za-z_][A-Za-z0-9_.-]*")
SCHEME_RE = re.compile(r"[A-Za-z][A-Za-z0-9+.-]*:")

SHEETS = ("metadata", "classes", "object_properties", "data_properties")
SHAPE_SHEETS = ("node_shapes", "property_shapes")
ALL_SHEETS = (*SHEETS, "restrictions", "annotation_properties", "datatypes", *SHAPE_SHEETS)
LEGACY_COLUMNS = ("OWL_restriction_Property", "OWL_restriction_constraint", "OWL_restriction_Class")
RESTRICTION_COLUMNS = ("class_id", "property", "constraint", "value", "onClass", "onDataRange")
CLASS_EXPRESSION_COLUMN = "equivalentClassExpression"
MULTI_COLUMNS = {
    "metadata": ("prefixes", "externalPrefixes", "importsOnto", "createdBy", "contributedBy", "seeAlso", "annotations"),
    "classes": ("parent", "disjointWith", "equivalentTo", CLASS_EXPRESSION_COLUMN, "OWL_restriction_Property",
                "OWL_restriction_constraint", "OWL_restriction_Class"),
    "object_properties": ("domain", "range", "parent", "characteristics", "equivalentTo", "disjointWith", "chains"),
    "data_properties": ("domain", "parent", "characteristics", "equivalentTo", "disjointWith"),
    "annotation_properties": ("parent",),
    "datatypes": (),
    "node_shapes": ("targetClass", "targetNode", "targetSubjectsOf", "targetObjectsOf", "property"),
    "property_shapes": ("class", "in", "targetClass", "targetNode", "targetSubjectsOf", "targetObjectsOf"),
}
SINGLE_COLUMNS = {
    "metadata": ("title", "titleLang", "description", "descriptionLang", "prefix", "defaultPrefix", "ontoIRI", "versionInfo", "versionIRI", "createdOn", "license"),
    "classes": ("id", "label_en", "label_de", "definition_en", "definition_de"),
    "object_properties": ("id", "label_en", "label_de", "definition_en", "definition_de",
                          "inverseOf", "domain_mode", "range_mode"),
    "data_properties": ("id", "label_en", "label_de", "definition_en", "definition_de",
                        "range_datatype", "domain_mode", "range_mode"),
    "restrictions": RESTRICTION_COLUMNS,
    "annotation_properties": ("id",),
    "datatypes": ("id",),
    "node_shapes": ("id", "severity", "deactivated"),
    "property_shapes": ("id", "shape", "path", "datatype", "nodeKind", "minCount", "maxCount",
                        "minLength", "maxLength", "minInclusive", "maxInclusive", "minExclusive",
                        "maxExclusive", "pattern", "flags", "hasValue", "severity", "deactivated"),
}
# Columns holding one IRI, or several combined with owl:unionOf: a string in
# JSON when there is one value, a list when there are several.
UNION_COLUMNS = {
    "data_properties": ("range_datatype",),
    "restrictions": ("value", "onClass", "onDataRange"),
}
ANNOTATION_COLUMNS = {"label": RDFS.label, "definition": SKOS.definition,
                      "comment": RDFS.comment, "altLabel": SKOS.altLabel,
                      "example": SKOS.example, "editorialNote": SKOS.editorialNote}
ANNOTATION_MULTI = {"altLabel", "example", "editorialNote"}
TERM_SHEETS = ("classes", "object_properties", "data_properties", "annotation_properties", "datatypes")
LANG_RE = re.compile(r"[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8})*")
OBJECT_CHARACTERISTICS = (
    "owl:FunctionalProperty", "owl:InverseFunctionalProperty", "owl:TransitiveProperty",
    "owl:SymmetricProperty", "owl:AsymmetricProperty", "owl:ReflexiveProperty",
    "owl:IrreflexiveProperty",
)
DATA_CHARACTERISTICS = ("owl:FunctionalProperty",)

# ---- SHACL shapes (docs/json-format.md, "SHACL shapes") ----
# Language-tagged text columns of both shape sheets: <name> or <name>_<lang>.
SHAPE_TEXT = {"name": SH.name, "description": SH.description, "message": SH.message}
SHAPE_TARGETS = {"targetClass": SH.targetClass, "targetNode": SH.targetNode,
                 "targetSubjectsOf": SH.targetSubjectsOf, "targetObjectsOf": SH.targetObjectsOf}
# Non-negative integers, written as xsd:integer literals.
SHAPE_COUNTS = {"minCount": SH.minCount, "maxCount": SH.maxCount,
                "minLength": SH.minLength, "maxLength": SH.maxLength}
# Literals compared with the value nodes.
SHAPE_RANGES = {"minInclusive": SH.minInclusive, "maxInclusive": SH.maxInclusive,
                "minExclusive": SH.minExclusive, "maxExclusive": SH.maxExclusive}
SHAPE_NODE_KINDS = ("sh:IRI", "sh:BlankNode", "sh:Literal", "sh:BlankNodeOrIRI",
                    "sh:BlankNodeOrLiteral", "sh:IRIOrLiteral")
SHAPE_SEVERITIES = ("sh:Violation", "sh:Warning", "sh:Info")
# Multi-valued shape columns whose values may be quoted literals: ';' inside quotes stays.
SHAPE_VALUE_LISTS = ("in", "targetNode")
SHACL_FLAGS = set("smixq")

VALUE_RESTRICTIONS = {
    "owl:someValuesFrom": OWL.someValuesFrom,
    "owl:allValuesFrom": OWL.allValuesFrom,
    "owl:hasValue": OWL.hasValue,
}
CARDINALITY_RESTRICTIONS = {
    "owl:cardinality": OWL.cardinality,
    "owl:minCardinality": OWL.minCardinality,
    "owl:maxCardinality": OWL.maxCardinality,
}

# Excel stores dates as days since 1899-12-30 (1900 date system).
EXCEL_EPOCH = date(1899, 12, 30)


def text(value, column: str = "value") -> str:
    """Convert a cell value to a trimmed string; empty cells become "".

    Args:
        value: The raw cell value (str, number, date, None or NaN).

    Returns:
        str: The trimmed string representation of the value.
    """
    if isinstance(value, list):
        if len(value) > 1:
            raise ValueError(f"single-valued column {column!r} must have at most one value")
        value = value[0] if value else None
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return ""
    return str(value).strip()


def is_absolute_iri(value: str) -> bool:
    """Return True if value looks like an absolute IRI (e.g. https://..., urn:...)."""
    return bool(SCHEME_RE.match(value)) and ("://" in value or value.lower().startswith("urn:"))


def checked_iri(value: str) -> URIRef:
    """Create a URIRef, rejecting IRIs that cannot be serialized (e.g. containing spaces)."""
    if not _is_valid_uri(value) or any(c.isspace() for c in value):
        raise ValueError(f"Invalid IRI (contains spaces or illegal characters): {value!r}")
    return URIRef(value)


def derived_version_iri(ontology: URIRef, version: str) -> URIRef | None:
    """Derive a version IRI only when the version label is a valid IRI suffix."""
    candidate = f"{str(ontology).rstrip('/#')}/{version}"
    try:
        return checked_iri(candidate)
    except ValueError:
        return None


def curie_to_iri(value: str, ns: dict[str, Namespace]) -> URIRef:
    """Convert a CURIE or IRI string to an rdflib.URIRef.

    Declared prefixes take precedence. Absolute IRIs (http(s)://..., urn:...) are
    accepted as-is, and any IRI may be written explicitly as <...>.

    Args:
        value (str): The CURIE or IRI string to convert.
        ns (dict[str, Namespace]): The declared prefixes.

    Returns:
        rdflib.URIRef: The corresponding URIRef.

    Raises:
        ValueError: If the input is not a valid CURIE or IRI.
    """
    value = text(value)
    if not value:
        raise ValueError("Empty CURIE/IRI")
    if value.startswith("<") and value.endswith(">"):
        return checked_iri(value[1:-1].strip())
    if ":" in value:
        prefix, local = value.split(":", 1)
        if prefix in ns:
            return checked_iri(str(ns[prefix]) + local)
    if is_absolute_iri(value):
        return checked_iri(value)
    if ":" not in value:
        raise ValueError(f"Not a CURIE/IRI: {value!r}")
    raise ValueError(f"Unknown prefix '{value.split(':', 1)[0]}' in {value!r}")


def split_multi(v) -> list[str]:
    """Split a semicolon-separated string into a list of trimmed strings.

    Args:
        v: The input cell value containing semicolon-separated values.

    Returns:
        list[str]: A list of trimmed strings obtained by splitting the input string on semicolons.
    """
    if isinstance(v, list):
        if not all(isinstance(item, str) for item in v):
            raise ValueError("multi-valued column must be a list of strings")
        return [item.strip() for item in v if item.strip()]
    v = text(v)
    if not v:
        return []
    return [x.strip() for x in v.split(";") if x.strip()]


def union_values(row: dict, column: str) -> list[str]:
    """The values of a UNION_COLUMNS cell; a literal hasValue is never split at ';'."""
    value = row.get(column)
    if column == "value" and text(row.get("constraint")) not in ("owl:someValuesFrom", "owl:allValuesFrom"):
        return [text(value, column)] if not isinstance(value, list) or len(value) <= 1 else split_multi(value)
    return split_multi(value)


def union_cell(values: list[str]):
    """The JSON spelling of a UNION_COLUMNS cell: a string, or a list for a union."""
    return values if len(values) > 1 else (values[0] if values else "")


def split_annotations(value) -> list[str]:
    """Split annotation entries at semicolons outside quoted literals."""
    return split_quoted(value, "annotations")


def split_quoted(value, column: str) -> list[str]:
    """Split a multi-valued cell at semicolons outside quoted literals."""
    if isinstance(value, list):
        if not all(isinstance(item, str) for item in value):
            raise ValueError(f"{column}: multi-valued column must be a list of strings")
        return [item.strip() for item in value if item.strip()]
    value = text(value)
    parts, start, quoted, escaped = [], 0, False, False
    for index, char in enumerate(value):
        if escaped:
            escaped = False
        elif char == "\\" and quoted:
            escaped = True
        elif char == '"':
            quoted = not quoted
        elif char == ";" and not quoted:
            parts.append(value[start:index].strip())
            start = index + 1
    if quoted:
        raise ValueError(f"{column}: unterminated quoted value")
    parts.append(value[start:].strip())
    return [part for part in parts if part]


def shape_text_column(column: str) -> tuple[str, str | None] | None:
    """Return the SHACL text name and language of a shape column such as message_en."""
    if column in SHAPE_TEXT:
        return column, None
    for name in SHAPE_TEXT:
        if column.startswith(name + "_"):
            lang = column[len(name) + 1:]
            if not LANG_RE.fullmatch(lang):
                raise ValueError(f"invalid language tag in column {column!r}")
            return name, lang
    return None


def annotation_column(column: str) -> tuple[str, str | None] | None:
    """Return annotation name and language, validating likely annotation columns."""
    if column in ANNOTATION_COLUMNS:
        return column, None
    for name in ANNOTATION_COLUMNS:
        if column.startswith(name + "_"):
            lang = column[len(name) + 1:]
            if not LANG_RE.fullmatch(lang):
                raise ValueError(f"invalid language tag in column {column!r}")
            return name, lang
    return None


def _annotation_value(value: str, ns: dict[str, Namespace]):
    """Parse a custom annotation value with explicit literal or IRI syntax."""
    match = re.fullmatch(r'("(?:[^"\\]|\\.)*")(?:@([A-Za-z0-9-]+)|\^\^(.+))?', value)
    if match:
        try:
            content = json.loads(match[1])
        except json.JSONDecodeError as exc:
            raise ValueError(f"invalid annotation literal {value!r}") from exc
        if match[2]:
            if not LANG_RE.fullmatch(match[2]):
                raise ValueError(f"invalid language tag {match[2]!r}")
            return Literal(content, lang=match[2])
        return Literal(content, datatype=curie_to_iri(match[3], ns) if match[3] else None)
    if value.lower() in ("true", "false"):
        return Literal(value.lower() == "true")
    if re.fullmatch(r"[+-]?\d+", value):
        return Literal(int(value))
    if re.fullmatch(r"[+-]?(?:\d+\.\d*|\.\d+)", value):
        return Literal(value, datatype=XSD.decimal)
    return curie_to_iri(value, ns)


def _annotation_entry(entry: str, ns: dict[str, Namespace], kinds: dict[URIRef, str]):
    quoted, escaped = False, False
    for index, char in enumerate(entry):
        if escaped:
            escaped = False
        elif char == "\\" and quoted:
            escaped = True
        elif char == '"':
            quoted = not quoted
        elif char == "=" and not quoted:
            property_name, value = entry[:index].strip(), entry[index + 1:].strip()
            prop = curie_to_iri(property_name, ns)
            if kinds.get(prop) in ("classes", "object_properties", "data_properties", "datatypes"):
                raise ValueError(f"annotations: {property_name!r} is not an annotation property")
            builtin = ((str(prop).startswith(str(RDFS)) and prop in
                        (RDFS.label, RDFS.comment, RDFS.seeAlso, RDFS.isDefinedBy)) or
                       str(prop).startswith(str(SKOS)) or str(prop).startswith(str(DCTERMS)) or
                       (str(prop).startswith(str(OWL)) and prop in
                        (OWL.deprecated, OWL.versionInfo, OWL.priorVersion,
                         OWL.backwardCompatibleWith, OWL.incompatibleWith)))
            if any(str(prop).startswith(str(namespace)) for namespace in (RDF, RDFS, OWL, XSD)) and not builtin:
                raise ValueError(f"annotations: {property_name!r} is not an annotation property")
            if not value:
                raise ValueError("annotations: empty value")
            return prop, _annotation_value(value, ns)
    raise ValueError(f"annotations: expected PROPERTY=VALUE, got {entry!r}")


def derived_namespace(ontology_iri: str) -> str:
    """Separate names only when deriving a namespace, never rewrite explicit bindings."""
    return ontology_iri if ontology_iri.endswith(("#", "/", ":")) else ontology_iri + "#"


def declare_prefix(ns: dict[str, Namespace], prefix: str, iri: str, source: str) -> None:
    """Register a prefix, rejecting invalid names and conflicting redefinitions.

    Args:
        ns (dict[str, Namespace]): The declared prefixes, updated in place.
        prefix (str): The prefix name.
        iri (str): The namespace IRI.
        source (str): Where the declaration came from, for error messages.
    """
    prefix, iri = prefix.strip(), iri.strip()
    if not PREFIX_RE.fullmatch(prefix):
        raise ValueError(f"{source}: invalid prefix name {prefix!r}")
    if not is_absolute_iri(iri):
        raise ValueError(f"{source}: prefix {prefix!r} needs an absolute IRI, got {iri!r}")
    checked_iri(iri)
    if prefix in ns and str(ns[prefix]) != iri:
        raise ValueError(f"{source}: prefix {prefix!r} is already bound to {ns[prefix]}, cannot rebind to {iri}")
    ns[prefix] = Namespace(iri)


def parse_prefix_entry(entry: str, source: str) -> tuple[str, str]:
    """Split a 'prefix=IRI' entry into its parts."""
    if "=" not in entry:
        raise ValueError(f"{source}: expected 'prefix=IRI', got {entry!r}")
    prefix, iri = entry.split("=", 1)
    return prefix.strip(), iri.strip()


def builtin_prefix_entries() -> list[str]:
    """The standard built-in prefix bindings as 'prefix=namespaceIRI' entries."""
    return [f"{prefix}={BUILTIN_PREFIXES[prefix]}" for prefix in BUILTIN_PREFIX_ORDER]


def exported_prefixes(declared: list[str] | None = None) -> list[str]:
    """The prefix entries a JSON export carries: declared bindings plus the built-ins.

    Bindings the project declares itself are kept as written, so an explicit term
    namespace survives the export untouched; a built-in the project re-declared keeps
    that binding. Built-ins that are not declared are added once each, so exports
    name rdf, rdfs, owl, xsd, skos and dcterms explicitly. Conflicting declarations are
    not rewritten here (the builder rejects them while building).
    """
    entries: list[str] = []
    bound: dict[str, str] = {}
    for entry in declared or []:
        prefix, sep, iri = str(entry).partition("=")
        prefix, iri = prefix.strip(), iri.strip()
        if not sep or not prefix:
            continue
        if prefix in bound and bound[prefix] != iri:
            continue  # conflicting declarations are rejected while building
        if prefix not in bound:
            bound[prefix] = iri
            entries.append(f"{prefix}={iri}")
    for entry in builtin_prefix_entries():
        prefix, iri = entry.split("=", 1)
        if prefix not in bound:
            bound[prefix] = iri
            entries.append(entry)
    return entries


def add_annotation(g: Graph, s: URIRef, row: dict, ns: dict[str, Namespace],
                   kinds: dict[URIRef, str]):
    """Add annotations to a graph node from a dictionary of values.

    Args:
        g (Graph): The RDF graph to which annotations will be added.
        s (URIRef): The subject node to annotate.
        row (dict): A dictionary containing annotation values.
        ns (dict): Prefixes available to annotation IRIs and datatypes.
        kinds (dict): Types of locally declared terms.
    """
    for column, raw in row.items():
        if column in (*SINGLE_COLUMNS.get(kinds[s], ()), *MULTI_COLUMNS.get(kinds[s], ()),
                      "seeAlso", "deprecated", "annotations"):
            # The annotation columns in SINGLE_COLUMNS are still processed below.
            if column not in ("label_en", "label_de", "definition_en", "definition_de"):
                continue
        parsed = annotation_column(column)
        if parsed is None:
            continue
        name, lang = parsed
        values = split_multi(raw) if name in ANNOTATION_MULTI else [text(raw, column)]
        for value in values:
            if value:
                g.add((s, ANNOTATION_COLUMNS[name], Literal(value, lang=lang)))
    for value in split_multi(row.get("seeAlso")):
        g.add((s, RDFS.seeAlso, curie_to_iri(value, ns)))
    deprecated = text(row.get("deprecated"), "deprecated").lower()
    if deprecated not in ("", "true", "false"):
        raise ValueError(f"deprecated: expected true or false, got {deprecated!r}")
    if deprecated == "true":
        g.add((s, OWL.deprecated, Literal(True)))
    for entry in split_annotations(row.get("annotations")):
        prop, value = _annotation_entry(entry, ns, kinds)
        g.add((s, prop, value))


def add_metadata(g: Graph, ontoiri: URIRef, row: dict, ns: dict[str, Namespace]):
    """Add metadata annotations to a graph node from a dictionary of values.

    Args:
        g (Graph): The RDF graph to which metadata will be added.
        ontoiri (URIRef): The subject node to annotate.
        row (dict): A dictionary containing metadata values.
        ns (dict[str, Namespace]): The declared prefixes, updated in place.
    """
    g.add((ontoiri, RDF.type, OWL.Ontology))
    for field, predicate in (("title", DCTERMS.title), ("description", DCTERMS.description)):
        value = text(row.get(field))
        language = text(row.get(field + "Lang"))
        if language and not LANG_RE.fullmatch(language):
            raise ValueError(f"{field}Lang: invalid language tag {language!r}")
        if language and not value:
            raise ValueError(f"{field}Lang: {field} is empty")
        if value:
            g.add((ontoiri, predicate, Literal(value, lang=language or None)))
    version = row.get("versionInfo")
    if isinstance(version, float):
        print(
            f"warning: versionInfo {version!r} is a number in Excel; format the cell as Text "
            "to keep versions such as 0.10 intact",
            file=sys.stderr,
        )
    version = text(version)
    version_iri = text(row.get("versionIRI"), "versionIRI")
    if version_iri:
        if not is_absolute_iri(version_iri):
            raise ValueError(f"versionIRI must be an absolute IRI, got {version_iri!r}")
        g.add((ontoiri, OWL.versionIRI, checked_iri(version_iri)))
    elif version:
        derived = derived_version_iri(ontoiri, version)
        if derived is not None:
            g.add((ontoiri, OWL.versionIRI, derived))
    if version:
        g.add((ontoiri, OWL.versionInfo, Literal(version)))
    # Imports add ontology dependencies. Legacy prefix=IRI entries still declare a prefix.
    for entry in split_multi(row.get("importsOnto")):
        if "=" in entry and not is_absolute_iri(entry):
            _, iri = parse_prefix_entry(entry, "metadata.importsOnto")
        else:
            iri = entry
            if not is_absolute_iri(iri):
                raise ValueError(f"metadata.importsOnto: expected 'prefix=IRI' or an absolute IRI, got {entry!r}")
        g.add((ontoiri, OWL.imports, checked_iri(iri)))
    for creator in split_multi(row.get("createdBy")):
        iri = creator[1:-1] if creator.startswith("<") and creator.endswith(">") else creator
        g.add((ontoiri, DCTERMS.creator,
               checked_iri(iri) if is_absolute_iri(iri) else Literal(creator)))
    for contributor in split_multi(row.get("contributedBy")):
        iri = contributor[1:-1] if contributor.startswith("<") and contributor.endswith(">") else contributor
        g.add((ontoiri, DCTERMS.contributor,
               checked_iri(iri) if is_absolute_iri(iri) else Literal(contributor)))
    if text(row.get("createdOn")):
        created_on = _parse_date_value(row.get("createdOn"))
        g.add((ontoiri, DCTERMS.created, Literal(created_on.isoformat(), datatype=XSD.date)))
    license_value = text(row.get("license"))
    if license_value:
        g.add((ontoiri, DCTERMS.license,
               checked_iri(license_value) if is_absolute_iri(license_value) else Literal(license_value)))
    for value in split_multi(row.get("seeAlso")):
        g.add((ontoiri, RDFS.seeAlso, curie_to_iri(value, ns)))


def add_restriction(g: Graph, cls: URIRef, prop: URIRef, restr: URIRef, filler) -> BNode:
    """Add an OWL restriction to a class in the graph.

    Args:
        g (Graph): The RDF graph.
        cls (URIRef): The class to which the restriction is added.
        prop (URIRef): The property of the restriction.
        restr (URIRef): The type of restriction (e.g., someValuesFrom).
        filler (URIRef | Literal): The filler class, value or cardinality of the restriction.

    Returns:
        BNode: The blank node representing the restriction.
    """
    # OWL restrictions are typically represented as blank nodes in RDF/Turtle:
    #   :MyClass rdfs:subClassOf [ a owl:Restriction ; owl:onProperty :p ; owl:someValuesFrom :C ] .
    restriction = BNode()
    g.add((restriction, RDF.type, OWL.Restriction))
    g.add((restriction, OWL.onProperty, prop))
    g.add((restriction, restr, filler))
    g.add((cls, RDFS.subClassOf, restriction))
    return restriction


def _parse_cardinality(value: str) -> Literal:
    """Parse a cardinality restriction value into an xsd:nonNegativeInteger literal."""
    try:
        number = float(value)
    except ValueError:
        number = -1.0
    if number < 0 or not number.is_integer():
        raise ValueError(f"Cardinality must be a non-negative integer, got {value!r}")
    return Literal(int(number), datatype=XSD.nonNegativeInteger)


def _parse_has_value(value: str, ns: dict[str, Namespace]):
    """Parse an owl:hasValue filler: an individual (CURIE/IRI) or a literal.

    "quoted text" is a string literal; integers, decimals and true/false become
    typed literals; other values without a colon become plain string literals.
    """
    if len(value) >= 2 and value.startswith('"') and value.endswith('"'):
        return Literal(value[1:-1])
    if value.lower() in ("true", "false"):
        return Literal(value.lower() == "true")
    if re.fullmatch(r"[+-]?\d+", value):
        return Literal(int(value))
    if re.fullmatch(r"[+-]?(\d+\.\d*|\.\d+)", value):
        return Literal(value, datatype=XSD.decimal)
    if ":" in value or value.startswith("<"):
        return curie_to_iri(value, ns)
    return Literal(value)


def _parse_date_value(value) -> date:
    """Parse various date/time representations into a date object (UTC).

    Args:
        value: The input value representing a date/time,
        which can be a string, datetime, date, timestamp, or numeric value.
        Numbers are read as Excel serial dates, or as Unix timestamps when very large.

    Returns:
        date: The parsed date in UTC.
    """
    if isinstance(value, list):
        value = text(value, "createdOn")
    if value in ("", None):
        raise ValueError("createdOn is empty")

    if isinstance(value, pd.Timestamp):
        value = value.to_pydatetime()

    if isinstance(value, datetime):
        dt = value
    elif isinstance(value, date):
        return value
    elif isinstance(value, (int, float)) and not isinstance(value, bool):
        number = float(value)
        if number > 1e9:
            # Unix timestamp in seconds (or milliseconds).
            seconds = number / 1000.0 if number > 1e12 else number
            dt = datetime.fromtimestamp(seconds, tz=timezone.utc)
        else:
            return EXCEL_EPOCH + timedelta(days=int(number))
    else:
        dt = pd.to_datetime(value, utc=True, errors="coerce")
        if pd.isna(dt):
            raise ValueError(f"Unrecognized createdOn value: {value!r}")
        if isinstance(dt, pd.Timestamp):
            dt = dt.to_pydatetime()

    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).date()


def _broadcast(values: list[str], n: int) -> list[str]:
    """Broadcast a list of values to length n if it has length 0 or 1.
    If values is empty, return a list of n empty strings.
    If values has one element and n > 1, return a list of n copies of that element.
    Otherwise, return values unchanged.

    Args:
        values (list[str]): The list of values to broadcast.
        n (int): The target length for broadcasting.

    Returns:
        list[str]: The broadcasted list of values.
    """
    if not values:
        return [""] * n
    if len(values) == 1 and n > 1:
        return values * n
    return values


def _rows(df: pd.DataFrame):
    """Yield (excel_row_number, row_dict) for every non-empty row of a sheet."""
    for index, r in df.iterrows():
        row = r.to_dict()
        if any(text(v) for v in row.values()):
            # +2: one header row, and Excel rows are 1-based.
            yield index + 2, row


def _has_value(value) -> bool:
    """Return whether a JSON row value is populated."""
    if value is None or value == "":
        return False
    if isinstance(value, list):
        return bool(value)
    return True


def _project_rows(project: dict) -> dict[str, list[tuple[int, dict]]]:
    """Validate a JSON project and attach 1-based list positions to its rows."""
    if not isinstance(project, dict):
        raise ValueError("JSON project must be an object")
    if "format" in project and project["format"] != "simple-ontology/1":
        raise ValueError(f"Unsupported format {project['format']!r}; expected 'simple-ontology/1'")
    metadata = project.get("metadata")
    if metadata is not None and not isinstance(metadata, dict):
        raise ValueError("metadata must be an object")
    sheets = {"metadata": [(1, metadata)] if metadata and any(map(_has_value, metadata.values())) else []}
    for name in ALL_SHEETS[1:]:
        rows = project.get(name, [])
        if not isinstance(rows, list):
            raise ValueError(f"{name} must be a list of objects")
        for index, row in enumerate(rows, 1):
            if not isinstance(row, dict):
                raise ValueError(f"{name} row {index}: expected an object")
        sheets[name] = [(index, row) for index, row in enumerate(rows, 1)
                        if any(map(_has_value, row.values()))]
    return sheets


def load_excel(path: Path) -> dict[str, list[tuple[int, dict]]]:
    """Load workbook sheets as rows with their original Excel row numbers."""
    frames = pd.read_excel(path, sheet_name=None, dtype=object)
    missing = [name for name in SHEETS if name not in frames]
    if missing:
        raise ValueError(f"Missing sheet(s): {', '.join(missing)}")
    for name in SHEETS[1:]:
        if "id" not in frames[name].columns:
            raise ValueError(f"{name}: missing required column 'id'")
    if "restrictions" in frames and "class_id" not in frames["restrictions"].columns:
        raise ValueError("restrictions: missing required column 'class_id'")
    for name in ("annotation_properties", "datatypes", "node_shapes"):
        if name in frames and "id" not in frames[name].columns and not frames[name].empty:
            raise ValueError(f"{name}: missing required column 'id'")
    if "property_shapes" in frames and "path" not in frames["property_shapes"].columns \
            and not frames["property_shapes"].empty:
        raise ValueError("property_shapes: missing required column 'path'")
    return {name: list(_rows(frames[name])) if name in frames else [] for name in ALL_SHEETS}


def load_json(path: Path) -> dict[str, list[tuple[int, dict]]]:
    """Load a JSON project as rows with 1-based list positions."""
    with Path(path).open(encoding="utf-8") as stream:
        return _project_rows(json.load(stream))


def _check_single_columns(row: dict, sheet: str) -> None:
    """Reject multiple values in a column that accepts one value."""
    for column in SINGLE_COLUMNS[sheet]:
        if column not in UNION_COLUMNS.get(sheet, ()):
            text(row.get(column), column)
    if sheet in TERM_SHEETS:
        known = set(SINGLE_COLUMNS[sheet]) | set(MULTI_COLUMNS[sheet]) | {
            "seeAlso", "deprecated", "annotations"}
        for column, value in row.items():
            if column not in known:
                parsed = annotation_column(column)
                if parsed and parsed[0] not in ANNOTATION_MULTI:
                    text(value, column)
    elif sheet in SHAPE_SHEETS:
        for column, value in row.items():
            if column not in SINGLE_COLUMNS[sheet] and column not in MULTI_COLUMNS[sheet] \
                    and shape_text_column(column):
                text(value, column)


def _add_characteristics(g: Graph, prop: URIRef, row: dict, allowed: tuple[str, ...]) -> None:
    """Type a property with its permitted OWL characteristics."""
    for characteristic in split_multi(row.get("characteristics")):
        if characteristic not in allowed:
            raise ValueError(
                f"Unsupported characteristics value {characteristic!r} "
                f"(allowed: {', '.join(allowed)})"
            )
        g.add((prop, RDF.type, getattr(OWL, characteristic.removeprefix("owl:"))))


def _add_class(g: Graph, s: URIRef, row: dict, ns: dict[str, Namespace], kinds: dict):
    """Add one row of the classes sheet to the graph."""
    g.add((s, RDF.type, OWL.Class))
    add_annotation(g, s, row, ns, kinds)
    for parent in split_multi(row.get("parent")):
        g.add((s, RDFS.subClassOf, curie_to_iri(parent, ns)))
    for dj in split_multi(row.get("disjointWith")):
        g.add((s, OWL.disjointWith, curie_to_iri(dj, ns)))
    for equivalent in split_multi(row.get("equivalentTo")):
        g.add((s, OWL.equivalentClass, curie_to_iri(equivalent, ns)))
    expressions = _expression_values(row.get(CLASS_EXPRESSION_COLUMN))
    cardinalities = set()
    for index, expression in enumerate(expressions, 1):
        column = CLASS_EXPRESSION_COLUMN if len(expressions) == 1 else f"{CLASS_EXPRESSION_COLUMN} definition {index}"
        try:
            target = _class_expression(g, expression, ns, kinds, cardinalities)
        except ValueError as e:
            raise ValueError(f"{column}: {e}") from e
        if target == s:
            raise ValueError(f"{column}: a class cannot be equivalent to itself")
        g.add((s, OWL.equivalentClass, target))
    return cardinalities

def _legacy_restrictions(row: dict) -> list[dict]:
    """Expand legacy parallel fields, rejecting empty segments before broadcasting."""
    columns = []
    for column in LEGACY_COLUMNS:
        raw = row.get(column)
        if isinstance(raw, list):
            if not all(isinstance(item, str) for item in raw):
                raise ValueError(f"{column}: multi-valued column must be a list of strings")
            values = [text(item) for item in raw]
        else:
            value = text(raw)
            values = [item.strip() for item in value.split(";")] if value else []
        if any(not item for item in values):
            raise ValueError(f"{column} has an empty segment")
        columns.append(values)
    props, constraints, fillers = columns
    n = max(len(props), len(constraints), len(fillers))
    if not n:
        return []
    props = _broadcast(props, n)
    constraints = _broadcast(constraints, n)
    fillers = _broadcast(fillers, n)

    if not (len(props) == len(constraints) == len(fillers) == n):
        raise ValueError(
            "Restriction fields length mismatch: "
            f"props={len(props)}, constraints={len(constraints)}, fillers={len(fillers)}"
        )

    result = []
    for prop_s, constr_s, filler_s in zip(props, constraints, fillers, strict=True):
        if not (prop_s and constr_s and filler_s):
            raise ValueError(
                "Incomplete restriction: OWL_restriction_Property, OWL_restriction_constraint "
                f"and OWL_restriction_Class are all required (got {prop_s!r}, {constr_s!r}, {filler_s!r})"
            )
        result.append(dict(class_id=text(row.get("id")), property=prop_s,
                           constraint=constr_s, value=filler_s, onClass="", onDataRange=""))
    return result


def _union(g: Graph, values: list[URIRef], kind: URIRef = OWL.Class) -> URIRef | BNode:
    """One value as itself; several as an anonymous owl:Class or rdfs:Datatype union."""
    if len(values) == 1:
        return values[0]
    node = BNode()
    g.add((node, RDF.type, kind))
    head = BNode()
    Collection(g, head, values)
    g.add((node, OWL.unionOf, head))
    return node


def _add_domain_or_range(g: Graph, prop: URIRef, predicate: URIRef, row: dict,
                         column: str, ns: dict[str, Namespace], kind: URIRef = OWL.Class) -> None:
    mode_column = f"{column.removesuffix('_datatype')}_mode"
    mode = text(row.get(mode_column), mode_column)
    if mode not in ("", "intersection", "union"):
        raise ValueError(f"invalid {mode_column} {mode!r}; expected '', 'intersection' or 'union'")
    values = [curie_to_iri(item, ns) for item in split_multi(row.get(column))]
    if mode == "union" and len(values) >= 2:
        g.add((prop, predicate, _union(g, values, kind)))
    else:
        for value in values:
            g.add((prop, predicate, value))


def _add_object_property(g: Graph, p: URIRef, row: dict, ns: dict[str, Namespace], kinds: dict):
    """Add one row of the object_properties sheet to the graph."""
    g.add((p, RDF.type, OWL.ObjectProperty))
    _add_characteristics(g, p, row, OBJECT_CHARACTERISTICS)
    add_annotation(g, p, row, ns, kinds)
    _add_domain_or_range(g, p, RDFS.domain, row, "domain", ns)
    _add_domain_or_range(g, p, RDFS.range, row, "range", ns)
    for parent in split_multi(row.get("parent")):
        g.add((p, RDFS.subPropertyOf, curie_to_iri(parent, ns)))
    inv = text(row.get("inverseOf"))
    if inv:
        g.add((p, OWL.inverseOf, curie_to_iri(inv, ns)))
    for chain in split_multi(row.get("chains")):
        links = [item.strip() for item in re.split(r"\s+o\s+", chain)]
        if len(links) < 2 or any(not link for link in links):
            raise ValueError(f"chains: expected at least two links in {chain!r}")
        try:
            nodes = [_check_ref(link, "object property", ns, kinds) for link in links]
        except ValueError as exc:
            raise ValueError(f"chains: {exc}") from exc
        head = BNode()
        Collection(g, head, nodes)
        g.add((p, OWL.propertyChainAxiom, head))
    for column, predicate in (("equivalentTo", OWL.equivalentProperty),
                              ("disjointWith", OWL.propertyDisjointWith)):
        for value in split_multi(row.get(column)):
            g.add((p, predicate, curie_to_iri(value, ns)))


def _add_data_property(g: Graph, p: URIRef, row: dict, ns: dict[str, Namespace], kinds: dict):
    """Add one row of the data_properties sheet to the graph."""
    g.add((p, RDF.type, OWL.DatatypeProperty))
    _add_characteristics(g, p, row, DATA_CHARACTERISTICS)
    add_annotation(g, p, row, ns, kinds)
    _add_domain_or_range(g, p, RDFS.domain, row, "domain", ns)
    # range_datatype e.g., xsd:string, or several combined by range_mode
    _add_domain_or_range(g, p, RDFS.range, row, "range_datatype", ns, RDFS.Datatype)
    for parent in split_multi(row.get("parent")):
        g.add((p, RDFS.subPropertyOf, curie_to_iri(parent, ns)))
    for column, predicate in (("equivalentTo", OWL.equivalentProperty),
                              ("disjointWith", OWL.propertyDisjointWith)):
        for value in split_multi(row.get(column)):
            g.add((p, predicate, curie_to_iri(value, ns)))


def _add_annotation_property(g: Graph, p: URIRef, row: dict,
                             ns: dict[str, Namespace], kinds: dict):
    g.add((p, RDF.type, OWL.AnnotationProperty))
    add_annotation(g, p, row, ns, kinds)
    for value in split_multi(row.get("parent")):
        g.add((p, RDFS.subPropertyOf, curie_to_iri(value, ns)))


def _add_datatype(g: Graph, s: URIRef, row: dict, ns: dict[str, Namespace], kinds: dict):
    g.add((s, RDF.type, RDFS.Datatype))
    add_annotation(g, s, row, ns, kinds)


def _datatype(iri: URIRef) -> bool:
    value = str(iri)
    return (value.startswith(str(XSD)) or iri in
            (RDF.langString, RDF.PlainLiteral, RDFS.Literal, OWL.rational, OWL.real))


def _check_ref(value: str, expected: str, ns: dict[str, Namespace], kinds: dict[URIRef, str]) -> URIRef:
    iri = curie_to_iri(value, ns)
    actual = kinds.get(iri)
    bad = {
        "class": actual in ("object_properties", "data_properties", "annotation_properties", "datatypes") or _datatype(iri),
        "datatype": actual not in (None, "datatypes"),
        "property": actual in ("classes", "annotation_properties", "datatypes"),
        "object property": actual in ("classes", "data_properties", "annotation_properties", "datatypes") or _datatype(iri),
        "data property": actual in ("classes", "object_properties", "annotation_properties", "datatypes") or _datatype(iri),
        "annotation property": actual in ("classes", "object_properties", "data_properties", "datatypes") or _datatype(iri),
    }[expected]
    if bad:
        article = "an" if expected.startswith("object ") or expected.startswith("annotation ") else "a"
        raise ValueError(f"{value!r} must be {article} {expected}")
    return iri


def _check_term_references(sheet: str, row: dict, ns: dict[str, Namespace], kinds: dict[URIRef, str]) -> None:
    checks = {
        "classes": (("parent", "class"), ("disjointWith", "class"), ("equivalentTo", "class")),
        "object_properties": (("domain", "class"), ("range", "class"),
                              ("parent", "object property"), ("inverseOf", "object property"),
                              ("equivalentTo", "object property"), ("disjointWith", "object property")),
        "data_properties": (("domain", "class"), ("range_datatype", "datatype"),
                            ("parent", "data property"), ("equivalentTo", "data property"),
                            ("disjointWith", "data property")),
        "annotation_properties": (("parent", "annotation property"),),
        "datatypes": (),
    }
    for column, expected in checks[sheet]:
        values = split_multi(row.get(column)) if column in MULTI_COLUMNS[sheet] or \
            column in UNION_COLUMNS.get(sheet, ()) else [text(row.get(column))]
        for value in values:
            if value:
                try:
                    _check_ref(value, expected, ns, kinds)
                except ValueError as e:
                    raise ValueError(f"{column}: {e}") from e


# Manchester class expressions. Keep tokenization and precedence in sync with
# classExpressionReferences in the editor, which validates drafts offline.
EXPRESSION_NAME = re.compile(r"""[A-Za-z_][A-Za-z0-9_.-]*:[^\s()<>{}\[\]"'\\^`|,;]+""")
EXPRESSION_IRI = re.compile(r"<[^\s<>]+>")
EXPRESSION_TOKEN = re.compile(r"<[^<>]*>|[^\s(){}\[\]<>;,]+|[^\s]")
EXPRESSION_UNSUPPORTED = {"Self", "inverse", "that", "[", "]"}
EXPRESSION_BOOLEAN = {"or": OWL.unionOf, "and": OWL.intersectionOf}
EXPRESSION_VALUES = {"some": OWL.someValuesFrom, "only": OWL.allValuesFrom, "value": OWL.hasValue}
EXPRESSION_VALUE_PREDICATES = {predicate: op for op, predicate in EXPRESSION_VALUES.items()}
EXPRESSION_CARDINALITIES = {
    "min": (OWL.minCardinality, OWL.minQualifiedCardinality),
    "max": (OWL.maxCardinality, OWL.maxQualifiedCardinality),
    "exactly": (OWL.cardinality, OWL.qualifiedCardinality),
}
EXPRESSION_CARDINALITY_PREDICATES = {
    predicate: (op, qualified)
    for op, predicates in EXPRESSION_CARDINALITIES.items()
    for qualified, predicate in enumerate(predicates)
}
EXPRESSION_NUMBER = re.compile(r"[0-9]+")
EXPRESSION_BUILTINS = {
    OWL.Thing: "classes", OWL.Nothing: "classes",
    OWL.topObjectProperty: "object_properties", OWL.bottomObjectProperty: "object_properties",
    OWL.topDataProperty: "data_properties", OWL.bottomDataProperty: "data_properties",
}
EXPRESSION_DEPTH = 128


def _expression_values(value) -> list[str]:
    """Split a definition cell on semicolons outside angle-bracketed IRIs."""
    if isinstance(value, list):
        if not all(isinstance(item, str) for item in value):
            raise ValueError(f"{CLASS_EXPRESSION_COLUMN}: expected a list of strings")
        value = "; ".join(value)
    source = text(value)
    if not source:
        return []
    start = 0
    expressions = []
    for token in EXPRESSION_TOKEN.finditer(source):
        if token[0] == ";":
            expressions.append(source[start:token.start()].strip())
            start = token.end()
    expressions.append(source[start:].strip())
    return expressions


def _individual_ref(iri: URIRef, kinds: dict) -> bool:
    """Individuals are referenced by IRI, independently of any loaded ABox dataset."""
    return iri not in kinds and not str(iri).startswith(tuple(map(str, (RDF, RDFS, OWL, XSD))))


def _class_expression(g: Graph, source: str, ns: dict[str, Namespace], kinds: dict,
                      cardinalities: set[URIRef]) -> URIRef | BNode:
    """Parse a Manchester description with primary > and > or precedence."""
    tokens = iter(EXPRESSION_TOKEN.finditer(source))
    current = next(tokens, None)

    def peek() -> str:
        return current[0] if current else ""

    def advance() -> None:
        nonlocal current
        current = next(tokens, None)

    def fail(message: str) -> None:
        token = peek()
        if token in EXPRESSION_UNSUPPORTED:
            message = f"unsupported construct {token!r} in a class definition"
        position = current.start() if current else len(source)
        raise ValueError(f"character {position + 1}: {message}")

    def term(name: str, expected: str, position: int) -> URIRef:
        try:
            if EXPRESSION_NAME.fullmatch(name) and name.split(":", 1)[0] not in ns:
                raise ValueError(f"unknown prefix {name.split(':', 1)[0]!r} in {name!r}")
            if name.startswith("<") and not SCHEME_RE.match(name[1:-1]):
                raise ValueError(f"expected an absolute IRI, got {name!r}")
            if expected == "individual":
                iri = curie_to_iri(name, ns)
                if not _individual_ref(iri, kinds):
                    raise ValueError(f"{name!r} must be a named individual")
                return iri
            iri = _check_ref(name, expected, ns, kinds)
            actual = EXPRESSION_BUILTINS.get(iri, kinds.get(iri))
            if actual is None:
                raise ValueError(f"unknown {expected} {name!r}; declare it in the project")
            if actual != ("classes" if expected == "class" else "object_properties"):
                raise ValueError(f"{name!r} must be a declared {expected}")
            return iri
        except ValueError as e:
            raise ValueError(f"character {position}: {e}") from e

    def named(token: str) -> bool:
        return bool(EXPRESSION_NAME.fullmatch(token) or EXPRESSION_IRI.fullmatch(token))

    def individual() -> URIRef:
        name = peek()
        if not named(name):
            fail("expected a prefixed name or full IRI for a named individual")
        iri = term(name, "individual", current.start() + 1)
        advance()
        return iri

    def list_class(predicate: URIRef, values: list) -> BNode:
        node, head = BNode(), BNode()
        Collection(g, head, values)
        g.add((node, RDF.type, OWL.Class))
        g.add((node, predicate, head))
        return node

    def primary(depth: int, allow_not=True) -> URIRef | BNode:
        if depth >= EXPRESSION_DEPTH:
            fail(f"expression nesting exceeds {EXPRESSION_DEPTH} levels")
        token = peek()
        if token == "not" and allow_not:
            advance()
            operand = primary(depth + 1, allow_not=False)
            node = BNode()
            g.add((node, RDF.type, OWL.Class))
            g.add((node, OWL.complementOf, operand))
            return node
        if token == "(":
            advance()
            node = description(depth + 1)
            if peek() != ")":
                fail("expected ')' to close the group")
            advance()
            return node
        if token == "{":
            advance()
            values = [individual()]
            while peek() == ",":
                advance()
                values.append(individual())
            if peek() != "}":
                fail("expected ',' or '}' in the individual enumeration")
            advance()
            return list_class(OWL.oneOf, values)
        if not named(token):
            fail(f"expected a class expression; got {token!r}" if token else
                 "expected a class expression at the end of the field")
        position = current.start() + 1
        advance()
        if peek() in EXPRESSION_UNSUPPORTED:
            fail("")
        op = peek()
        if op not in EXPRESSION_VALUES and op not in EXPRESSION_CARDINALITIES:
            return term(token, "class", position)
        prop = term(token, "object property", position)
        advance()
        node = BNode()
        g.add((node, RDF.type, OWL.Restriction))
        g.add((node, OWL.onProperty, prop))
        if op in EXPRESSION_CARDINALITIES:
            number = peek()
            if not EXPRESSION_NUMBER.fullmatch(number):
                fail("expected a non-negative integer cardinality")
            number = number.lstrip("0") or "0"
            try:
                cardinality = Literal(int(number), datatype=XSD.nonNegativeInteger)
            except ValueError:
                fail("cardinality exceeds the supported integer size")
            advance()
            qualified = named(peek()) or peek() in ("(", "{", "not")
            g.add((node, EXPRESSION_CARDINALITIES[op][qualified], cardinality))
            if qualified:
                g.add((node, OWL.onClass, primary(depth + 1)))
            cardinalities.add(prop)
        else:
            filler = individual() if op == "value" else primary(depth + 1)
            g.add((node, EXPRESSION_VALUES[op], filler))
        return node

    def connective(op: str, operand, depth: int) -> URIRef | BNode:
        operands = [operand(depth)]
        while peek() == op:
            advance()
            operands.append(operand(depth))
        return operands[0] if len(operands) == 1 else list_class(EXPRESSION_BOOLEAN[op], operands)

    def conjunction(depth: int) -> URIRef | BNode:
        return connective("and", primary, depth)

    def description(depth: int) -> URIRef | BNode:
        return connective("or", conjunction, depth)

    root = description(0)
    if current:
        fail(f"expected 'and', 'or', or the end of the expression; got {peek()!r}")
    return root


def _read_class_expression(graph: Graph, root: BNode, kinds: dict, identifier) -> tuple[str, set[tuple]] | None:
    """Render a supported anonymous class expression without consuming a partial match."""
    triples = set()
    # A shared RDF subtree expands each time it is written as Manchester text.
    budget = len(graph)

    def name(node, expected: str) -> str:
        if not isinstance(node, URIRef):
            raise ValueError
        valid = (_individual_ref(node, kinds) if expected == "individual"
                 else EXPRESSION_BUILTINS.get(node, kinds.get(node)) == expected)
        if not valid:
            raise ValueError
        spelling = identifier(node)
        if EXPRESSION_NAME.fullmatch(spelling) and spelling != str(node):
            return spelling
        spelling = f"<{node}>"
        if EXPRESSION_IRI.fullmatch(spelling) and SCHEME_RE.match(str(node)):
            return spelling
        raise ValueError

    def members(head):
        visited = set()
        while head != RDF.nil:
            if not isinstance(head, BNode) or head in visited:
                raise ValueError
            visited.add(head)
            pairs = set(graph.predicate_objects(head))
            entries = dict(pairs)
            first, rest = entries.get(RDF.first), entries.get(RDF.rest)
            if first is None or rest is None or pairs != {
                (RDF.first, first), (RDF.rest, rest),
            }:
                raise ValueError
            triples.update(((head, RDF.first, first), (head, RDF.rest, rest)))
            yield first
            head = rest

    def restriction(values, depth: int) -> tuple[str, set]:
        prop = values[OWL.onProperty]
        property_name = name(prop, "object_properties")
        allowed = {(RDF.type, OWL.Restriction), (OWL.onProperty, prop)}
        constraints = values.keys() & (EXPRESSION_VALUE_PREDICATES.keys() |
                                       EXPRESSION_CARDINALITY_PREDICATES.keys())
        if len(constraints) != 1:
            raise ValueError
        predicate, = constraints
        filler = values[predicate]
        allowed.add((predicate, filler))
        if predicate in EXPRESSION_VALUE_PREDICATES:
            op = EXPRESSION_VALUE_PREDICATES[predicate]
            operand = name(filler, "individual") if op == "value" else render(filler, depth + 1, 3)
            return f"{property_name} {op} {operand}", allowed
        op, qualified = EXPRESSION_CARDINALITY_PREDICATES[predicate]
        if (not isinstance(filler, Literal) or filler.datatype != XSD.nonNegativeInteger
                or not EXPRESSION_NUMBER.fullmatch(str(filler))):
            raise ValueError
        expression = f"{property_name} {op} {filler}"
        if qualified:
            if OWL.onClass not in values:
                raise ValueError
            qualifier = values[OWL.onClass]
            allowed.add((OWL.onClass, qualifier))
            expression += " " + render(qualifier, depth + 1, 3)
        return expression, allowed

    def render(node, depth: int, min_precedence=1, after_not=False) -> str:
        nonlocal budget
        budget -= 1
        if depth >= EXPRESSION_DEPTH or budget < 0:
            raise ValueError
        if isinstance(node, URIRef):
            return name(node, "classes")
        if not isinstance(node, BNode) or node in active:
            raise ValueError
        active.add(node)
        pairs = {(p, o) for p, o in graph.predicate_objects(node) if p != OWL.equivalentClass}
        values = dict(pairs)
        group = False
        connective = next((op for op, predicate in EXPRESSION_BOOLEAN.items() if predicate in values), None)
        if connective:
            predicate = EXPRESSION_BOOLEAN[connective]
            head = values[predicate]
            expected = {(predicate, head), (RDF.type, OWL.Class)}
            precedence = 1 if connective == "or" else 2
            group = precedence < min_precedence
            # Only printed parentheses increase the parser's nesting depth.
            operands = [render(member, depth + int(group), precedence + 1) for member in members(head)]
            if len(operands) < 2:
                raise ValueError
            result = f" {connective} ".join(operands)
        elif OWL.complementOf in values:
            operand = values[OWL.complementOf]
            expected = {(OWL.complementOf, operand), (RDF.type, OWL.Class)}
            group = after_not
            result = "not " + render(operand, depth + 1 + int(group), 3, after_not=True)
        elif OWL.oneOf in values:
            head = values[OWL.oneOf]
            expected = {(OWL.oneOf, head), (RDF.type, OWL.Class)}
            individuals = [name(member, "individual") for member in members(head)]
            if not individuals:
                raise ValueError
            result = "{" + ", ".join(individuals) + "}"
        elif OWL.onProperty in values:
            result, expected = restriction(values, depth)
        else:
            raise ValueError
        if pairs - expected:
            raise ValueError
        triples.update((node, p, o) for p, o in pairs)
        active.remove(node)
        return f"({result})" if group else result

    active = set()
    try:
        return render(root, 0), triples
    except ValueError:
        return None


def _add_restriction_row(g: Graph, row: dict, ns: dict[str, Namespace],
                         kinds: dict[URIRef, str]) -> tuple[URIRef, bool]:
    cls = curie_to_iri(text(row.get("class_id"), "class_id"), ns)
    if kinds.get(cls) != "classes":
        raise ValueError(f"class_id {text(row.get('class_id'))!r} is not defined in classes")
    prop = _check_ref(text(row.get("property"), "property"), "property", ns, kinds)
    constraint = text(row.get("constraint"), "constraint")
    values = union_values(row, "value") or [""]
    value = values[0] if len(values) == 1 else ""
    on_class = union_values(row, "onClass")
    on_data = union_values(row, "onDataRange")
    if len(values) > 1 and constraint not in ("owl:someValuesFrom", "owl:allValuesFrom"):
        raise ValueError(f"{constraint} takes one value; only someValuesFrom/allValuesFrom take a union")
    if on_class and on_data:
        raise ValueError("onClass and onDataRange cannot both be set")
    if constraint not in (*VALUE_RESTRICTIONS, *CARDINALITY_RESTRICTIONS):
        allowed = ", ".join([*VALUE_RESTRICTIONS, *CARDINALITY_RESTRICTIONS])
        raise ValueError(f"Unsupported restriction constraint {constraint!r} (allowed: {allowed})")
    cardinality = constraint in CARDINALITY_RESTRICTIONS
    if (on_class or on_data) and not cardinality:
        raise ValueError("onClass/onDataRange require a cardinality constraint")
    prop_kind = kinds.get(prop)
    if on_class:
        if prop_kind == "data_properties":
            raise ValueError("onClass cannot be used on a data property")
        filler_class = _union(g, [_check_ref(item, "class", ns, kinds) for item in on_class])
    if on_data:
        if prop_kind == "object_properties":
            raise ValueError("onDataRange cannot be used on an object property")
        filler_data = _union(g, [_check_ref(item, "datatype", ns, kinds) for item in on_data], RDFS.Datatype)
    if cardinality:
        predicate = CARDINALITY_RESTRICTIONS[constraint]
        filler = _parse_cardinality(value)
        if on_class or on_data:
            predicate = {"owl:minCardinality": OWL.minQualifiedCardinality,
                         "owl:maxCardinality": OWL.maxQualifiedCardinality,
                         "owl:cardinality": OWL.qualifiedCardinality}[constraint]
    elif constraint == "owl:hasValue":
        predicate, filler = OWL.hasValue, _parse_has_value(value, ns)
        if prop_kind == "data_properties" and isinstance(filler, URIRef):
            raise ValueError("owl:hasValue on a data property requires a literal")
        if prop_kind == "object_properties" and isinstance(filler, Literal):
            raise ValueError("owl:hasValue on an object property requires an IRI")
    else:
        predicate = VALUE_RESTRICTIONS[constraint]
        if prop_kind == "data_properties":
            filler = _union(g, [_check_ref(item, "datatype", ns, kinds) for item in values], RDFS.Datatype)
        elif prop_kind == "object_properties":
            filler = _union(g, [_check_ref(item, "class", ns, kinds) for item in values])
        elif len(values) > 1:
            # An external property: the members tell a class union from a datatype union.
            iris = [curie_to_iri(item, ns) for item in values]
            datatypes = [_datatype(iri) or kinds.get(iri) == "datatypes" for iri in iris]
            if any(datatypes) and not all(datatypes):
                raise ValueError(f"a union value mixes classes and datatypes: {values}")
            filler = _union(g, iris, RDFS.Datatype if all(datatypes) else OWL.Class)
        else:
            filler = curie_to_iri(value, ns)
    node = add_restriction(g, cls, prop, predicate, filler)
    if on_class:
        g.add((node, OWL.onClass, filler_class))
    if on_data:
        g.add((node, OWL.onDataRange, filler_data))
    return prop, cardinality


def _collect_warnings(g: Graph, sheets: dict, ns: dict[str, Namespace],
                      cardinalities: list[tuple[URIRef, str]], warnings: list[str]) -> None:
    non_simple = set(g.subjects(RDF.type, OWL.TransitiveProperty)) | set(g.subjects(OWL.propertyChainAxiom, None))
    inverse = set(g.subject_objects(OWL.inverseOf))
    parent = set(g.subject_objects(RDFS.subPropertyOf))
    while True:
        expanded = non_simple.copy()
        for a, b in inverse:
            if a in non_simple or b in non_simple:
                expanded.update((a, b))
        for child, super_prop in parent:
            if child in non_simple:
                expanded.add(super_prop)
        if expanded == non_simple:
            break
        non_simple = expanded
    forbidden = (OWL.FunctionalProperty, OWL.InverseFunctionalProperty,
                 OWL.AsymmetricProperty, OWL.IrreflexiveProperty)
    for line, row in sheets.get("object_properties", []):
        prop = curie_to_iri(text(row["id"]), ns)
        characteristics = set(g.objects(prop, RDF.type))
        where = f"object_properties row {line}"
        for characteristic in forbidden:
            if prop in non_simple and characteristic in characteristics:
                warnings.append(f"{where}: non-simple property {text(row['id'])!r} is {g.namespace_manager.normalizeUri(characteristic)}")
        if prop in non_simple and split_multi(row.get("disjointWith")):
            warnings.append(f"{where}: non-simple property {text(row['id'])!r} used in disjointWith")
        for other in split_multi(row.get("disjointWith")):
            if curie_to_iri(other, ns) in non_simple and prop not in non_simple:
                warnings.append(f"{where}: non-simple property {other!r} used in disjointWith")
        for first, second in ((OWL.SymmetricProperty, OWL.AsymmetricProperty),
                              (OWL.ReflexiveProperty, OWL.IrreflexiveProperty)):
            if first in characteristics and second in characteristics:
                warnings.append(f"{where}: contradictory characteristics {g.namespace_manager.normalizeUri(first)} and {g.namespace_manager.normalizeUri(second)}")
    for prop, where in cardinalities:
        if prop in non_simple:
            warnings.append(f"{where}: non-simple property {g.namespace_manager.normalizeUri(prop)} used in a cardinality restriction")


def _property_scope_warnings(sheets: dict, ns: dict, warnings: list[str], notes: list[str] | None) -> None:
    """Explain global axioms without silently changing existing ontology semantics."""
    metadata = sheets.get("metadata", [])
    row = metadata[0][1] if metadata else {}
    prefix = text(row.get("defaultPrefix")) or text(row.get("prefix"))
    local = str(ns[prefix]) if prefix in ns else ""
    external = []
    for sheet in ("object_properties", "data_properties"):
        for line, prop in sheets.get(sheet, []):
            name = text(prop["id"])
            domain = split_multi(prop.get("domain"))
            ranges = split_multi(prop.get("range")) if sheet == "object_properties" else split_multi(prop.get("range_datatype"))
            if local and not str(curie_to_iri(name, ns)).startswith(local) and (domain or ranges):
                external.append(name)
            for side, values in (("domain", domain), ("range", ranges)):
                if len(values) > 1 and not text(prop.get(f"{side}_mode")):
                    warnings.append(f"{sheet} row {line}: {name} has multiple {side} values with no explicit mode; the default is intersection (all classes simultaneously), not union")
    if external and notes is not None:
        notes.append(f"{len(external)} propert{'y' if len(external) == 1 else 'ies'} outside the default term namespace "
                     f"have domain/range, which are global axioms affecting every use, not class-local field rules: "
                     f"{', '.join(external)}")


def _in_column(column: str, parse, *args):
    """Run a parser for one cell, naming the column in its error."""
    try:
        return parse(*args)
    except ValueError as e:
        raise ValueError(f"{column}: {e}") from e


def _shape_value(value: str, ns: dict[str, Namespace]):
    """A SHACL value: "text", "text"@lang, "lexical"^^datatype, a number, true/false, a CURIE or <IRI>."""
    if not value.startswith('"') and ":" not in value and not value.startswith("<") and not \
            re.fullmatch(r"[+-]?(?:\d+|\d+\.\d*|\.\d+)|true|false", value, re.IGNORECASE):
        raise ValueError(f"{value!r} is neither a CURIE/IRI nor a literal; write text as \"quoted\"")
    return _annotation_value(value, ns)


def _shape_count(value: str) -> Literal:
    """A non-negative integer as the xsd:integer literal SHACL expects."""
    try:
        number = float(value)
    except ValueError:
        number = -1.0
    if number < 0 or not number.is_integer():
        raise ValueError(f"expected a non-negative integer, got {value!r}")
    return Literal(int(number))


def _shape_property(value: str, ns: dict[str, Namespace], kinds: dict[URIRef, str]) -> URIRef:
    """A predicate IRI used by sh:path or a subjects/objects-of target: anything but a class or datatype."""
    iri = curie_to_iri(value, ns)
    if kinds.get(iri) in ("classes", "datatypes") or _datatype(iri):
        noun = "datatype" if kinds.get(iri) == "datatypes" or _datatype(iri) else "class"
        raise ValueError(f"{value!r} is a {noun}, not a property")
    return iri


def _add_shape_common(g: Graph, node, row: dict, ns: dict[str, Namespace], kinds: dict[URIRef, str]) -> bool:
    """Targets, severity, deactivated and text of a node or property shape; True if it has a target."""
    targeted = False
    for column, predicate in SHAPE_TARGETS.items():
        values = split_quoted(row.get(column), column) if column in SHAPE_VALUE_LISTS else split_multi(row.get(column))
        for value in values:
            if column == "targetClass":
                target = _in_column(column, _check_ref, value, "class", ns, kinds)
            elif column == "targetNode":
                target = _in_column(column, _shape_value, value, ns)
            else:
                target = _in_column(column, _shape_property, value, ns, kinds)
            g.add((node, predicate, target))
            targeted = True
    severity = text(row.get("severity"), "severity")
    if severity:
        iri = _in_column("severity", curie_to_iri, severity, ns)
        if iri not in {SH.Violation, SH.Warning, SH.Info}:
            raise ValueError(f"severity: expected {', '.join(SHAPE_SEVERITIES)}, got {severity!r}")
        g.add((node, SH.severity, iri))
    deactivated = text(row.get("deactivated"), "deactivated").lower()
    if deactivated not in ("", "true", "false"):
        raise ValueError(f"deactivated: expected true or false, got {deactivated!r}")
    if deactivated == "true":
        g.add((node, SH.deactivated, Literal(True)))
    for column, raw in row.items():
        parsed = shape_text_column(column)
        if parsed and text(raw, column):
            name, lang = parsed
            g.add((node, SHAPE_TEXT[name], Literal(text(raw, column), lang=lang)))
    return targeted


def _add_property_constraints(g: Graph, node, row: dict, ns: dict[str, Namespace],
                              kinds: dict[URIRef, str]) -> None:
    """The v1 constraint columns of a property shape."""
    datatype = text(row.get("datatype"), "datatype")
    if datatype:
        g.add((node, SH.datatype, _in_column("datatype", _check_ref, datatype, "datatype", ns, kinds)))
    for value in split_multi(row.get("class")):
        g.add((node, SH["class"], _in_column("class", _check_ref, value, "class", ns, kinds)))
    node_kind = text(row.get("nodeKind"), "nodeKind")
    if node_kind:
        iri = _in_column("nodeKind", curie_to_iri, node_kind, ns)
        if iri not in {curie_to_iri(kind, BUILTIN_NS) for kind in SHAPE_NODE_KINDS}:
            raise ValueError(f"nodeKind: expected one of {', '.join(SHAPE_NODE_KINDS)}, got {node_kind!r}")
        g.add((node, SH.nodeKind, iri))
    for column, predicate in SHAPE_COUNTS.items():
        value = text(row.get(column), column)
        if value:
            g.add((node, predicate, _in_column(column, _shape_count, value)))
    for column, predicate in SHAPE_RANGES.items():
        value = text(row.get(column), column)
        if value:
            literal = _in_column(column, _shape_value, value, ns)
            if not isinstance(literal, Literal):
                raise ValueError(f"{column}: expected a literal such as 0, 2.5 or \"2020-01-01\"^^xsd:date, got {value!r}")
            g.add((node, predicate, literal))
    pattern, flags = text(row.get("pattern"), "pattern"), text(row.get("flags"), "flags")
    if flags and not pattern:
        raise ValueError("flags: flags need a pattern")
    if flags and not set(flags) <= SHACL_FLAGS:
        raise ValueError(f"flags: expected letters from 'smixq', got {flags!r}")
    if pattern:
        g.add((node, SH.pattern, Literal(pattern)))
    if flags:
        g.add((node, SH.flags, Literal(flags)))
    values = split_quoted(row.get("in"), "in")
    if values:
        head = BNode()
        Collection(g, head, [_in_column("in", _shape_value, value, ns) for value in values])
        g.add((node, SH["in"], head))
    has_value = text(row.get("hasValue"), "hasValue")
    if has_value:
        g.add((node, SH.hasValue, _in_column("hasValue", _shape_value, has_value, ns)))


def _add_shapes(g: Graph, sheets: dict, ns: dict[str, Namespace], kinds: dict[URIRef, str],
                warnings: list[str] | None, shape_nodes: dict | None) -> None:
    """Write the node_shapes and property_shapes sheets as SHACL into the ontology graph.

    ``shape_nodes`` maps each written shape node to (sheet, row) for validation reports.
    """
    if not any(sheets.get(sheet) for sheet in SHAPE_SHEETS):
        return
    shapes: dict[URIRef, tuple[str, str]] = {}   # named shape -> (sheet, where)
    for sheet in SHAPE_SHEETS:
        warned: set[str] = set()
        for line, row in sheets.get(sheet, []):
            where = f"{sheet} row {line}"
            try:
                _check_single_columns(row, sheet)
                for column in row:
                    if column in SINGLE_COLUMNS[sheet] or column in MULTI_COLUMNS[sheet] or shape_text_column(column):
                        continue
                    if warnings is not None and column not in warned:
                        warnings.append(f"{where}: column {column!r} ignored (not a known {sheet} column)")
                        warned.add(column)
                ident = text(row.get("id"), "id")
                if not ident:
                    if sheet == "node_shapes":
                        raise ValueError("missing id")
                    continue
                iri = curie_to_iri(ident, ns)
                if iri in shapes:
                    raise ValueError(f"duplicate id {ident!r} (already defined in {shapes[iri][1]})")
                if kinds.get(iri) not in (None, "classes"):
                    raise ValueError(f"id {ident!r} is already defined in {kinds[iri]}; "
                                     "a shape can share its IRI only with a class")
                shapes[iri] = (sheet, where)
            except ValueError as e:
                raise ValueError(f"{where}: {e}") from e

    referenced: set[URIRef] = set()
    for line, row in sheets.get("node_shapes", []):
        where = f"node_shapes row {line}"
        try:
            shape = curie_to_iri(text(row.get("id")), ns)
            g.add((shape, RDF.type, SH.NodeShape))
            targeted = _add_shape_common(g, shape, row, ns, kinds)
            for value in split_multi(row.get("property")):
                iri = _in_column("property", curie_to_iri, value, ns)
                if shapes.get(iri, ("",))[0] != "property_shapes":
                    raise ValueError(f"property: {value!r} is not a property shape of this project "
                                     "(property_shapes needs a row with this id)")
                g.add((shape, SH.property, iri))
                referenced.add(iri)
            if shape_nodes is not None:
                shape_nodes[shape] = ("node_shapes", line)
            if warnings is not None and not targeted and kinds.get(shape) != "classes":
                warnings.append(f"{where}: node shape {text(row.get('id'))!r} has no target "
                                "(targetClass, targetNode, targetSubjectsOf or targetObjectsOf), so it checks nothing")
        except ValueError as e:
            raise ValueError(f"{where}: {e}") from e

    for line, row in sheets.get("property_shapes", []):
        where = f"property_shapes row {line}"
        try:
            ident = text(row.get("id"), "id")
            node = curie_to_iri(ident, ns) if ident else BNode()
            owner = text(row.get("shape"), "shape")
            if owner:
                owner_iri = _in_column("shape", curie_to_iri, owner, ns)
                if shapes.get(owner_iri, ("",))[0] != "node_shapes":
                    raise ValueError(f"shape: {owner!r} is not a node shape of this project")
            elif not ident:
                raise ValueError("a property shape without an id needs its node shape in the shape column")
            path = text(row.get("path"), "path")
            if not path:
                raise ValueError("path is missing: a property shape constrains the values of one property")
            g.add((node, RDF.type, SH.PropertyShape))
            g.add((node, SH.path, _in_column("path", _shape_property, path, ns, kinds)))
            if owner:
                g.add((owner_iri, SH.property, node))
            targeted = _add_shape_common(g, node, row, ns, kinds)
            _add_property_constraints(g, node, row, ns, kinds)
            if shape_nodes is not None:
                shape_nodes[node] = ("property_shapes", line)
            if warnings is not None:
                label = repr(ident) if ident else f"on {path}"
                if not owner and node not in referenced and not targeted:
                    warnings.append(f"{where}: property shape {label} is not used by a node shape and has no target, "
                                    "so it checks nothing")
                for low, high in (("minCount", "maxCount"), ("minLength", "maxLength")):
                    a, b = text(row.get(low)), text(row.get(high))
                    if a and b and float(a) > float(b):
                        warnings.append(f"{where}: property shape {label} has {low} {a} > {high} {b}; "
                                        "no value can conform")
        except ValueError as e:
            raise ValueError(f"{where}: {e}") from e


def build_from_rows(sheets: dict, warnings: list[str] | None = None, notes: list[str] | None = None,
                    shape_nodes: dict | None = None) -> Graph:
    """Build an ontology graph from located rows or a JSON project object.

    ``notes`` collects informational messages that are not problems. ``shape_nodes``
    receives the node of every SHACL shape with its (sheet, row).
    """
    if not isinstance(sheets, dict):
        raise ValueError("JSON project must be an object")
    located = all(
        isinstance(sheets.get(name), list) and all(
            isinstance(item, tuple) and len(item) == 2 and isinstance(item[1], dict)
            for item in sheets[name]
        ) for name in SHEETS
    )
    if not located or "format" in sheets:
        sheets = _project_rows(sheets)
    # Create graph
    g = Graph()
    ns = dict(BUILTIN_NS)

    # Metadata
    meta = sheets.get("metadata", [])
    if len(meta) > 1:
        raise ValueError("Multiple rows in metadata sheet")
    if meta:
        line, row = meta[0]
        try:
            _check_single_columns(row, "metadata")
            onto = text(row.get("ontoIRI"))
            if not is_absolute_iri(onto):
                raise ValueError(f"ontoIRI must be an absolute IRI, got {onto!r}")
            ontoiri = checked_iri(onto)
            if text(row.get("prefix")):
                declare_prefix(ns, text(row["prefix"]), derived_namespace(onto), "metadata.prefix")
            for column in ("externalPrefixes", "importsOnto", "prefixes"):
                for entry in split_multi(row.get(column)):
                    if "=" in entry and not (column == "importsOnto" and is_absolute_iri(entry)):
                        declare_prefix(ns, *parse_prefix_entry(entry, f"metadata.{column}"), f"metadata.{column}")
                    elif column != "importsOnto":
                        raise ValueError(f"metadata.{column}: expected 'prefix=IRI', got {entry!r}")
            default = text(row.get("defaultPrefix"), "defaultPrefix")
            if default and default not in ns:
                declare_prefix(ns, default, derived_namespace(onto), "metadata.defaultPrefix")
            add_metadata(g, ontoiri, row, ns)
        except ValueError as e:
            raise ValueError(f"metadata row {line}: {e}") from e

    # Bind namespaces
    for p, namespace in ns.items():
        g.bind(p, namespace)

    # Resolve all local IDs first, so checks can refer to later rows.
    seen: dict[URIRef, str] = {}
    kinds: dict[URIRef, str] = {}
    warned_columns: dict[str, set[str]] = {sheet: set() for sheet in TERM_SHEETS}
    for sheet in TERM_SHEETS:
        for line, row in sheets.get(sheet, []):
            where = f"{sheet} row {line}"
            try:
                _check_single_columns(row, sheet)
                if not text(row.get("id")):
                    raise ValueError("missing id")
                iri = curie_to_iri(row["id"], ns)
                if iri in seen:
                    raise ValueError(f"duplicate id {text(row['id'])!r} (already defined in {seen[iri]})")
                seen[iri], kinds[iri] = where, sheet
                if warnings is not None:
                    known = set(SINGLE_COLUMNS[sheet]) | set(MULTI_COLUMNS[sheet]) | {
                        "seeAlso", "deprecated", "annotations"}
                    for column in row:
                        if ("_" in column and column not in known
                                and column not in warned_columns[sheet]
                                and annotation_column(column) is None):
                            warnings.append(
                                f"{where}: column {column!r} ignored (not a known annotation column)")
                            warned_columns[sheet].add(column)
            except ValueError as e:
                raise ValueError(f"{where}: {e}") from e

    if meta:
        line, row = meta[0]
        try:
            for entry in split_annotations(row.get("annotations")):
                prop, value = _annotation_entry(entry, ns, kinds)
                g.add((ontoiri, prop, value))
        except ValueError as e:
            raise ValueError(f"metadata row {line}: {e}") from e

    # Terms
    cardinalities = []
    for sheet, add_term in (
        ("classes", _add_class),
        ("object_properties", _add_object_property),
        ("data_properties", _add_data_property),
        ("annotation_properties", _add_annotation_property),
        ("datatypes", _add_datatype),
    ):
        for line, row in sheets.get(sheet, []):
            where = f"{sheet} row {line}"
            try:
                s = curie_to_iri(row["id"], ns)
                _check_term_references(sheet, row, ns, kinds)
                if sheet == "classes" and s in {curie_to_iri(item, ns) for item in split_multi(row.get("equivalentTo"))}:
                    raise ValueError("equivalentTo: a class cannot be equivalent to itself")
                if sheet in ("classes", "object_properties", "data_properties") and s in {
                    curie_to_iri(item, ns) for item in split_multi(row.get("disjointWith"))
                }:
                    noun = "class" if sheet == "classes" else "property"
                    raise ValueError(f"disjointWith: a {noun} cannot be disjoint with itself")
                expression_cardinalities = add_term(g, s, row, ns, kinds)
                if expression_cardinalities:
                    cardinalities.extend((prop, f"{where}: {CLASS_EXPRESSION_COLUMN}") for prop in
                                         sorted(expression_cardinalities))
            except ValueError as e:
                raise ValueError(f"{where}: {e}") from e

    for line, class_row in sheets.get("classes", []):
        try:
            legacy = _legacy_restrictions(class_row)
            for restriction in legacy:
                prop, cardinality = _add_restriction_row(g, restriction, ns, kinds)
                if cardinality:
                    cardinalities.append((prop, f"classes row {line}"))
        except ValueError as e:
            raise ValueError(f"classes row {line}: {e}") from e
    for line, row in sheets.get("restrictions", []):
        try:
            _check_single_columns(row, "restrictions")
            prop, cardinality = _add_restriction_row(g, row, ns, kinds)
            if cardinality:
                cardinalities.append((prop, f"restrictions row {line}"))
        except ValueError as e:
            raise ValueError(f"restrictions row {line}: {e}") from e
    _add_shapes(g, sheets, ns, kinds, warnings, shape_nodes)
    if warnings is not None:
        _collect_warnings(g, sheets, ns, cardinalities, warnings)
        _property_scope_warnings(sheets, ns, warnings, notes)
    return g


def build_from_excel(path: Path, warnings: list[str] | None = None, notes: list[str] | None = None) -> Graph:
    """Build an ontology graph from an Excel workbook."""
    return build_from_rows(load_excel(path), warnings, notes)


def build_from_json(path: Path, warnings: list[str] | None = None, notes: list[str] | None = None) -> Graph:
    """Build an ontology graph from a JSON project file."""
    return build_from_rows(load_json(path), warnings, notes)


def build(path: Path, warnings: list[str] | None = None, notes: list[str] | None = None) -> Graph:
    """Build an ontology graph from Excel or JSON according to the input suffix."""
    path = Path(path)
    if path.suffix.lower() in (".xlsx", ".xlsm", ".xls"):
        return build_from_excel(path, warnings, notes)
    if path.suffix.lower() == ".json":
        return build_from_json(path, warnings, notes)
    raise ValueError(f"Unsupported input suffix {path.suffix!r}; expected Excel or JSON")


def _normalized_project(sheets: dict[str, list[tuple[int, dict]]]) -> dict:
    """Convert located rows to the documented JSON shape and column types."""
    project = {"format": "simple-ontology/1"}
    migrated = []
    for line, row in sheets.get("classes", []):
        try:
            migrated.extend(_legacy_restrictions(row))
        except ValueError as e:
            raise ValueError(f"classes row {line}: {e}") from e
    for sheet in ALL_SHEETS:
        rows = []
        for line, row in sheets.get(sheet, []):
            try:
                normalized = {column: union_cell(union_values(row, column))
                              if column in UNION_COLUMNS.get(sheet, ()) else text(row.get(column), column)
                              for column in SINGLE_COLUMNS[sheet]}
                if sheet in MULTI_COLUMNS:
                    normalized.update({column: split_quoted(row.get(column), column)
                                       if sheet in SHAPE_SHEETS and column in SHAPE_VALUE_LISTS
                                       else split_multi(row.get(column))
                                       for column in MULTI_COLUMNS[sheet]
                                       if column not in LEGACY_COLUMNS and column != CLASS_EXPRESSION_COLUMN})
                if sheet == "classes":
                    normalized[CLASS_EXPRESSION_COLUMN] = union_cell(_expression_values(row.get(CLASS_EXPRESSION_COLUMN)))
                if sheet in SHAPE_SHEETS:
                    for column, value in row.items():
                        if column not in normalized and shape_text_column(column):
                            normalized[column] = text(value, column)
                if sheet in TERM_SHEETS:
                    for column, value in row.items():
                        if column in normalized or column in LEGACY_COLUMNS or column in ("seeAlso", "deprecated", "annotations"):
                            continue
                        parsed = annotation_column(column)
                        if parsed:
                            name, _ = parsed
                            normalized[column] = split_multi(value) if name in ANNOTATION_MULTI else text(value, column)
                    normalized["seeAlso"] = split_multi(row.get("seeAlso"))
                    normalized["deprecated"] = text(row.get("deprecated"), "deprecated")
                    normalized["annotations"] = split_annotations(row.get("annotations"))
                elif sheet == "metadata":
                    normalized["annotations"] = split_annotations(row.get("annotations"))
                    # Exports name the standard built-in bindings explicitly (rdf, rdfs, owl,
                    # xsd, skos, dcterms) next to the project's own, once each, without hiding
                    # bindings the project declared itself.
                    normalized["prefixes"] = exported_prefixes(normalized.get("prefixes"))
                if sheet == "metadata" and normalized["createdOn"]:
                    normalized["createdOn"] = _parse_date_value(row["createdOn"]).isoformat()
            except ValueError as e:
                raise ValueError(f"{sheet} row {line}: {e}") from e
            rows.append(normalized)
        project[sheet] = rows[0] if sheet == "metadata" and rows else ({} if sheet == "metadata" else rows)
    project["restrictions"] = migrated + project["restrictions"]
    return project


RDF_SUFFIXES = {".ttl": "turtle", ".owl": "xml", ".rdf": "xml", ".xml": "xml",
                ".nt": "nt", ".n3": "n3", ".jsonld": "json-ld"}


def reject_remote_jsonld_contexts(data: str) -> None:
    """Reject context URLs before rdflib can fetch them while parsing JSON-LD."""
    document = json.loads(data)

    def inline_context(value) -> bool:
        if isinstance(value, dict):
            if "@import" in value:
                return False
            walk(value)
            return True
        return isinstance(value, list) and all(inline_context(item) for item in value)

    def walk(value) -> None:
        if isinstance(value, dict):
            for key, item in value.items():
                if key == "@context" and not inline_context(item):
                    raise ValueError("remote JSON-LD contexts are not supported; inline the context")
                walk(item)
        elif isinstance(value, list):
            for item in value:
                walk(item)

    walk(document)


def load_rdf(path: Path) -> Graph:
    """Parse a supported RDF file, choosing its rdflib format from the suffix."""
    path = Path(path)
    fmt = RDF_SUFFIXES.get(path.suffix.lower())
    if fmt is None:
        raise ValueError(f"Unsupported RDF input suffix {path.suffix!r}")
    try:
        if fmt == "json-ld":
            data = path.read_text(encoding="utf-8")
            reject_remote_jsonld_contexts(data)
            return Graph().parse(data=data, format=fmt)
        return Graph().parse(path, format=fmt)
    except ValueError as exc:
        if str(exc) == "remote JSON-LD contexts are not supported; inline the context":
            raise
        raise ValueError(f"Could not parse {path} as {fmt}: {exc}") from exc
    except Exception as exc:
        raise ValueError(f"Could not parse {path} as {fmt}: {exc}") from exc


def _import_has_value(value: Literal) -> str | None:
    """Find a JSON spelling that the builder recreates as the same literal."""
    if value.language:
        return None
    candidate = str(value)
    if value.datatype in (None, XSD.string):
        candidate = f'"{candidate}"'
    elif value.datatype not in (XSD.boolean, XSD.integer, XSD.decimal):
        return None
    try:
        return candidate if _parse_has_value(candidate, {}) == value else None
    except ValueError:
        return None


def _valid_iso_date(value: str) -> bool:
    try:
        return date.fromisoformat(value).isoformat() == value
    except ValueError:
        return False


def import_shapes(graph: Graph, project: dict, members: dict, identifier, take, single, cell_literal,
                  spelling, ns: dict[str, Namespace], consumed: set) -> None:
    """Map the v1 SHACL subset (docs/json-format.md, "SHACL shapes") to the shape sheets.

    Node shapes are named sh:NodeShape subjects. Property shapes are named, or blank
    nodes reached by exactly one sh:property of an imported node shape; both need one
    plain IRI as sh:path. Triples outside this subset stay unconsumed, so import_graph
    reports them as not imported.
    """
    terms = set().union(*(set(members[sheet]) for sheet in
                          ("object_properties", "data_properties", "annotation_properties", "datatypes")))

    def reparses(text_value: str | None, obj) -> bool:
        try:
            return text_value is not None and _shape_value(text_value, ns) == obj
        except ValueError:
            return False

    def value_spelling(obj) -> str | None:
        """How a value cell writes obj, if building it again gives the same term."""
        if isinstance(obj, BNode):
            return None
        written = spelling(obj)
        return written if reparses(written, obj) else None

    def rdf_list(head) -> tuple[list, list[tuple]] | None:
        """The members and triples of a well-formed, unshared RDF list of IRIs and literals."""
        items, triples, current, seen = [], [], head, set()
        while current != RDF.nil:
            if not isinstance(current, BNode) or current in seen or len(list(graph.subject_predicates(current))) != 1:
                return None
            seen.add(current)
            first, rest = list(graph.objects(current, RDF.first)), list(graph.objects(current, RDF.rest))
            if len(first) != 1 or len(rest) != 1 or isinstance(first[0], BNode) or \
                    set(graph.predicate_objects(current)) != {(RDF.first, first[0]), (RDF.rest, rest[0])}:
                return None
            items.append(first[0])
            triples.extend(((current, RDF.first, first[0]), (current, RDF.rest, rest[0])))
            current = rest[0]
        return (items, triples) if items else None

    def new_row(sheet: str) -> dict:
        row = {column: "" for column in SINGLE_COLUMNS[sheet]}
        row.update({column: [] for column in MULTI_COLUMNS[sheet]})
        return row

    def common(node, row: dict) -> None:
        for column, predicate in SHAPE_TARGETS.items():
            for obj in sorted(graph.objects(node, predicate), key=str):
                if column == "targetNode":
                    written = value_spelling(obj)
                else:
                    written = identifier(obj) if isinstance(obj, URIRef) else None
                if written is not None:
                    row[column].append(written)
                    take(node, predicate, obj)
        severity = single(node, SH.severity, lambda o: o in (SH.Violation, SH.Warning, SH.Info))
        if severity is not None:
            row["severity"] = identifier(severity)
        if (node, SH.deactivated, Literal(True)) in graph:
            row["deactivated"] = "true"
            take(node, SH.deactivated, Literal(True))
        for name, predicate in SHAPE_TEXT.items():
            grouped: dict = {}
            for obj in graph.objects(node, predicate):
                if cell_literal(obj) and obj.datatype in (None, XSD.string, RDF.langString) and \
                        (obj.language is None or LANG_RE.fullmatch(obj.language)):
                    grouped.setdefault(obj.language, []).append(obj)
            for lang, values in sorted(grouped.items(), key=lambda item: item[0] or ""):
                obj = sorted(values, key=str)[0]
                row[name + ("_" + lang if lang else "")] = str(obj)
                take(node, predicate, obj)

    string_literal = (lambda o: cell_literal(o) and not o.language and o.datatype in (None, XSD.string))
    node_kinds = {curie_to_iri(kind, BUILTIN_NS) for kind in SHAPE_NODE_KINDS}

    def constraints(node, row: dict) -> None:
        datatype = single(node, SH.datatype, lambda o: isinstance(o, URIRef))
        if datatype is not None:
            row["datatype"] = identifier(datatype)
        for obj in sorted(graph.objects(node, SH["class"]), key=str):
            if isinstance(obj, URIRef):
                row["class"].append(identifier(obj))
                take(node, SH["class"], obj)
        node_kind = single(node, SH.nodeKind, lambda o: o in node_kinds)
        if node_kind is not None:
            row["nodeKind"] = identifier(node_kind)
        for column, predicate in SHAPE_COUNTS.items():
            count = single(node, predicate, lambda o: isinstance(o, Literal) and reparses(str(o), o)
                           and o.datatype == XSD.integer and str(o).isdigit())
            if count is not None:
                row[column] = str(count)
        for column, predicate in SHAPE_RANGES.items():
            bound = single(node, predicate, lambda o: isinstance(o, Literal) and value_spelling(o) is not None)
            if bound is not None:
                row[column] = value_spelling(bound)
        pattern = single(node, SH.pattern, string_literal)
        if pattern is not None:
            row["pattern"] = str(pattern)
            flags = single(node, SH.flags, lambda o: string_literal(o) and set(str(o)) <= SHACL_FLAGS)
            if flags is not None:
                row["flags"] = str(flags)
        listed = single(node, SH["in"], lambda o: (found := rdf_list(o)) is not None
                        and all(value_spelling(item) is not None for item in found[0]))
        if listed is not None:
            items, triples = rdf_list(listed)
            row["in"] = [value_spelling(item) for item in items]
            consumed.update(triples)
        has_value = single(node, SH.hasValue, lambda o: value_spelling(o) is not None)
        if has_value is not None:
            row["hasValue"] = value_spelling(has_value)

    node_shapes = sorted({s for s in graph.subjects(RDF.type, SH.NodeShape)
                          if isinstance(s, URIRef) and s not in terms
                          and (s, RDF.type, SH.PropertyShape) not in graph}, key=identifier)
    node_rows = {}
    for shape in node_shapes:
        row = new_row("node_shapes")
        row["id"] = identifier(shape)
        take(shape, RDF.type, SH.NodeShape)
        common(shape, row)
        node_rows[shape] = row

    def one_path(node) -> URIRef | None:
        paths = list(graph.objects(node, SH.path))
        return paths[0] if len(paths) == 1 and isinstance(paths[0], URIRef) else None

    owned = {}   # anonymous property shape -> its node shape
    named = set()
    for shape in node_shapes:
        for node in graph.objects(shape, SH.property):
            if isinstance(node, BNode) and len(list(graph.subject_predicates(node))) == 1:
                owned[node] = shape
            elif isinstance(node, URIRef):
                named.add(node)
    named |= {s for s in graph.subjects(RDF.type, SH.PropertyShape) if isinstance(s, URIRef)}
    named = {s for s in named if s not in terms and s not in node_rows}
    candidates = [(node, None) for node in sorted(named, key=identifier)] + \
        sorted(owned.items(), key=lambda item: (identifier(item[1]), identifier(one_path(item[0]) or RDF.nil),
                                                sorted(str(o) for o in graph.objects(item[0], None))))
    imported = set()
    for node, owner in candidates:
        path = one_path(node)
        if path is None:
            continue  # a complex or missing sh:path: the whole shape stays not imported
        row = new_row("property_shapes")
        row["id"] = identifier(node) if isinstance(node, URIRef) else ""
        row["shape"] = identifier(owner) if owner is not None else ""
        row["path"] = identifier(path)
        take(node, SH.path, path)
        if (node, RDF.type, SH.PropertyShape) in graph:
            take(node, RDF.type, SH.PropertyShape)
        if owner is not None:
            take(owner, SH.property, node)
        common(node, row)
        constraints(node, row)
        project["property_shapes"].append(row)
        imported.add(node)
    for shape, row in node_rows.items():
        for node in sorted(graph.objects(shape, SH.property), key=str):
            if isinstance(node, URIRef) and node in imported:
                row["property"].append(identifier(node))
                take(shape, SH.property, node)
        project["node_shapes"].append(row)


def import_graph(graph: Graph, warnings: list[str] | None = None, *, consumed_out: set | None = None) -> dict:
    """Convert the supported OWL graph subset to a JSON project.

    Each triple outside that subset is reported in ``warnings``. Only complete,
    representable structures are consumed, including restriction and union nodes.
    A caller passing ``consumed_out`` receives the consumed triples there and
    accounts for the others itself: they are then not reported.
    """
    ontologies = sorted({s for s in graph.subjects(RDF.type, OWL.Ontology)}, key=str)
    if len(ontologies) != 1 or not isinstance(ontologies[0], URIRef):
        raise ValueError(f"Expected exactly one named owl:Ontology; found {len(ontologies)}")
    ontology = ontologies[0]
    consumed: set[tuple] = {(ontology, RDF.type, OWL.Ontology)}
    bindings = {prefix: str(namespace) for prefix, namespace in graph.namespaces()
                if prefix and PREFIX_RE.fullmatch(prefix)}
    # rdflib may supply standard namespace bindings even for graphs with no
    # explicit prefix declarations. These are safe because the builder binds them.
    for prefix, namespace in BUILTIN_NS.items():
        bindings.setdefault(prefix, str(namespace))
    onto_prefix = next((p for p, iri in bindings.items() if iri == str(ontology)), "")
    if not onto_prefix:
        onto_prefix = next((p for p, iri in bindings.items()
                            if iri in (str(ontology) + "#", str(ontology).rstrip("/#") + "/")
                            and p not in BUILTIN_NS), "")
    used_prefixes: set[str] = set()

    def identifier(node: URIRef) -> str:
        if not isinstance(node, URIRef):
            raise ValueError("Expected a named IRI")
        matches = [(len(iri), prefix, iri) for prefix, iri in bindings.items()
                   if str(node).startswith(iri) and str(node) != iri]
        if matches:
            _, prefix, namespace = max(matches, key=lambda item: (item[0], item[1] == onto_prefix, item[1]))
            used_prefixes.add(prefix)
            return f"{prefix}:{str(node)[len(namespace):]}"
        return str(node)

    def take(subject, predicate, object_) -> None:
        consumed.add((subject, predicate, object_))

    def single(subject, predicate, valid) -> object | None:
        for obj in sorted(graph.objects(subject, predicate), key=str):
            if valid(obj):
                take(subject, predicate, obj)
                return obj
        return None

    def cell_literal(value) -> bool:
        return (isinstance(value, Literal) and bool(str(value)) and
                str(value) == str(value).strip())

    def string_field(subject, predicate) -> str:
        value = single(subject, predicate, lambda o: cell_literal(o) and
                       not o.language and o.datatype in (None, XSD.string))
        return str(value) if value is not None else ""

    metadata = {column: "" for column in SINGLE_COLUMNS["metadata"]}
    metadata.update({column: [] for column in MULTI_COLUMNS["metadata"]})
    metadata["ontoIRI"] = str(ontology)
    metadata["defaultPrefix"] = onto_prefix
    metadata.pop("prefix")
    metadata.pop("externalPrefixes")
    for column, predicate in (("title", DCTERMS.title), ("description", DCTERMS.description)):
        # Prefer an untagged value, then English, so the pick among several
        # languages is stable; the other values stay in annotations.
        value = min((o for o in graph.objects(ontology, predicate)
                     if cell_literal(o) and o.datatype in (None, XSD.string, RDF.langString)
                     and (not o.language or LANG_RE.fullmatch(o.language))),
                    key=lambda o: (bool(o.language), (o.language or "").lower().split("-")[0] != "en",
                                   (o.language or "").lower(), str(o)), default=None)
        if value is not None:
            take(ontology, predicate, value)
            metadata[column] = str(value)
            metadata[column + "Lang"] = value.language or ""
    metadata["versionInfo"] = string_field(ontology, OWL.versionInfo)
    explicit_version = single(ontology, OWL.versionIRI, lambda o:
                              isinstance(o, URIRef) and is_absolute_iri(str(o)))
    if explicit_version is not None:
        metadata["versionIRI"] = str(explicit_version)
    for column, predicate in (("createdBy", DCTERMS.creator), ("contributedBy", DCTERMS.contributor)):
        for obj in sorted(graph.objects(ontology, predicate), key=str):
            if isinstance(obj, URIRef) and is_absolute_iri(str(obj)) and ";" not in str(obj):
                metadata[column].append(str(obj))
                take(ontology, predicate, obj)
            elif (cell_literal(obj) and ";" not in str(obj) and not is_absolute_iri(str(obj))
                  and not (str(obj).startswith("<") and str(obj).endswith(">")
                           and is_absolute_iri(str(obj)[1:-1]))
                  and not obj.language and obj.datatype in (None, XSD.string)):
                metadata[column].append(str(obj))
                take(ontology, predicate, obj)
    created = single(ontology, DCTERMS.created, lambda o: isinstance(o, Literal) and
                     o.datatype == XSD.date and not o.language and
                     re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(o)) is not None and
                     _valid_iso_date(str(o)))
    if created is not None:
        metadata["createdOn"] = str(created)
    license_value = single(ontology, DCTERMS.license, lambda o:
                           isinstance(o, URIRef) and is_absolute_iri(str(o)) or
                           cell_literal(o) and not is_absolute_iri(str(o))
                           and not o.language and o.datatype in (None, XSD.string))
    if license_value is not None:
        metadata["license"] = str(license_value)
    for obj in sorted(graph.objects(ontology, RDFS.seeAlso), key=str):
        if isinstance(obj, URIRef):
            metadata["seeAlso"].append(identifier(obj))
            take(ontology, RDFS.seeAlso, obj)
    import_prefixes: set[str] = set()
    for obj in sorted(graph.objects(ontology, OWL.imports), key=str):
        if isinstance(obj, URIRef) and is_absolute_iri(str(obj)) and ";" not in str(obj):
            prefix = next((p for p, iri in bindings.items() if iri == str(obj) and p != onto_prefix
                           and p not in BUILTIN_NS), "")
            metadata["importsOnto"].append(str(obj))
            if prefix:
                import_prefixes.add(prefix)
            take(ontology, OWL.imports, obj)

    project = {"format": "simple-ontology/1", "metadata": metadata,
               "classes": [], "object_properties": [], "data_properties": [],
               "annotation_properties": [], "datatypes": [], "restrictions": [],
               "node_shapes": [], "property_shapes": []}
    kinds = (("classes", OWL.Class), ("object_properties", OWL.ObjectProperty),
             ("data_properties", OWL.DatatypeProperty),
             ("annotation_properties", OWL.AnnotationProperty),
             ("datatypes", RDFS.Datatype))
    members = {sheet: sorted({s for s in graph.subjects(RDF.type, kind) if isinstance(s, URIRef)},
                             key=lambda s: identifier(s)) for sheet, kind in kinds}
    for sheet, kind in kinds:
        for subject in members[sheet]:
            row = {column: "" for column in SINGLE_COLUMNS[sheet]}
            row.update({column: [] for column in MULTI_COLUMNS[sheet] if column not in LEGACY_COLUMNS})
            row["id"] = identifier(subject)
            take(subject, RDF.type, kind)
            for name, predicate in ANNOTATION_COLUMNS.items():
                grouped = {}
                for obj in graph.objects(subject, predicate):
                    if cell_literal(obj) and obj.datatype in (None, XSD.string, RDF.langString):
                        if obj.language is None or LANG_RE.fullmatch(obj.language):
                            grouped.setdefault(obj.language, []).append(obj)
                for lang, values in grouped.items():
                    column = name + ("_" + lang if lang else "")
                    if name in ANNOTATION_MULTI:
                        row[column] = sorted(str(obj) for obj in values)
                        for obj in values:
                            take(subject, predicate, obj)
                    else:
                        obj = sorted(values, key=str)[0]
                        row[column] = str(obj)
                        take(subject, predicate, obj)
            row["seeAlso"] = []
            for obj in sorted(graph.objects(subject, RDFS.seeAlso), key=str):
                if isinstance(obj, URIRef):
                    row["seeAlso"].append(identifier(obj))
                    take(subject, RDFS.seeAlso, obj)
            row["deprecated"] = ""
            if (subject, OWL.deprecated, Literal(True)) in graph:
                row["deprecated"] = "true"
                take(subject, OWL.deprecated, Literal(True))
            row["annotations"] = []
            project[sheet].append(row)

    def named_values(subject, predicate) -> list[str]:
        values = []
        for obj in sorted(graph.objects(subject, predicate), key=str):
            if isinstance(obj, URIRef):
                values.append(identifier(obj))
                take(subject, predicate, obj)
        return values

    def parse_union(node, kinds=(OWL.Class,)) -> tuple[list[URIRef], set[tuple]] | None:
        """Return the members and triples of a simple named union, without consuming them."""
        if not isinstance(node, BNode):
            return None
        heads = list(graph.objects(node, OWL.unionOf))
        types = list(graph.objects(node, RDF.type))
        if len(list(graph.subject_predicates(node))) != 1 or \
                len(heads) != 1 or not isinstance(heads[0], BNode) or len(types) != 1 or types[0] not in kinds or \
                set(graph.predicate_objects(node)) != {(RDF.type, types[0]), (OWL.unionOf, heads[0])}:
            return None
        head = heads[0]
        current = head
        seen = set()
        values = []
        triples = []
        while current != RDF.nil:
            if not isinstance(current, BNode) or current in seen:
                return None
            seen.add(current)
            first = list(graph.objects(current, RDF.first))
            rest = list(graph.objects(current, RDF.rest))
            if len(first) != 1 or len(rest) != 1 or not isinstance(first[0], URIRef) or \
                    set(graph.predicate_objects(current)) != {(RDF.first, first[0]), (RDF.rest, rest[0])}:
                return None
            values.append(first[0])
            triples.extend(((current, RDF.first, first[0]), (current, RDF.rest, rest[0])))
            current = rest[0]
        if len(values) < 2:
            return None
        triples.extend(((node, RDF.type, types[0]), (node, OWL.unionOf, head)))
        return values, set(triples)

    def filler_values(node, kinds=(OWL.Class, RDFS.Datatype)) -> tuple[list[URIRef], set[tuple]] | None:
        """A named filler as one value, or a simple union as its members."""
        return ([node], set()) if isinstance(node, URIRef) else parse_union(node, kinds)

    def domains(row, subject, predicate, column, kind=OWL.Class):
        values = []
        mode = ""
        objects = list(graph.objects(subject, predicate))
        for obj in sorted(objects, key=str):
            if isinstance(obj, URIRef):
                values.append(identifier(obj))
                take(subject, predicate, obj)
            elif isinstance(obj, BNode) and len(objects) == 1:
                union = parse_union(obj, (kind,))
                if union is not None:
                    values.extend(identifier(item) for item in union[0])
                    mode = "union"
                    consumed.update(union[1])
                    take(subject, predicate, obj)
        row[column] = values
        row[f"{column.removesuffix('_datatype')}_mode"] = mode

    term_kinds = {term: sheet for sheet, _ in kinds for term in members[sheet]}
    for subject, row in zip(members["classes"], project["classes"], strict=True):
        row["parent"] = named_values(subject, RDFS.subClassOf)
        row["disjointWith"] = named_values(subject, OWL.disjointWith)
        row["equivalentTo"] = named_values(subject, OWL.equivalentClass)
        definitions = set()
        edges = list(graph.triples((subject, OWL.equivalentClass, None)))
        edges.extend(graph.triples((None, OWL.equivalentClass, subject)))
        for edge in edges:
            node = edge[2] if edge[0] == subject else edge[0]
            if isinstance(node, BNode):
                definition = _read_class_expression(graph, node, term_kinds, identifier)
                if definition is not None:
                    expression, triples = definition
                    definitions.add(expression)
                    consumed.update(triples)
                    consumed.add(edge)
        row[CLASS_EXPRESSION_COLUMN] = union_cell(sorted(definitions))

    for subject, row in zip(members["annotation_properties"], project["annotation_properties"], strict=True):
        row["parent"] = named_values(subject, RDFS.subPropertyOf)

    characteristic_iris = {kind: getattr(OWL, kind.removeprefix("owl:"))
                           for kind in OBJECT_CHARACTERISTICS}
    for sheet in ("object_properties", "data_properties"):
        for subject, row in zip(members[sheet], project[sheet], strict=True):
            allowed = OBJECT_CHARACTERISTICS if sheet == "object_properties" else DATA_CHARACTERISTICS
            for characteristic in allowed:
                iri = characteristic_iris[characteristic]
                if (subject, RDF.type, iri) in graph:
                    row["characteristics"].append(characteristic)
                    take(subject, RDF.type, iri)
            domains(row, subject, RDFS.domain, "domain")
            row["parent"] = named_values(subject, RDFS.subPropertyOf)
            row["equivalentTo"] = named_values(subject, OWL.equivalentProperty)
            row["disjointWith"] = named_values(subject, OWL.propertyDisjointWith)
            if sheet == "object_properties":
                domains(row, subject, RDFS.range, "range")
                inverse = single(subject, OWL.inverseOf, lambda o: isinstance(o, URIRef))
                if inverse is not None:
                    row["inverseOf"] = identifier(inverse)
                for head in sorted(graph.objects(subject, OWL.propertyChainAxiom), key=str):
                    current, seen, links, triples = head, set(), [], []
                    while current != RDF.nil and isinstance(current, BNode) and current not in seen:
                        seen.add(current)
                        first, rest = list(graph.objects(current, RDF.first)), list(graph.objects(current, RDF.rest))
                        if len(first) != 1 or len(rest) != 1 or not isinstance(first[0], URIRef) or \
                                set(graph.predicate_objects(current)) != {(RDF.first, first[0]), (RDF.rest, rest[0])}:
                            break
                        links.append(first[0])
                        triples.extend(((current, RDF.first, first[0]), (current, RDF.rest, rest[0])))
                        current = rest[0]
                    if current == RDF.nil and len(links) >= 2:
                        row["chains"].append(" o ".join(identifier(link) for link in links))
                        consumed.update(triples)
                        take(subject, OWL.propertyChainAxiom, head)
            else:
                domains(row, subject, RDFS.range, "range_datatype", RDFS.Datatype)
                row["range_datatype"] = union_cell(row["range_datatype"])

    local_annotation_properties = set(members["annotation_properties"])
    non_annotation_properties = (set(members["object_properties"]) |
                                 set(members["data_properties"]) |
                                 set(members["classes"]) | set(members["datatypes"]))
    structural = {RDF.type, RDFS.subClassOf, RDFS.subPropertyOf, RDFS.domain, RDFS.range,
                  OWL.disjointWith, OWL.equivalentClass, OWL.equivalentProperty,
                  OWL.propertyDisjointWith, OWL.inverseOf, OWL.propertyChainAxiom,
                  OWL.versionIRI}
    def annotation_spelling(obj):
        if isinstance(obj, URIRef):
            return identifier(obj)
        if not isinstance(obj, Literal):
            return None
        if obj.language:
            if not LANG_RE.fullmatch(obj.language):
                return None
            return json.dumps(str(obj), ensure_ascii=False) + "@" + obj.language
        if obj.datatype in (None, XSD.string):
            return json.dumps(str(obj), ensure_ascii=False)
        if obj.datatype in (XSD.boolean, XSD.integer, XSD.decimal):
            candidate = str(obj)
            try:
                if _annotation_value(candidate, {}) == obj:
                    return candidate
            except ValueError:
                pass
        return json.dumps(str(obj), ensure_ascii=False) + "^^" + identifier(obj.datatype)

    import_shapes(graph, project, members, identifier, take, single, cell_literal, annotation_spelling,
                  {prefix: Namespace(iri) for prefix, iri in bindings.items()}, consumed)

    annotation_rows = [(ontology, metadata)] + [
        (subject, row) for sheet, _ in kinds
        for subject, row in zip(members[sheet], project[sheet], strict=True)]
    for subject, row in annotation_rows:
        for predicate, obj in sorted(graph.predicate_objects(subject), key=lambda pair: (str(pair[0]), str(pair[1]))):
            if ((subject, predicate, obj) in consumed or predicate in structural or
                    not isinstance(predicate, URIRef) or predicate in non_annotation_properties):
                continue
            known = (predicate in local_annotation_properties or
                     any(str(predicate).startswith(str(namespace)) for namespace in (RDFS, SKOS, DCTERMS)) or
                     predicate in (OWL.versionInfo, OWL.priorVersion, OWL.backwardCompatibleWith,
                                   OWL.incompatibleWith) or
                     not any(str(predicate).startswith(str(namespace)) for namespace in (RDF, RDFS, OWL, XSD, SH)))
            if not known:
                continue
            spelling = annotation_spelling(obj)
            if spelling is not None:
                row["annotations"].append(f"{identifier(predicate)}={spelling}")
                take(subject, predicate, obj)

    qualified = {OWL.minQualifiedCardinality: "owl:minCardinality",
                 OWL.maxQualifiedCardinality: "owl:maxCardinality",
                 OWL.qualifiedCardinality: "owl:cardinality"}
    predicates = {**{v: k for k, v in VALUE_RESTRICTIONS.items()},
                  **{v: k for k, v in CARDINALITY_RESTRICTIONS.items()}, **qualified}
    class_subjects = set(members["classes"])
    for cls in sorted(class_subjects, key=lambda s: identifier(s)):
        for node in graph.objects(cls, RDFS.subClassOf):
            if not isinstance(node, BNode) or (node, RDF.type, OWL.Restriction) not in graph or \
                    len(list(graph.subject_predicates(node))) != 1:
                continue
            props = list(graph.objects(node, OWL.onProperty))
            constraints = [(p, o) for p, o in graph.predicate_objects(node) if p in predicates]
            on_class = list(graph.objects(node, OWL.onClass))
            on_data = list(graph.objects(node, OWL.onDataRange))
            if len(props) != 1 or not isinstance(props[0], URIRef) or len(constraints) != 1 or \
                    len(on_class) > 1 or len(on_data) > 1 or (on_class and on_data):
                continue
            pred, filler = constraints[0]
            if pred in qualified:
                if not (on_class or on_data) or not isinstance(filler, Literal) or \
                        filler.datatype != XSD.nonNegativeInteger:
                    continue
            elif on_class or on_data:
                continue
            if pred in (*CARDINALITY_RESTRICTIONS.values(), *qualified):
                value = str(filler)
                try:
                    if _parse_cardinality(value) != filler:
                        continue
                except ValueError:
                    continue
                parsed = ([], set())
            elif pred == OWL.hasValue and isinstance(filler, Literal):
                value = _import_has_value(filler)
                if value is None:
                    continue
                parsed = ([], set())
            elif pred == OWL.hasValue:
                parsed = ([filler], set()) if isinstance(filler, URIRef) else None
            else:
                parsed = filler_values(filler)
            parsed_class = filler_values(on_class[0], (OWL.Class,)) if on_class else ([], set())
            parsed_data = filler_values(on_data[0], (RDFS.Datatype,)) if on_data else ([], set())
            if parsed is None or parsed_class is None or parsed_data is None:
                continue
            if parsed[0]:
                value = union_cell([identifier(item) for item in parsed[0]])
            expected = {(RDF.type, OWL.Restriction), (OWL.onProperty, props[0]), (pred, filler)}
            if on_class:
                expected.add((OWL.onClass, on_class[0]))
            if on_data:
                expected.add((OWL.onDataRange, on_data[0]))
            if set(graph.predicate_objects(node)) != expected:
                continue
            project["restrictions"].append({
                "class_id": identifier(cls), "property": identifier(props[0]),
                "constraint": predicates[pred], "value": value,
                "onClass": union_cell([identifier(item) for item in parsed_class[0]]),
                "onDataRange": union_cell([identifier(item) for item in parsed_data[0]]),
            })
            take(cls, RDFS.subClassOf, node)
            consumed.update((node, p, o) for p, o in expected)
            consumed.update(parsed[1] | parsed_class[1] | parsed_data[1])
    project["restrictions"].sort(key=lambda row: tuple(str(row[column]) for column in RESTRICTION_COLUMNS))
    metadata["prefixes"] = [f"{prefix}={bindings[prefix]}" for prefix in
                            sorted(used_prefixes | import_prefixes | ({onto_prefix} if onto_prefix else set()))
                            if prefix not in BUILTIN_NS]
    if consumed_out is not None:
        consumed_out.update(consumed & set(graph))
        return project
    remaining = sorted(set(graph) - consumed, key=lambda triple: tuple(str(item) for item in triple))
    if remaining:
        notices = [f"not imported: {s.n3()} {p.n3()} {o.n3()}" for s, p, o in remaining]
        notices.append(f"not imported: {len(remaining)} triple(s) total")
        if warnings is None:
            for notice in notices:
                print(f"warning: {notice}", file=sys.stderr)
        else:
            warnings.extend(notices)
    return project


# ---- Mixed RDF: ontology, shapes and instance data in one graph (#24) -------

_SHAPE_TYPES = (SH.NodeShape, SH.PropertyShape)
_VOCABULARIES = tuple(str(namespace) for namespace in (RDF, RDFS, OWL, XSD, SH))
# Types and predicates from those vocabularies that describe an individual.
_INSTANCE_TYPES = {OWL.NamedIndividual, OWL.Thing}
_INSTANCE_PREDICATES = {RDF.type, RDF.value, RDF.first, RDF.rest, RDFS.label, RDFS.comment,
                        RDFS.seeAlso, RDFS.isDefinedBy, OWL.sameAs, OWL.differentFrom}


def _vocabulary(term) -> bool:
    return isinstance(term, URIRef) and str(term).startswith(_VOCABULARIES)


def _triple_key(triple) -> tuple[str, ...]:
    return tuple(str(item) for item in triple)


def _with_blank_closure(graph: Graph, triples: set) -> set:
    """``triples`` and every statement about the blank nodes they reach as objects."""
    found, todo, seen = set(triples), [o for _, _, o in triples if isinstance(o, BNode)], set()
    while todo:
        node = todo.pop()
        if node in seen:
            continue
        seen.add(node)
        for predicate, obj in graph.predicate_objects(node):
            found.add((node, predicate, obj))
            if isinstance(obj, BNode):
                todo.append(obj)
    return found


def shape_triples(graph: Graph) -> set:
    """The SHACL shapes of a graph: each shape's type and SHACL statements, with their blank nodes.

    A node shape may share its IRI with a class; its other statements stay with the class.
    """
    shapes = set(graph.objects(None, SH.property))
    for shape_type in _SHAPE_TYPES:
        shapes.update(graph.subjects(RDF.type, shape_type))
    own = {(s, p, o) for s in shapes for p, o in graph.predicate_objects(s)
           if (o in _SHAPE_TYPES if p == RDF.type else str(p).startswith(str(SH)))}
    return _with_blank_closure(graph, own)


def split_shapes(graph: Graph) -> tuple[Graph, Graph]:
    """Split a built project graph into its ontology and its SHACL shapes."""
    shapes = shape_triples(graph)
    ontology, shacl = Graph(), Graph()
    for prefix, namespace in graph.namespaces():
        ontology.bind(prefix, namespace, override=True, replace=True)
        shacl.bind(prefix, namespace, override=True, replace=True)
    for triple in graph:
        (shacl if triple in shapes else ontology).add(triple)
    return ontology, shacl


def _instance_triples(graph: Graph, remaining: set) -> set:
    """The statements in ``remaining`` that describe individuals.

    A subject typed with an RDF, RDFS, OWL or SHACL class other than owl:NamedIndividual
    is schema. A blank node belongs to the instance data when it is not schema and every
    statement that refers to it does.
    """
    schema = {s for s, o in graph.subject_objects(RDF.type) if _vocabulary(o) and o not in _INSTANCE_TYPES}

    def describes(triple) -> bool:
        subject, predicate, _ = triple
        return (triple in remaining and subject not in schema and
                (not _vocabulary(predicate) or predicate in _INSTANCE_PREDICATES))

    found = {t for t in remaining if isinstance(t[0], URIRef) and describes(t)}
    pending = {s for s, _, _ in remaining if isinstance(s, BNode) and s not in schema}
    queue = [node for node in pending if next(graph.subjects(None, node), None) is None]
    queue += [o for _, _, o in found if isinstance(o, BNode)]
    while queue:
        node = queue.pop()
        if node not in pending or not all(t in found for t in graph.triples((None, None, node))):
            continue
        pending.discard(node)
        own = set(graph.triples((node, None, None)))
        if all(describes(t) for t in own):
            found |= own
            queue.extend(o for _, _, o in own if isinstance(o, BNode))
    return found


def _export_loss(consumed: set, project: dict) -> list:
    """Imported statements that the project does not write back, blank nodes compared by shape."""
    def key(triple):
        return tuple("_:" if isinstance(item, BNode) else item for item in triple)

    available: dict = {}
    for triple in build_from_rows(project):
        available[key(triple)] = available.get(key(triple), 0) + 1
    lost = []
    for triple in sorted(consumed, key=_triple_key):
        if available.get(key(triple)):
            available[key(triple)] -= 1
        else:
            lost.append(triple)
    return lost


def split_mixed_graph(graph: Graph) -> dict:
    """Assign every statement of an RDF graph to one part, or to none.

    Returns the project (ontology and shapes), and the statement sets ``ontology``,
    ``shapes`` and ``instances`` (written to a dataset), ``unassigned`` (not imported)
    and ``loss`` (imported, but not written back by the project's export).
    """
    consumed: set = set()
    warnings: list[str] = []
    project = import_graph(graph, warnings, consumed_out=consumed)
    shapes = shape_triples(graph) & consumed
    remaining = set(graph) - consumed
    instances = _instance_triples(graph, remaining)
    return {"project": project, "warnings": warnings, "ontology": consumed - shapes, "shapes": shapes,
            "instances": instances, "unassigned": remaining - instances,
            "loss": _export_loss(consumed, project)}


def subgraph(graph: Graph, triples) -> Graph:
    """A graph of ``triples`` with the namespace bindings of ``graph``."""
    part = Graph()
    for prefix, namespace in graph.namespaces():
        part.bind(prefix, namespace, override=True, replace=True)
    for triple in triples:
        part.add(triple)
    return part


# ---- Local imports: XML catalogs and imported terms (docs/imports.md) -------

CATALOG_NS = "urn:oasis:names:tc:entity:xmlns:xml:catalog"
XML_BASE = "{http://www.w3.org/XML/1998/namespace}base"
CATALOG_ID = "simple-ontology-generator"
MAX_IMPORT_DEPTH = 5


def _local_path(reference: str, base: Path | None) -> Path | None:
    """Resolve a catalog URI reference (file: URL or relative path) to a local path.

    Returns None when it does not name a local file: another scheme such as
    http:, or a relative path under a base that is not local.
    """
    if reference.lower().startswith("file:"):
        parsed = urllib.parse.urlsplit(reference)
        location = urllib.request.url2pathname(parsed.path)
        # file:////wsl.localhost/... and similar UNC forms keep their host part.
        return Path(f"//{parsed.netloc}{location}" if parsed.netloc else location)
    if re.match(r"[A-Za-z][A-Za-z0-9+.-]+:", reference):
        return None  # http:, urn:, ... (a single letter is a Windows drive)
    path = Path(urllib.parse.unquote(reference))
    if path.is_absolute():
        return path
    return base / path if base is not None else None


def _catalog_reference(local: Path, base: Path | None) -> str:
    """The <uri> value for a local file: relative to base when it is local, else a file: URL."""
    if base is None:
        return local.resolve().as_uri()
    try:
        relative = Path(os.path.relpath(local.resolve(), base.resolve())).as_posix()
    except ValueError:  # another Windows drive
        return local.resolve().as_uri()
    return urllib.parse.quote(relative)


def _parse_catalog(path: Path) -> ET.ElementTree:
    """Parse an XML catalog, keeping comments and refusing DTDs and entities."""
    text = Path(path).read_text(encoding="utf-8")
    if re.search(r"<!(DOCTYPE|ENTITY)", text, re.IGNORECASE):
        raise ValueError(f"{path}: DOCTYPE and ENTITY declarations are not allowed in catalogs")
    parser = ET.XMLParser(target=ET.TreeBuilder(insert_comments=True))
    try:
        return ET.ElementTree(ET.fromstring(text, parser=parser))
    except ET.ParseError as e:
        raise ValueError(f"{path}: not a valid XML catalog: {e}") from e


def _with_base(element: ET.Element, base: Path | None) -> Path | None:
    """The base directory inside element: its xml:base resolved against base."""
    return _local_path(element.get(XML_BASE), base) if element.get(XML_BASE) else base


def _catalog_entries(root: ET.Element, catalog_dir: Path, source: Path, warnings: list[str]):
    """Yield (uri element, ontology IRI, local path, base) for every <uri> under root.

    local is None when the entry does not point to a local file. base is the
    directory the element's own xml:base or uri resolves against (None when
    an xml:base above it is not local).
    """
    def walk(element: ET.Element, base: Path | None):
        base = _with_base(element, base)
        for child in element:
            if not isinstance(child.tag, str):
                continue  # comments
            tag = child.tag.rsplit("}", 1)[-1]
            if tag == "uri" and child.get("name") and child.get("uri"):
                yield child, child.get("name"), _local_path(child.get("uri"), _with_base(child, base)), base
            elif tag == "group":
                if not any(isinstance(c.tag, str) and c.tag.rsplit("}", 1)[-1] == "uri" for c in child.iter()):
                    warnings.append(f"{source}: folder repository group {child.get('id', '')!r} is not resolved; "
                                    "add explicit <uri> entries or use --import-map")
                yield from walk(child, base)
    yield from walk(root, catalog_dir)


def read_catalog(path: Path) -> tuple[dict[str, Path], list[str]]:
    """Read IRI -> local file mappings from an OASIS XML catalog."""
    path = Path(path)
    warnings: list[str] = []
    tree = _parse_catalog(path)
    mapping: dict[str, Path] = {}
    for element, iri, local, _ in _catalog_entries(tree.getroot(), path.parent, path, warnings):
        if local is None:
            warnings.append(f"{path}: {iri} maps to {element.get('uri')!r}, which is not a local file; ignored")
        else:
            mapping.setdefault(iri, local)
    return mapping, warnings


def parse_import_map(entries: list[str]) -> dict[str, Path]:
    """Parse repeated KEY=PATH options (KEY: an import IRI or its prefix)."""
    result: dict[str, Path] = {}
    for entry in entries or []:
        if "=" not in entry:
            raise ValueError(f"--import-map: expected KEY=PATH, got {entry!r}")
        key, value = entry.rsplit("=", 1)
        if not key.strip() or not value.strip():
            raise ValueError(f"--import-map: expected KEY=PATH, got {entry!r}")
        result[key.strip()] = Path(value.strip())
    return result


def _ontology_iris(graph: Graph) -> set[str]:
    """IRIs a file answers to: its owl:Ontology IRIs and their version IRIs."""
    iris = set()
    for onto in graph.subjects(RDF.type, OWL.Ontology):
        if isinstance(onto, URIRef):
            iris.add(str(onto))
            iris.update(str(v) for v in graph.objects(onto, OWL.versionIRI) if isinstance(v, URIRef))
    return iris


class ImportResolver:
    """Map imported ontology IRIs to local files: --import-map > --catalog > existing catalog."""

    def __init__(self, import_map: dict[str, Path] | None = None, catalogs: list[Path] | None = None,
                 existing: Path | None = None):
        self.import_map = dict(import_map or {})
        self.warnings: list[str] = []
        self.catalog_map: dict[str, Path] = {}
        for catalog in catalogs or []:
            mapping, warns = read_catalog(catalog)
            self.warnings.extend(warns)
            for iri, local in mapping.items():
                self.catalog_map.setdefault(iri, local)
        self.existing_map: dict[str, Path] = {}
        if existing is not None and Path(existing).exists():
            mapping, warns = read_catalog(existing)
            self.warnings.extend(warns)
            self.existing_map = mapping

    def resolve(self, iri: str, prefix: str = "") -> tuple[Path | None, str]:
        """Return (local path, source) where source is import-map, catalog, existing or ''."""
        for key in (iri, prefix):
            if key and key in self.import_map:
                return self.import_map[key], "import-map"
        if iri in self.catalog_map:
            return self.catalog_map[iri], "catalog"
        if iri in self.existing_map:
            return self.existing_map[iri], "existing"
        return None, ""


def _imports_of(graph: Graph) -> list[tuple[str, str]]:
    """(prefix, IRI) for every owl:imports of the graph's ontology."""
    bound = {str(ns): prefix for prefix, ns in graph.namespaces() if prefix}
    out = []
    for onto in graph.subjects(RDF.type, OWL.Ontology):
        for target in sorted(graph.objects(onto, OWL.imports), key=str):
            if isinstance(target, URIRef):
                out.append((bound.get(str(target), ""), str(target)))
    return out


def declaration_warnings(iri: str, local: Path, graph: Graph | None = None) -> list[str]:
    """Warn when the file mapped to an import does not declare that ontology IRI."""
    try:
        declared = _ontology_iris(graph if graph is not None else load_rdf(local))
    except ValueError as e:
        return [f"imports {iri}: could not read {local}: {e}"]
    if iri in declared:
        return []
    other = ", ".join(sorted(declared)) or "no owl:Ontology"
    return [f"imports {iri}: {local} declares owl:Ontology {other}, not {iri}"]


def write_catalog(graph: Graph, output_path: Path, resolver: ImportResolver,
                  warnings: list[str]) -> Path | None:
    """Write or merge catalog-v001.xml next to output_path; return its path if written."""
    imports = _imports_of(graph)
    if not imports:
        return None
    catalog_path = Path(output_path).parent / "catalog-v001.xml"
    catalog_dir = catalog_path.parent.resolve()
    if catalog_path.exists():
        tree = _parse_catalog(catalog_path)
    else:
        tree = ET.ElementTree(ET.Element(f"{{{CATALOG_NS}}}catalog", {"prefer": "public"}))
    root = tree.getroot()
    existing = {iri: (element, local, base) for element, iri, local, base in
                _catalog_entries(root, catalog_dir, catalog_path, [])}
    changed = False
    for prefix, iri in imports:
        local, source = resolver.resolve(iri, prefix)
        if local is None:
            warnings.append(f"imports {iri}: no import map entry; tools will try to download it")
            continue
        if not local.exists():
            # Still written, so the catalog works once the file is created.
            warnings.append(f"imports {iri}: mapped file {local} does not exist")
        else:
            warnings.extend(declaration_warnings(iri, local))
        if iri not in existing:
            reference = _catalog_reference(local, _with_base(root, catalog_dir))
            ET.SubElement(root, f"{{{CATALOG_NS}}}uri", {"id": CATALOG_ID, "name": iri, "uri": reference})
            changed = True
        else:
            element, current, base = existing[iri]
            if source == "import-map" and (current is None or current.resolve() != local.resolve()):
                reference = _catalog_reference(local, base)
                warnings.append(f"imports {iri}: catalog entry {element.get('uri')!r} updated to {reference!r}")
                element.set("uri", reference)
                element.attrib.pop(XML_BASE, None)
                changed = True
    if not changed:
        return None
    ET.register_namespace("", CATALOG_NS)
    ET.indent(tree, space="    ")
    data = ('<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n'
            + ET.tostring(root, encoding="unicode") + "\n")
    _write_atomic(data, catalog_path, force=True)
    return catalog_path


# Parsed imported files, keyed by resolved path: (mtime, graph).
_IMPORT_CACHE: dict[Path, tuple[float, Graph]] = {}


def _cached_rdf(path: Path) -> Graph:
    resolved = Path(path).resolve()
    mtime = resolved.stat().st_mtime
    cached = _IMPORT_CACHE.get(resolved)
    if cached and cached[0] == mtime:
        return cached[1]
    graph = load_rdf(resolved)
    _IMPORT_CACHE[resolved] = (mtime, graph)
    return graph


def _project_prefixes(metadata: dict) -> tuple[dict[str, str], list[tuple[str, str]]]:
    """The project's prefixes and its (prefix, IRI) imports, read leniently from metadata."""
    prefixes = {prefix: str(namespace) for prefix, namespace in BUILTIN_NS.items()}
    imports: list[tuple[str, str]] = []
    if not isinstance(metadata, dict):
        return prefixes, imports
    onto, prefix = text(metadata.get("ontoIRI")), text(metadata.get("prefix"))
    if prefix and onto:
        prefixes.setdefault(prefix, derived_namespace(onto))
    for column in ("externalPrefixes", "prefixes"):
        for entry in split_multi(metadata.get(column)):
            if "=" in entry:
                key, value = parse_prefix_entry(entry, column)
                prefixes.setdefault(key, value)
    for entry in split_multi(metadata.get("importsOnto")):
        if "=" in entry and not is_absolute_iri(entry):
            key, value = parse_prefix_entry(entry, "importsOnto")
            prefixes.setdefault(key, value)
            imports.append((key, value))
        else:
            imports.append(("", entry))
    default = text(metadata.get("defaultPrefix"))
    if default and onto:
        prefixes.setdefault(default, derived_namespace(onto))
    return prefixes, imports


def imported_terms(project: dict, resolver: ImportResolver) -> list[dict]:
    """Describe the project's imports and their terms for the editor (/api/imports)."""
    if not isinstance(project, dict):
        raise ValueError("JSON project must be an object")
    prefixes, imports = _project_prefixes(project.get("metadata") or {})
    by_iri = {iri: prefix for prefix, iri in prefixes.items()}

    def curie(node) -> str:
        value = str(node)
        best = max(((len(ns), p) for p, ns in prefixes.items() if value.startswith(ns) and value != ns),
                   default=None)
        return f"{best[1]}:{value[best[0]:]}" if best else value

    kinds = (("class", OWL.Class, RDFS.subClassOf), ("op", OWL.ObjectProperty, RDFS.subPropertyOf),
             ("dp", OWL.DatatypeProperty, RDFS.subPropertyOf), ("ap", OWL.AnnotationProperty, RDFS.subPropertyOf),
             ("datatype", RDFS.Datatype, None), ("individual", OWL.NamedIndividual, None),
             ("other", None, None))  # any other typed IRI, e.g. an individual typed only by its class
    queue = [(prefix, iri, None, 1) for prefix, iri in imports]
    seen: set[str] = set()
    entries = []
    while queue:
        prefix, iri, via, depth = queue.pop(0)
        if iri in seen:
            continue
        seen.add(iri)
        entry = {"iri": iri, "prefix": prefix or by_iri.get(iri, ""), "status": "unmapped", "source": None,
                 "via": via, "message": "", "terms": []}
        entries.append(entry)
        local, _ = resolver.resolve(iri, entry["prefix"])
        if local is None:
            entry["message"] = f"no import map entry; start the server with --import-map {entry['prefix'] or iri}=PATH"
            continue
        try:  # show paths under the working directory relative to it, e.g. ontologies/core.ttl
            entry["source"] = local.resolve().relative_to(Path.cwd().resolve()).as_posix()
        except ValueError:
            entry["source"] = local.as_posix()
        try:
            if not local.exists():
                raise ValueError(f"mapped file {local} does not exist")
            graph = _cached_rdf(local)
        except (ValueError, OSError) as e:
            entry["status"], entry["message"] = "error", str(e)
            continue
        entry["status"] = "loaded"
        entry["message"] = "; ".join(declaration_warnings(iri, local, graph))
        listed: set[URIRef] = set(graph.subjects(RDF.type, OWL.Ontology))
        for kind, owl_type, parent_predicate in kinds:
            subjects = graph.subjects(RDF.type, owl_type) if owl_type is not None else \
                (s for s, _, _ in graph.triples((None, RDF.type, None)))
            for subject in subjects:
                if not isinstance(subject, URIRef) or subject in listed:
                    continue
                listed.add(subject)
                labels = [o for o in graph.objects(subject, RDFS.label) if isinstance(o, Literal)]
                label = next((o for o in labels if o.language == "en"), None) or \
                    next((o for o in labels if not o.language), None) or (labels[0] if labels else "")
                entry["terms"].append({
                    "id": curie(subject), "kind": kind, "label": str(label),
                    "parents": sorted(curie(o) for o in graph.objects(subject, parent_predicate)
                                      if isinstance(o, URIRef)) if parent_predicate else [],
                })
        entry["terms"].sort(key=lambda term: (term["kind"], term["id"]))
        if depth < MAX_IMPORT_DEPTH:
            for _, target in _imports_of(graph):
                if target not in seen:
                    queue.append((by_iri.get(target, ""), target, iri, depth + 1))
    return entries



def _file_mode(path: Path) -> int:
    """The permission bits for writing path: its current ones, else 0666 minus the umask."""
    try:
        return stat.S_IMODE(path.stat().st_mode)
    except FileNotFoundError:
        umask = os.umask(0)
        os.umask(umask)
        return 0o666 & ~umask


def _write_atomic(data: str, output_path: Path, force: bool) -> None:
    """Replace the output only after all validation and serialization succeeds."""
    if output_path.exists() and not force:
        raise FileExistsError(f"{output_path} already exists; use --force to overwrite")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=output_path.parent, prefix=f".{output_path.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            stream.write(data)
        # mkstemp creates the file as 0600; give it the mode a normal write would.
        os.chmod(tmp, _file_mode(output_path))
        os.replace(tmp, output_path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def write_json(sheets: dict, output_path: Path, force: bool = False,
               warnings: list[str] | None = None) -> None:
    """Write normalized project JSON atomically after graph validation."""
    build_from_rows(sheets, warnings)
    project = _normalized_project(sheets)
    data = json.dumps(project, ensure_ascii=False, indent=2) + "\n"
    _write_atomic(data, output_path, force)


class _OntologyTurtleSerializer(TurtleSerializer):
    """Keep deeply nested blank nodes in separate statements for the Turtle parser."""

    def p_squared(self, node, position: int, newline: bool = False) -> bool:
        # RDFLib's parser uses several Python stack frames per inlined blank node.
        return self.depth < 32 and super().p_squared(node, position, newline)


# A bare number or boolean in Turtle has a fixed datatype and grammar, and parsers
# such as RDFLib's read a bare 007 as 7. Only a form that reads back unchanged is
# written bare; every other form of these datatypes is quoted, with its datatype.
_BARE_LITERALS = {XSD.integer: re.compile(r"[+-]?[0-9]+"),
                  XSD.decimal: re.compile(r"[+-]?[0-9]*\.[0-9]+"),
                  XSD.double: re.compile(r"[+-]?(?:[0-9]+\.[0-9]*|\.?[0-9]+)[eE][+-]?[0-9]+"),
                  XSD.boolean: re.compile(r"true|false")}


class _LexicalTurtleSerializer(_OntologyTurtleSerializer):
    """Write every literal so that it reads back with the same lexical form and datatype."""

    def label(self, node, position):
        if isinstance(node, Literal) and node.datatype in _BARE_LITERALS and not (
                _BARE_LITERALS[node.datatype].fullmatch(str(node)) and
                str(Literal(str(node), datatype=node.datatype)) == str(node)):
            return node._literal_n3(use_plain=False,
                                    qname_callback=lambda dt: self.get_pname(dt, _GEN_QNAME_FOR_DT))
        return super().label(node, position)


def serialize_turtle(graph: Graph, *, lexical: bool = False) -> str:
    """Turtle for a graph; ``lexical`` keeps each literal's lexical form, as instance data needs."""
    stream = BytesIO()
    (_LexicalTurtleSerializer if lexical else _OntologyTurtleSerializer)(graph).serialize(stream)
    return stream.getvalue().decode("utf-8")


def write_graph(graph: Graph, output_path: Path, fmt: str, force: bool = False) -> int:
    """Serialize a graph, verify it parses back, then write it atomically.

    The target file is only replaced once the full output is known to be valid,
    so a failed run never leaves a truncated file behind.

    Args:
        graph (Graph): The graph to write.
        output_path (Path): The target file.
        fmt (str): The rdflib serialization format.
        force (bool): Overwrite the target if it already exists.

    Returns:
        int: The number of triples written.
    """
    # The standard built-in bindings are always in effect; the serializer declares the
    # prefixes the graph actually uses, built-ins included.
    for prefix, namespace in BUILTIN_NS.items():
        graph.bind(prefix, namespace)
    data = serialize_turtle(graph) if fmt in ("turtle", "ttl", "text/turtle") else graph.serialize(format=fmt)
    try:
        check = Graph().parse(data=data, format=fmt)
    except Exception as e:
        raise ValueError(f"serialized {fmt} output failed to parse back: {e}") from e
    if len(check) != len(graph):
        raise ValueError(f"serialized {fmt} output has {len(check)} triples, expected {len(graph)}")

    _write_atomic(data, output_path, force)
    return len(graph)


# ---- SHACL validation of instance data (--validate-data; /api/validate-shacl) ----

SEVERITY_ORDER = {"Violation": 0, "Warning": 1, "Info": 2}
# Exit status of the CLI when the data does not conform; the output file is still written.
EXIT_NOT_CONFORMING = 3


def validate_data(sheets: dict, data_graph: Graph, include_ontology: bool = True,
                  warnings: list[str] | None = None) -> dict:
    """Validate an instance data graph against the project's SHACL shapes with pySHACL.

    With include_ontology the ontology's own triples (the project without its
    shapes) join the data graph, so rdfs:subClassOf lets sh:targetClass reach
    instances of sub-classes. owl:imports are not followed. Returns conforms,
    counts by severity and every result, sorted, each naming the (sheet, row)
    of the shape it came from.
    """
    shape_nodes: dict = {}
    shapes = build_from_rows(sheets, warnings, shape_nodes=shape_nodes)
    if not shape_nodes:
        raise ValueError("The project has no SHACL shapes yet: add a node shape first")
    try:
        from pyshacl import validate
    except ImportError as error:
        raise RuntimeError("SHACL validation needs pySHACL: run the generator with `uv run`, "
                           "or `pip install pyshacl`") from error
    ontology = build_from_rows({**sheets, **{sheet: [] for sheet in SHAPE_SHEETS}}) if include_ontology else None
    conforms, report, _ = validate(
        data_graph, shacl_graph=shapes, ont_graph=ontology, inference="none", abort_on_first=False,
        meta_shacl=False, advanced=False, do_owl_imports=False)
    names = shapes.namespace_manager

    def show(term) -> str:
        if term is None:
            return ""
        if isinstance(term, URIRef):
            try:
                prefix, _, local = names.compute_qname(term, generate=False)
                return f"{prefix}:{local}" if prefix else str(term)
            except (KeyError, ValueError):
                return str(term)
        if isinstance(term, BNode):
            return "[blank node]"
        return term.n3(names)

    results = []
    for result in report.subjects(RDF.type, SH.ValidationResult):
        source = report.value(result, SH.sourceShape)
        located = shape_nodes.get(source)
        severity = report.value(result, SH.resultSeverity)
        component = show(report.value(result, SH.sourceConstraintComponent))
        messages = sorted(str(m) for m in report.objects(result, SH.resultMessage))
        results.append({
            "severity": str(severity).rsplit("#", 1)[-1] if severity else "Violation",
            "focusNode": show(report.value(result, SH.focusNode)),
            "path": show(report.value(result, SH.resultPath)),
            "value": show(report.value(result, SH.value)),
            "message": messages[0] if messages else "",
            "constraint": component.removeprefix("sh:").removesuffix("ConstraintComponent"),
            "shape": {"sheet": located[0], "row": located[1]} if located else None,
            "shapeId": show(source) if isinstance(source, URIRef) else "",
        })
    results.sort(key=lambda r: (SEVERITY_ORDER.get(r["severity"], 3), r["focusNode"], r["path"], r["constraint"]))
    counts = {name: sum(r["severity"] == name for r in results) for name in SEVERITY_ORDER}
    return {"conforms": bool(conforms), "results": results, "total": len(results), "counts": counts,
            "dataTriples": len(data_graph), "includeOntology": include_ontology}


# ---- Validation of a bound dataset against several rule sources (/api/validate-rules, issue #25) ----

def graph_from_statements(triples) -> Graph:
    """A data graph from [subject, predicate, object] lists, as the GUI keeps a dataset.

    Subjects and objects are IRIs or "_:label" blank nodes, whose labels are kept so
    that results can name the very node; a literal object is
    {"lexical", "datatype", "lang"}, kept exactly as written (no normalization).
    """
    if not isinstance(triples, list):
        raise ValueError("The dataset's triples must be a list")
    graph = Graph()

    def node(value, where: str):
        if not isinstance(value, str) or not value:
            raise ValueError(f"{where} must be an IRI or a blank node")
        if value.startswith("_:"):
            return BNode(value[2:])
        if not _is_valid_uri(value) or ":" not in value:
            raise ValueError(f"{where} is not a valid IRI: {value!r}")
        return URIRef(value)

    for number, triple in enumerate(triples, 1):
        if not isinstance(triple, list) or len(triple) != 3:
            raise ValueError(f"Triple {number} must be [subject, predicate, object]")
        subject, predicate, obj = triple
        s = node(subject, f"Triple {number}'s subject")
        p = node(predicate, f"Triple {number}'s predicate")
        if isinstance(p, BNode):
            raise ValueError(f"Triple {number}'s predicate must be an IRI")
        if isinstance(obj, dict):
            lexical, datatype, lang = obj.get("lexical"), obj.get("datatype") or None, obj.get("lang") or None
            if not isinstance(lexical, str):
                raise ValueError(f"Triple {number}'s literal has no lexical form")
            o = Literal(lexical, datatype=None if lang else (URIRef(datatype) if datatype else None),
                        lang=lang, normalize=False)
        else:
            o = node(obj, f"Triple {number}'s object")
        graph.add((s, p, o))
    return graph


def _path_key(shapes: Graph, path, depth: int = 0) -> str:
    """A SHACL property path written out, so that a blank-node path has a stable name."""
    if depth > 20:
        return "…"
    if isinstance(path, URIRef):
        return str(path)
    if path is None:
        return ""
    if (path, RDF.first, None) in shapes:
        return "(" + " / ".join(_path_key(shapes, p, depth + 1) for p in Collection(shapes, path)) + ")"
    for predicate, mark in ((SH.inversePath, "^{}"), (SH.zeroOrMorePath, "{}*"),
                            (SH.oneOrMorePath, "{}+"), (SH.zeroOrOnePath, "{}?")):
        inner = shapes.value(path, predicate)
        if inner is not None:
            return mark.format(_path_key(shapes, inner, depth + 1))
    alternatives = shapes.value(path, SH.alternativePath)
    if alternatives is not None:
        return "(" + " | ".join(_path_key(shapes, p, depth + 1) for p in Collection(shapes, alternatives)) + ")"
    return "[path]"


def shape_key(shapes: Graph, shape, depth: int = 0) -> str:
    """A shape's identity that survives parsing the same file again.

    An IRI is itself. A blank-node shape is named by the shape that lists it
    (sh:property, sh:node, sh:or ...) and its path, or else by its own statements.
    """
    if isinstance(shape, URIRef):
        return str(shape)
    if depth > 10:
        return "[shape]"
    path = _path_key(shapes, shapes.value(shape, SH.path))
    owners = sorted(shape_key(shapes, s, depth + 1) for s, p in shapes.subject_predicates(shape)
                    if p in (SH.property, SH.node, SH.qualifiedValueShape, SH["not"]))
    if owners:
        return f"{owners[0]} > {path or '[node]'}"
    own = sorted(f"{p} {o.n3()}" for p, o in shapes.predicate_objects(shape) if not isinstance(o, BNode))
    return "[" + "; ".join(own)[:300] + "]"


def run_rules(data_graph: Graph, shapes: Graph, ont_graph: Graph | None, source: str,
              shape_nodes: dict | None = None) -> tuple[bool, list[dict]]:
    """Run one shapes graph with pySHACL; every result names its source, shape and nodes."""
    try:
        from pyshacl import validate
    except ImportError as error:
        raise RuntimeError("SHACL validation needs pySHACL: run the generator with `uv run`, "
                           "or `pip install pyshacl`") from error
    conforms, report, _ = validate(
        data_graph, shacl_graph=shapes, ont_graph=ont_graph, inference="none", abort_on_first=False,
        meta_shacl=False, advanced=True, do_owl_imports=False)
    names = shapes.namespace_manager

    def ident(term) -> str:
        """The node as the GUI names it: an IRI, "_:label", or a literal in N-Triples form."""
        if term is None:
            return ""
        if isinstance(term, BNode):
            return f"_:{term}"
        return str(term) if isinstance(term, URIRef) else term.n3()

    def show(term) -> str:
        if term is None:
            return ""
        if isinstance(term, URIRef):
            try:
                prefix, _, local = names.compute_qname(term, generate=False)
                return f"{prefix}:{local}" if prefix else str(term)
            except (KeyError, ValueError):
                return str(term)
        if isinstance(term, BNode):
            return f"_:{term}"
        return term.n3(names)

    results = []
    for result in report.subjects(RDF.type, SH.ValidationResult):
        shape = report.value(result, SH.sourceShape)
        severity = report.value(result, SH.resultSeverity)
        component = show(report.value(result, SH.sourceConstraintComponent))
        messages = sorted(str(m) for m in report.objects(result, SH.resultMessage))
        focus, value = report.value(result, SH.focusNode), report.value(result, SH.value)
        path_node = report.value(result, SH.resultPath)
        located = (shape_nodes or {}).get(shape)
        entry = {
            "source": source,
            "severity": str(severity).rsplit("#", 1)[-1] if severity else "Violation",
            "focusNode": show(focus), "focusId": ident(focus),
            "path": show(path_node) if isinstance(path_node, URIRef) else _path_key(report, path_node),
            "value": show(value), "valueId": ident(value),
            "message": messages[0] if messages else "",
            "constraint": component.removeprefix("sh:").removesuffix("ConstraintComponent"),
            "shape": {"sheet": located[0], "row": located[1]} if located else None,
            "shapeId": show(shape) if isinstance(shape, URIRef) else "",
            "shapeKey": shape_key(shapes, shape),
        }
        # What makes two runs' results "the same": compared before and after an edit.
        entry["key"] = "\u0001".join((source, entry["shapeKey"], entry["focusId"], entry["path"],
                                       entry["constraint"], entry["valueId"]))
        results.append(entry)
    return bool(conforms), results


def validate_sources(sheets: dict, data_graph: Graph | None, rule_sets: list[dict],
                     include_ontology: bool = True, project_shapes: bool = True,
                     warnings: list[str] | None = None) -> dict:
    """Validate a data graph (or, without one, the ontology itself) against each rule source.

    The sources are the project's shapes (built from its rows) and each bound rule
    set, parsed from its original text. Each runs on its own, so a result names the
    shapes graph it came from, and a source that cannot run is reported as such: the
    check is then incomplete, never "conforms".
    """
    ontology = build_from_rows({**sheets, **{sheet: [] for sheet in SHAPE_SHEETS}})
    target = "dataset" if data_graph is not None else "ontology"
    if data_graph is None:
        data_graph, ont_graph = ontology, None
    else:
        ont_graph = ontology if include_ontology else None
    sources, results = [], []

    def run(source: dict, shapes: Graph, shape_nodes: dict | None = None) -> None:
        try:
            conforms, found = run_rules(data_graph, shapes, ont_graph, source["id"], shape_nodes)
        except RuntimeError:
            raise
        except Exception as exc:  # pySHACL failing on a rule is an incomplete check, not a server error
            sources.append({**source, "status": "error", "message": f"The rules could not run: {exc}"})
            return
        results.extend(found)
        counts = {name: sum(r["severity"] == name for r in found) for name in SEVERITY_ORDER}
        sources.append({**source, "status": "ok", "conforms": conforms, "total": len(found), "counts": counts,
                        "shapesTriples": len(shapes)})

    if project_shapes and any(sheets.get(sheet) for sheet in SHAPE_SHEETS):
        source = {"id": "project", "kind": "project", "name": "Project shapes"}
        shape_nodes: dict = {}
        try:
            shapes = build_from_rows(sheets, warnings, shape_nodes=shape_nodes)
        except ValueError as exc:
            sources.append({**source, "status": "error", "message": str(exc)})
        else:
            run(source, shapes, shape_nodes)
    for number, rule_set in enumerate(rule_sets or [], 1):
        if not isinstance(rule_set, dict):
            raise ValueError(f"Rule set {number} must be an object")
        source = {"id": str(rule_set.get("id") or f"rules-{number}"), "kind": "external",
                  "name": str(rule_set.get("name") or f"rules {number}")}
        text, fmt_name = rule_set.get("text"), str(rule_set.get("format") or "ttl").lower().lstrip(".")
        fmt = RDF_SUFFIXES.get(f".{fmt_name}", fmt_name)
        if not isinstance(text, str) or not text.strip():
            sources.append({**source, "status": "missing", "message": "The rule file is not available: bind it again"})
            continue
        if fmt not in RDF_SUFFIXES.values():
            sources.append({**source, "status": "error", "message": f"Unsupported rule file format {fmt_name!r}"})
            continue
        try:
            if fmt == "json-ld":
                reject_remote_jsonld_contexts(text)
            shapes = Graph().parse(data=text, format=fmt)
        except Exception as exc:
            sources.append({**source, "status": "error", "message": f"Could not parse the rules as {fmt}: {exc}"})
            continue
        run(source, shapes)
    if not sources:
        raise ValueError("There are no rules to validate with: add a shape or bind a rule file")
    results.sort(key=lambda r: (SEVERITY_ORDER.get(r["severity"], 3), r["focusNode"], r["path"], r["constraint"]))
    counts = {name: sum(r["severity"] == name for r in results) for name in SEVERITY_ORDER}
    complete = all(s["status"] == "ok" for s in sources)
    return {"target": target, "complete": complete, "conforms": complete and not counts["Violation"],
            "sources": sources, "results": results, "total": len(results), "counts": counts,
            "dataTriples": len(data_graph), "includeOntology": include_ontology and target == "dataset"}


def format_validation(report: dict, source: str, limit: int = 200) -> list[str]:
    """The CLI's report lines: a summary, then one line per result (at most `limit`)."""
    counts = report["counts"]
    plural = lambda n, word: f"{n} {word}{'' if n == 1 else 's'}"  # noqa: E731
    verdict = "conforms" if report["conforms"] else "does not conform"
    lines = [f"Validated {source} ({report['dataTriples']} triples, "
             f"{'ontology added' if report['includeOntology'] else 'data only'}): {verdict} — "
             f"{plural(counts['Violation'], 'violation')}, {plural(counts['Warning'], 'warning')}, {counts['Info']} info"]
    for r in report["results"][:limit]:
        where = f"{r['shape']['sheet']} row {r['shape']['row']}" if r["shape"] else r["shapeId"] or "shape"
        value = f" = {r['value']}" if r["value"] else ""
        path = f" {r['path']}" if r["path"] else ""
        lines.append(f"  {r['severity'].lower()}: {r['focusNode']}{path}{value}: {r['message'] or r['constraint']} "
                     f"({r['constraint']}; {where})")
    if report["total"] > limit:
        lines.append(f"  … {report['total'] - limit} more result(s) not shown")
    return lines


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    """Parse command line arguments."""
    parser = argparse.ArgumentParser(
        description="Generate an ontology from Excel or JSON, or convert a project to JSON.",
    )
    parser.add_argument(
        "input",
        type=Path,
        help="Input Excel, JSON, .ttl, .owl, .rdf, .xml, .nt, .n3 or .jsonld",
    )
    parser.add_argument(
        "output",
        type=Path,
        help="Output graph file or .json project",
    )
    parser.add_argument(
        "--format",
        default="turtle",
        help="Graph output format passed to rdflib serialize() (default: turtle; ignored for .json)",
    )
    parser.add_argument(
        "-f", "--force",
        action="store_true",
        help="Overwrite the output file if it already exists",
    )
    parser.add_argument(
        "--import-map",
        action="append",
        default=[],
        metavar="KEY=PATH",
        help="Map an imported ontology (its IRI or legacy importsOnto prefix) to a local file; repeatable",
    )
    parser.add_argument(
        "--catalog",
        action="append",
        default=[],
        type=Path,
        metavar="FILE",
        help="Read IRI-to-file mappings from an existing XML catalog; repeatable",
    )
    parser.add_argument(
        "--no-catalog",
        action="store_true",
        help="Do not write catalog-v001.xml next to the generated ontology",
    )
    parser.add_argument(
        "--validate-data",
        type=Path,
        metavar="FILE",
        help="After writing the output, validate this instance data file (.ttl, .nt, .jsonld, ...) against "
             f"the project's SHACL shapes; exit status {EXIT_NOT_CONFORMING} if it does not conform",
    )
    parser.add_argument(
        "--data-only",
        action="store_true",
        help="With --validate-data: do not add the ontology's own triples to the data graph "
             "(then sh:targetClass does not reach instances of sub-classes)",
    )
    return parser.parse_args(argv)


PROJECT_SUFFIXES = (".xlsx", ".xlsm", ".xls", ".json")


def _validation_data(args: argparse.Namespace) -> Graph | None:
    """Parse the --validate-data file before anything is written, so a bad file writes nothing."""
    if args.validate_data is None:
        if args.data_only:
            raise ValueError("--data-only only applies together with --validate-data")
        return None
    if args.input.suffix.lower() not in PROJECT_SUFFIXES:
        raise ValueError("--validate-data needs a JSON project or an Excel workbook as input")
    try:
        import pyshacl  # noqa: F401  (checked early: validation runs after the output is written)
    except ImportError as error:
        raise ValueError("--validate-data needs pySHACL: run the generator with `uv run`, "
                         "or `pip install pyshacl`") from error
    if not args.validate_data.is_file():
        raise FileNotFoundError(f"data file {args.validate_data} does not exist")
    return load_rdf(args.validate_data)


def _report_validation(args: argparse.Namespace, data_graph: Graph) -> int:
    """Validate the data against the input's shapes, print the report; the CLI's exit status."""
    sheets = load_excel(args.input) if args.input.suffix.lower() != ".json" else load_json(args.input)
    try:
        report = validate_data(sheets, data_graph, include_ontology=not args.data_only)
    except (ValueError, RuntimeError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 1
    for line in format_validation(report, str(args.validate_data)):
        print(line)
    return 0 if report["conforms"] else EXIT_NOT_CONFORMING


def main(argv: list[str] | None = None) -> int:
    """CLI entry point."""
    args = parse_args(argv)
    warnings: list[str] = []
    notes: list[str] = []
    try:
        data_graph = _validation_data(args)
        if args.output.suffix.lower() == ".json":
            suffix = args.input.suffix.lower()
            if suffix in (".xlsx", ".xlsm", ".xls"):
                sheets = load_excel(args.input)
                write_json(sheets, args.output, force=args.force, warnings=warnings)
            elif suffix == ".json":
                sheets = load_json(args.input)
                write_json(sheets, args.output, force=args.force, warnings=warnings)
            elif suffix in RDF_SUFFIXES:
                project = import_graph(load_rdf(args.input), warnings)
                build_from_rows(project)
                if isinstance(project.get("metadata"), dict):
                    project["metadata"]["prefixes"] = exported_prefixes(project["metadata"].get("prefixes"))
                _write_atomic(json.dumps(project, ensure_ascii=False, indent=2) + "\n", args.output, args.force)
            else:
                raise ValueError(f"Unsupported input suffix {args.input.suffix!r}; expected Excel, JSON or RDF")
            for warning in warnings:
                print(f"warning: {warning}", file=sys.stderr)
            print(f"Wrote {args.output} (JSON project)")
            return _report_validation(args, data_graph) if data_graph is not None else 0
        if args.input.suffix.lower() in RDF_SUFFIXES:
            raise ValueError("RDF input must have a .json output path; RDF to RDF conversion is not supported")
        resolver = ImportResolver(parse_import_map(args.import_map), args.catalog,
                                  existing=args.output.parent / "catalog-v001.xml")
        graph = build(args.input, warnings, notes)
        count = write_graph(graph, args.output, args.format, force=args.force)
        catalog = None
        if not args.no_catalog:
            warnings.extend(resolver.warnings)
            catalog = write_catalog(graph, args.output, resolver, warnings)
    except (ValueError, FileExistsError, FileNotFoundError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 1
    for note in notes:
        print(f"info: {note}", file=sys.stderr)
    for warning in warnings:
        print(f"warning: {warning}", file=sys.stderr)
    print(f"Wrote {args.output} ({count} triples)")
    if catalog is not None:
        print(f"Wrote {catalog}")
    return _report_validation(args, data_graph) if data_graph is not None else 0


if __name__ == "__main__":
    raise SystemExit(main())
