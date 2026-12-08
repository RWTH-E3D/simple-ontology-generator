"""Serve the local GUI and expose ontology generation over HTTP."""

from __future__ import annotations

import argparse
import importlib.util
import io
import json
import re
import traceback
import unicodedata
import xml.etree.ElementTree as ET
import zipfile
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, urlsplit

from owlrl import DeductiveClosure, OWLRL_Semantics
from owlrl.Namespaces import ERRNS
from rdflib import BNode, Graph, Literal, URIRef
from rdflib.namespace import OWL, RDF, RDFS, XSD
from rdflib.plugins.parsers.notation3 import (
    BadSyntax, RDFSink, SinkParser, decimal_syntax, exponent_syntax, integer_syntax,
)

ROOT = Path(__file__).resolve().parent.parent
MAX_BODY = 10 * 1024 * 1024
MAX_REASONING_TURTLE = 20 * 1024 * 1024
MAX_BUNDLE_PROJECTS = 50
MAX_BUNDLE_TURTLE = 50 * 1024 * 1024
CATALOG_NAME = "catalog-v001.xml"
BUNDLE_NAME = "ontology-bundle.zip"

_spec = importlib.util.spec_from_file_location("simple_ontology_generator", ROOT / "scripts/simple-ontology-generator.py")
generator = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(generator)


class BundleTooLarge(ValueError):
    """The bundle's Turtle files together exceed MAX_BUNDLE_TURTLE."""


class InstanceSink(RDFSink):
    def __init__(self, graph):
        super().__init__(graph)
        self.prefixes = {}  # as declared in the file, in order; a later declaration wins
        self.blank_ids: dict[BNode, str] = {}

    def bind(self, pfx, uri):
        self.prefixes[pfx] = uri.decode() if isinstance(uri, bytes) else str(uri)

    def setDefaultNamespace(self, uri):
        self.bind("", uri)

    def newLiteral(self, s, dt, lang):
        return Literal(s, datatype=dt, lang=lang, normalize=False)

    def newSymbol(self, iri):
        if re.search(r'[\x00-\x20<>"{}|^\x60\\]', iri):
            raise ValueError(f"Invalid IRI {iri!r}")
        return super().newSymbol(iri)

    def makeStatement(self, quadruple, why=None):
        _, predicate, subject, obj = quadruple
        # RDFLib's N3 parser also permits generalized RDF in Turtle mode.
        if not isinstance(subject, (URIRef, BNode)):
            raise ValueError("A Turtle subject must be an IRI or a blank node")
        if not isinstance(predicate, (URIRef, tuple)):  # RDFLib represents Turtle's 'a' as a tuple.
            raise ValueError("A Turtle predicate must be an IRI")
        super().makeStatement(quadruple, why)
        # Assign display IDs in statement order so reparsing the original
        # bytes reproduces them, including for anonymous nodes and lists.
        for term in (subject, obj):
            if isinstance(term, BNode):
                self.blank_ids.setdefault(term, f"_:b{len(self.blank_ids) + 1}")


class InstanceTurtleParser(SinkParser):
    def nodeOrLiteral(self, argstr, i, res):
        # RDFLib normally converts bare numbers to Python values before creating
        # RDF literals, which loses signs, zero padding and exponent spelling.
        i = self.skipSpace(argstr, i)
        if i < 0:
            return -1
        if argstr[i] in "+-.0123456789":
            for syntax, datatype in ((exponent_syntax, XSD.double), (decimal_syntax, XSD.decimal),
                                     (integer_syntax, XSD.integer)):
                match = syntax.match(argstr, i)
                if match:
                    res.append(Literal(match[0], datatype=datatype, normalize=False))
                    return match.end()
        return super().nodeOrLiteral(argstr, i, res)


def parse_instance_turtle(data: bytes, *, source_ids: bool = False) -> tuple[Graph, dict[str, str], dict[BNode, str]]:
    """Parse Turtle with the blank node IDs for source bytes or an editor snapshot."""
    graph = Graph()
    # Browser uploads don't expose the original file path. Use a stable base
    # for relative IRIs unless the document specifies its own.
    sink = InstanceSink(graph)
    parser = InstanceTurtleParser(sink, baseURI="https://example.invalid/", turtle=True)
    try:
        parser.loadBuf(data.decode("utf-8-sig"))
    except BadSyntax as exc:
        raise ValueError(f"Could not parse Turtle: {exc}") from exc
    except IndexError as exc:
        raise ValueError(f"Could not parse Turtle: at line {parser.lines + 1}, incomplete statement") from exc
    except Exception as exc:
        raise ValueError(f"Could not parse Turtle: at line {parser.lines + 1}, {exc}") from exc
    blank_ids = sink.blank_ids if source_ids else {node: f"_:{label}" for label, node in parser._anonymousNodes.items()}
    return graph, sink.prefixes, blank_ids


def inspect_instance_turtle(data: bytes) -> dict:
    """Validate standalone Turtle and index its outgoing statements for display."""
    graph, prefixes, blank_ids = parse_instance_turtle(data, source_ids=True)

    def display(term):
        if isinstance(term, BNode):
            return blank_ids[term]
        return term.n3() if isinstance(term, Literal) else str(term)

    subjects = {}
    for subject, predicate, obj in graph:
        subjects.setdefault(display(subject), []).append([str(predicate), display(obj)])
    ordered_subjects = sorted(subjects, key=lambda subject: (subject.startswith("_:"), subject))
    return {"triples": len(graph), "subjects": [
        {"id": subject, "statements": sorted(subjects[subject])} for subject in ordered_subjects
    ], "prefixes": prefixes, "sourceBlankIds": True}


def infer_individual_assertions(ontology: Graph, data: Graph, blank_ids: dict[BNode, str]) -> dict:
    """Return new named types and object property links for browsable instance nodes."""
    asserted = ontology + data
    expanded = Graph() + asserted
    # Keep RDFLib's normal conversions. owlrl's alternative temporarily changes
    # process-wide bindings that other requests may be using.
    DeductiveClosure(OWLRL_Semantics, improved_datatypes=False).expand(expanded)
    errors = sorted(str(o) for s, p, o in expanded.triples((None, ERRNS.error, None))
                    if (s, p, o) not in asserted)
    if errors:
        raise ValueError(errors[0])

    nodes = set(data.subjects())
    nodes.update(o for _, p, o in data if p != RDF.type and isinstance(o, (URIRef, BNode)))
    node_ids = {node: str(node) if isinstance(node, URIRef) else blank_ids[node]
                for node in nodes if isinstance(node, URIRef) or node in blank_ids}
    generic_types = {OWL.Thing, OWL.NamedIndividual, RDFS.Resource}
    properties = set(expanded.subjects(RDF.type, OWL.ObjectProperty)) - {OWL.sameAs}
    types = {}
    links = []
    for node, node_id in node_ids.items():
        for predicate, value in expanded.predicate_objects(node):
            if predicate == RDF.type and isinstance(value, URIRef) and value not in generic_types:
                if (node, predicate, value) not in asserted:
                    types.setdefault(node_id, []).append(str(value))
            elif predicate in properties and value in node_ids and (node, predicate, value) not in asserted:
                links.append((node_id, str(predicate), node_ids[value]))
    return {"types": {node_id: sorted(types[node_id]) for node_id in sorted(types)}, "links": sorted(links)}


def reason(project, turtle: bytes, *, source_ids: bool) -> dict:
    """Expand the supplied project and Turtle snapshot without loading imports."""
    ontology = generator.build_from_rows(project)
    data, _, blank_ids = parse_instance_turtle(turtle, source_ids=source_ids)
    return infer_individual_assertions(ontology, data, blank_ids)


MAX_LISTED = 500  # statements listed per part of an import preview; counts stay complete


def import_mixed(data: bytes, fmt: str) -> dict:
    """Split RDF into a project (ontology and shapes), instance data and unassigned statements.

    Turtle is read with the instance parser, so instance literals keep their lexical forms.
    """
    blank_ids: dict[BNode, str] = {}
    if fmt in ("turtle", "nt"):
        graph, prefixes, blank_ids = parse_instance_turtle(data, source_ids=True)
        for prefix, namespace in prefixes.items():
            graph.bind(prefix, namespace, override=True, replace=True)
    else:
        text = data.decode("utf-8")
        if fmt == "json-ld":
            generator.reject_remote_jsonld_contexts(text)
        try:
            graph = Graph().parse(data=text, format=fmt)
        except Exception as exc:
            raise ValueError(f"Could not parse RDF as {fmt}: {exc}") from exc
    parts = generator.split_mixed_graph(graph)
    names = graph.namespace_manager

    def display(term) -> str:
        if isinstance(term, BNode):
            return blank_ids.setdefault(term, f"_:b{len(blank_ids) + 1}")
        return term.n3(names)

    def listed(triples) -> list[str]:
        ordered = sorted(triples, key=lambda t: tuple(display(x) for x in t))
        return [" ".join(display(x) for x in triple) for triple in ordered[:MAX_LISTED]]

    instances = parts["instances"]
    return {
        "project": parts["project"], "warnings": parts["warnings"],
        "counts": {name: len(parts[name]) for name in ("ontology", "shapes", "instances", "unassigned", "loss")},
        "instances": generator.serialize_turtle(generator.subgraph(graph, instances), lexical=True) if instances else "",
        "unassigned": listed(parts["unassigned"]), "loss": listed(parts["loss"]),
    }


def combined_turtle(project, turtle: bytes) -> str:
    """The project's ontology and shapes with a dataset's statements, in one Turtle document."""
    graph = generator.build_from_rows(project)
    data, prefixes, _ = parse_instance_turtle(turtle)
    bound = {str(namespace) for _, namespace in graph.namespaces()}
    used = {prefix for prefix, _ in graph.namespaces()}
    for prefix, namespace in prefixes.items():
        if namespace not in bound and prefix not in used:
            graph.bind(prefix, namespace)
    for triple in data:  # blank nodes of separate parses stay distinct
        graph.add(triple)
    return generator.serialize_turtle(graph, lexical=True)


# ---- Ontology bundles: several projects as one ZIP with an XML catalog ------

_UNSAFE_NAME = re.compile(r'[\x00-\x1f\x7f<>:"/\\|?*]')
_WINDOWS_RESERVED = re.compile(r"(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?", re.IGNORECASE)


def bundle_filename(hint) -> str:
    """A safe Turtle filename for a client-supplied name hint.

    Only the hint's last path segment is kept, its .json/.ttl suffix dropped,
    characters Windows or ZIP readers reject replaced, and reserved device
    names (CON, NUL, COM1, ...) suffixed, so the name never leaves the ZIP root.
    """
    name = hint if isinstance(hint, str) else ""
    name = unicodedata.normalize("NFC", re.split(r"[/\\]", name)[-1])
    name = re.sub(r"\.(json|ttl)$", "", name, flags=re.IGNORECASE)
    name = _UNSAFE_NAME.sub("_", name).strip(" .")[:100].strip(" .")
    if not name:
        name = "ontology"
    if _WINDOWS_RESERVED.fullmatch(name):
        name += "_"
    return name + ".ttl"


def _unique_filename(name: str, taken: set[str]) -> str:
    """name, or name-2.ttl, name-3.ttl, ... when a case-insensitive match is taken."""
    stem, candidate, number = name[:-len(".ttl")], name, 2
    while candidate.casefold() in taken:
        candidate = f"{stem}-{number}.ttl"
        number += 1
    taken.add(candidate.casefold())
    return candidate


def _declared_iris(graph: Graph) -> list[str]:
    """Ontology IRIs and version IRIs a built graph declares, in a stable order."""
    iris: list[str] = []
    for onto in sorted(graph.subjects(RDF.type, OWL.Ontology), key=str):
        if isinstance(onto, URIRef):
            iris.append(str(onto))
            iris.extend(sorted(str(v) for v in graph.objects(onto, OWL.versionIRI) if isinstance(v, URIRef)))
    return list(dict.fromkeys(iris))


def bundle_catalog(entries: list[tuple[str, list[str]]]) -> bytes:
    """An OASIS XML catalog mapping each (filename, IRIs) pair relative to the ZIP root."""
    ET.register_namespace("", generator.CATALOG_NS)
    root = ET.Element(f"{{{generator.CATALOG_NS}}}catalog", {"prefer": "public"})
    for filename, iris in entries:
        for iri in iris:
            ET.SubElement(root, f"{{{generator.CATALOG_NS}}}uri",
                          {"id": generator.CATALOG_ID, "name": iri, "uri": quote(filename)})
    ET.indent(root, space="    ")
    return ('<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n'
            + ET.tostring(root, encoding="unicode") + "\n").encode("utf-8")


def build_bundle(request) -> tuple[bytes, list[str]]:
    """Build a ZIP of one Turtle file per project plus catalog-v001.xml.

    request is {"projects": [{"name": "core.json", "project": {...}}, ...]}.
    Any invalid project rejects the whole bundle with a ValueError naming it.
    Imports of ontologies outside the bundle are only warned about, never fetched.
    """
    if not isinstance(request, dict) or not isinstance(request.get("projects"), list):
        raise ValueError('Bundle request must be an object with a "projects" list')
    items = request["projects"]
    if not items:
        raise ValueError("Bundle request contains no projects")
    if len(items) > MAX_BUNDLE_PROJECTS:
        raise ValueError(f"Bundle request has {len(items)} projects; at most {MAX_BUNDLE_PROJECTS} are allowed")
    errors: list[str] = []
    built: list[tuple[str, Graph, list[str], str | None]] = []
    for index, item in enumerate(items, 1):
        label = f"projects[{index}]"
        if not isinstance(item, dict) or not isinstance(item.get("project"), dict):
            errors.append(f'{label}: expected an object with a "project" object')
            continue
        name = item.get("name")
        if name is not None and not isinstance(name, str):
            errors.append(f"{label}: name must be a string")
            continue
        if name:
            label += f" ({name})"
        warnings: list[str] = []
        try:
            graph = generator.build_from_rows(item["project"], warnings)
        except ValueError as error:
            errors.append(f"{label}: {error}")
            continue
        if not any(isinstance(onto, URIRef) for onto in graph.subjects(RDF.type, OWL.Ontology)):
            errors.append(f"{label}: an Ontology IRI is required for bundle export")
            continue
        built.append((label, graph, warnings, name))
    if errors:
        raise ValueError("; ".join(errors))

    owners: dict[str, str] = {}
    for label, graph, _, _ in built:
        for iri in _declared_iris(graph):
            if iri in owners and owners[iri] != label:
                errors.append(f"{label}: ontology or version IRI {iri} is already declared by {owners[iri]}")
            owners.setdefault(iri, label)
    if errors:
        raise ValueError("; ".join(errors))

    taken: set[str] = set()
    files: list[tuple[str, bytes]] = []
    catalog: list[tuple[str, list[str]]] = []
    warnings: list[str] = []
    total = 0
    for label, graph, project_warnings, name in built:
        filename = _unique_filename(bundle_filename(name), taken)
        data = generator.serialize_turtle(graph).encode("utf-8")
        total += len(data)
        if total > MAX_BUNDLE_TURTLE:
            raise BundleTooLarge("Bundle Turtle output exceeds 50 MB")
        files.append((filename, data))
        catalog.append((filename, _declared_iris(graph)))
        warnings.extend(f"{filename}: {warning}" for warning in project_warnings)
        for _, iri in generator._imports_of(graph):
            if iri not in owners:
                warnings.append(f"{filename}: imports {iri}, which is not in the bundle; "
                                "tools will try to download it")

    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for filename, data in [*files, (CATALOG_NAME, bundle_catalog(catalog))]:
            info = zipfile.ZipInfo(filename, date_time=(1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            archive.writestr(info, data)
    return buffer.getvalue(), warnings


# ---- SHACL validation of instance data (docs/help.md, "Validate data with SHACL") ----

MAX_REPORT_RESULTS = 1000


def validate_shacl(request) -> dict:
    """Validate an instance data graph against the project's SHACL shapes with pySHACL.

    request is {"project": {...}, "data": "<RDF text>", "format": "ttl",
    "includeOntology": true}. With includeOntology the ontology's own triples are
    added to the data graph, so rdfs:subClassOf reaches sh:targetClass instances of
    sub-classes. Nothing is fetched: owl:imports are not followed and remote
    JSON-LD contexts are rejected.
    """
    if not isinstance(request, dict) or not isinstance(request.get("project"), dict):
        raise ValueError('Validation request must be an object with a "project" object')
    data, fmt_name = request.get("data"), request.get("format")
    if not isinstance(data, str) or not data.strip():
        raise ValueError("Choose a data file to validate: the request has no instance data")
    if not isinstance(fmt_name, str) or not fmt_name:
        raise ValueError("The validation request needs the data format, e.g. ttl")
    include_ontology = request.get("includeOntology", True)
    if not isinstance(include_ontology, bool):
        raise ValueError("includeOntology must be true or false")
    warnings: list[str] = []
    requested = fmt_name.lower().lstrip(".")
    fmt = generator.RDF_SUFFIXES.get(f".{requested}", requested)
    if fmt not in generator.RDF_SUFFIXES.values():
        raise ValueError(f"Unsupported data format {fmt_name!r}; use one of "
                         f"{', '.join(sorted(s.lstrip('.') for s in generator.RDF_SUFFIXES))}")
    if fmt == "json-ld":
        generator.reject_remote_jsonld_contexts(data)
    try:
        data_graph = Graph().parse(data=data, format=fmt)
    except Exception as exc:
        raise ValueError(f"Could not parse the data as {fmt}: {exc}") from exc
    report = generator.validate_data(request["project"], data_graph, include_ontology, warnings)
    report["results"] = report["results"][:MAX_REPORT_RESULTS]
    report["warnings"] = warnings
    return report


def validate_rules(request) -> dict:
    """Validate a bound dataset (or the ontology itself) against the project's shapes and bound rule files.

    request is {"target": "dataset" | "ontology", "project": {...},
    "dataset": {"id", "name", "triples": [[s, p, o], ...]}, "includeOntology": true,
    "projectShapes": true, "ruleSets": [{"id", "name", "format", "text"}]}. Rule files run
    from their original text, each on its own; every result is returned (no cap) with
    the source, shape and node ids that identify it across runs.
    """
    if not isinstance(request, dict) or not isinstance(request.get("project"), dict):
        raise ValueError('Validation request must be an object with a "project" object')
    target = request.get("target", "dataset")
    if target not in ("dataset", "ontology"):
        raise ValueError('target must be "dataset" or "ontology"')
    include_ontology, project_shapes = request.get("includeOntology", True), request.get("projectShapes", True)
    if not isinstance(include_ontology, bool) or not isinstance(project_shapes, bool):
        raise ValueError("includeOntology and projectShapes must be true or false")
    rule_sets = request.get("ruleSets", [])
    if not isinstance(rule_sets, list):
        raise ValueError("ruleSets must be a list")
    data_graph, dataset = None, None
    if target == "dataset":
        dataset = request.get("dataset")
        if not isinstance(dataset, dict):
            raise ValueError("Validating a dataset needs the dataset")
        data_graph = generator.graph_from_statements(dataset.get("triples"))
    warnings: list[str] = []
    report = generator.validate_sources(request["project"], data_graph, rule_sets, include_ontology,
                                        project_shapes, warnings)
    report["dataGraph"] = {"id": str(dataset.get("id") or ""), "name": str(dataset.get("name") or "")} if dataset \
        else {"id": "ontology", "name": "Ontology"}
    report["warnings"] = warnings
    return report


class Handler(SimpleHTTPRequestHandler):
    """Serve GUI files and process JSON project API requests."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT / "gui"), **kwargs)

    def end_headers(self) -> None:
        """Keep browsers and intermediary caches from serving stale editor files."""
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_POST(self) -> None:
        """Build or validate a project sent as a JSON request body."""
        try:
            Handler._do_post(self)
        except Exception as error:
            traceback.print_exc()
            self._send_json(500, {"error": f"internal error: {type(error).__name__}: {error}"})

    def _do_post(self) -> None:
        endpoint = urlsplit(self.path)
        if endpoint.path not in ("/api/ttl", "/api/validate", "/api/import", "/api/imports", "/api/bundle",
                                 "/api/validate-shacl", "/api/validate-rules", "/api/instance-data", "/api/reason",
                                 "/api/combined"):
            self.send_error(404)
            return
        if self.headers.get("X-Ontology-Canvas") != "1":
            self._send_json(403, {"error": "missing X-Ontology-Canvas header"})
            return
        try:
            length = int(self.headers.get("Content-Length", ""))
            if length < 0:
                raise ValueError("Invalid Content-Length")
        except ValueError:
            self._send_json(400, {"error": "Content-Length is required and must be valid"})
            return
        if endpoint.path not in ("/api/reason", "/api/combined") and length > MAX_BODY:
            self._send_json(413, {"error": "Request body exceeds 10 MB"})
            return
        try:
            if endpoint.path == "/api/instance-data":
                self._send_json(200, inspect_instance_turtle(self.rfile.read(length)))
            elif endpoint.path == "/api/reason":
                Handler._do_reason(self, length)
            elif endpoint.path == "/api/combined":
                Handler._do_combined(self, length)
            elif endpoint.path == "/api/import":
                names = parse_qs(endpoint.query).get("format", [])
                if len(names) != 1 or not names[0]:
                    raise ValueError("The import endpoint requires a format query parameter")
                requested = names[0].lower().lstrip(".")
                fmt = generator.RDF_SUFFIXES.get(f".{requested}", requested)
                self._send_json(200, import_mixed(self.rfile.read(length), fmt))
                return
            elif endpoint.path == "/api/validate-shacl":
                try:
                    report = validate_shacl(json.loads(self.rfile.read(length)))
                except RuntimeError as error:
                    self._send_json(501, {"error": str(error)})
                    return
                self._send_json(200, report)
            elif endpoint.path == "/api/validate-rules":
                try:
                    report = validate_rules(json.loads(self.rfile.read(length)))
                except RuntimeError as error:
                    self._send_json(501, {"error": str(error)})
                    return
                self._send_json(200, report)
            elif endpoint.path == "/api/imports":
                project = json.loads(self.rfile.read(length))
                imports = generator.imported_terms(project, self.server.import_resolver)
                self._send_json(200, {"imports": imports})
            elif endpoint.path == "/api/bundle":
                try:
                    data, warnings = build_bundle(json.loads(self.rfile.read(length)))
                except BundleTooLarge as error:
                    self._send_json(413, {"error": str(error)})
                    return
                self.send_response(200)
                self.send_header("Content-Type", "application/zip")
                self.send_header("Content-Disposition", f'attachment; filename="{BUNDLE_NAME}"')
                self.send_header("X-Ontology-Warnings", json.dumps(warnings, ensure_ascii=True))
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            else:
                project = json.loads(self.rfile.read(length))
                warnings: list[str] = []
                graph = generator.build_from_rows(project, warnings)
                if endpoint.path == "/api/validate":
                    self._send_json(200, {"ok": True, "triples": len(graph), "warnings": warnings})
                else:
                    parts = parse_qs(endpoint.query).get("part", ["all"])
                    if len(parts) != 1 or parts[0] not in ("all", "ontology", "shapes"):
                        raise ValueError("part must be all, ontology or shapes")
                    if parts[0] != "all":
                        ontology, shapes = generator.split_shapes(graph)
                        graph = ontology if parts[0] == "ontology" else shapes
                    data = generator.serialize_turtle(graph).encode("utf-8")
                    self.send_response(200)
                    self.send_header("Content-Type", "text/turtle; charset=utf-8")
                    self.send_header("X-Ontology-Warnings", json.dumps(warnings, ensure_ascii=True))
                    self.send_header("Content-Length", str(len(data)))
                    self.end_headers()
                    self.wfile.write(data)
        except (ValueError, UnicodeDecodeError) as error:
            self._send_json(400, {"error": str(error)})

    def _read_project_and_turtle(self, length: int, use: str) -> tuple[dict, bytes] | None:
        """Read a body of UTF-8 project JSON followed by raw Turtle bytes; None after an error reply."""
        # Split and limit each part before reading either part into memory.
        try:
            project_length = int(self.headers.get("X-Ontology-Project-Bytes", ""))
            if not 0 < project_length < length:
                raise ValueError
        except ValueError as exc:
            raise ValueError("X-Ontology-Project-Bytes must give the project length in bytes") from exc
        if project_length > MAX_BODY:
            self._send_json(413, {"error": f"{use} project exceeds 10 MB"})
            return None
        turtle_length = length - project_length
        if turtle_length > MAX_REASONING_TURTLE:
            self._send_json(413, {"error": f"{use} Turtle exceeds 20 MB"})
            return None
        project = json.loads(self.rfile.read(project_length))
        turtle = self.rfile.read(turtle_length)
        if len(turtle) != turtle_length:
            raise ValueError(f"Incomplete Turtle in {use.lower()} request")
        return project, turtle

    def _do_reason(self, length: int) -> None:
        blank_nodes = self.headers.get("X-Ontology-Blank-Nodes", "labels")
        if blank_nodes not in ("source", "labels"):
            raise ValueError("X-Ontology-Blank-Nodes must be source or labels")
        body = Handler._read_project_and_turtle(self, length, "Reasoning")
        if body:
            self._send_json(200, reason(*body, source_ids=blank_nodes == "source"))

    def _do_combined(self, length: int) -> None:
        """One Turtle file with the project's ontology and shapes and one dataset."""
        body = Handler._read_project_and_turtle(self, length, "Combined")
        if not body:
            return
        data = combined_turtle(*body).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/turtle; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _send_json(self, status: int, value: dict) -> None:
        """Send a JSON response with a concrete content length."""
        data = json.dumps(value).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def create_server(port: int = 8765, import_map: dict[str, Path] | None = None,
                  catalogs: list[Path] | None = None) -> ThreadingHTTPServer:
    """Create a server bound only to the local loopback address.

    import_map and catalogs say where imported ontologies live locally; the server
    reads no other files for /api/imports (docs/imports.md).
    """
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.import_resolver = generator.ImportResolver(import_map, catalogs)
    for warning in server.import_resolver.warnings:
        print(f"warning: {warning}")
    return server


def main() -> None:
    """Run the local GUI server until interrupted."""
    parser = argparse.ArgumentParser(description="Serve the ontology GUI on localhost.")
    parser.add_argument("--port", type=int, default=8765, help="Local port (default: 8765)")
    parser.add_argument("--import-map", action="append", default=[], metavar="KEY=PATH",
                        help="Map an imported ontology (its IRI or legacy importsOnto prefix) to a local file; repeatable")
    parser.add_argument("--catalog", action="append", default=[], type=Path, metavar="FILE",
                        help="Read IRI-to-file mappings from an existing XML catalog; repeatable")
    args = parser.parse_args()
    with create_server(args.port, generator.parse_import_map(args.import_map), args.catalog) as server:
        print(f"Open http://127.0.0.1:{server.server_port}")
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
