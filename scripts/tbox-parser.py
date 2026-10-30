from __future__ import annotations

import argparse
import json
import signal
import sys
from pathlib import Path
from rdflib import Graph

if hasattr(signal, "SIGPIPE"):
    signal.signal(signal.SIGPIPE, signal.SIG_DFL)

def _term_to_json(term, namespace_manager, *, simple: bool) -> object:
    if simple:
        return term.n3(namespace_manager)

    try:
        from rdflib.term import BNode, Literal, URIRef
    except Exception:
        return {"type": term.__class__.__name__, "value": str(term)}

    if isinstance(term, URIRef):
        return {"type": "URIRef", "value": str(term), "n3": term.n3(namespace_manager)}
    if isinstance(term, BNode):
        return {"type": "BNode", "value": str(term), "n3": term.n3(namespace_manager)}
    if isinstance(term, Literal):
        data: dict[str, object] = {"type": "Literal", "value": str(term), "n3": term.n3(namespace_manager)}
        if term.datatype is not None:
            data["datatype"] = str(term.datatype)
        if term.language:
            data["lang"] = term.language
        return data

    return {"type": term.__class__.__name__, "value": str(term), "n3": term.n3(namespace_manager)}


def main() -> int:
    parser = argparse.ArgumentParser(description="Read a Turtle file with rdflib and print the graph.")
    parser.add_argument("ttl", type=Path, help="Path to .ttl")
    parser.add_argument("--in-format", default="turtle", help="Input format for rdflib (default: turtle)")
    parser.add_argument("--out-format", default="turtle", help="Output format for rdflib serialize() (default: turtle)")
    parser.add_argument("--quiet", action="store_true", help="Do not print the 'Loaded N triples' message")
    parser.add_argument(
        "--json-out",
        nargs="?",
        const="__DEFAULT__",
        help="Write triples to a JSON file (default path: next to the TTL, with .json suffix)",
    )
    parser.add_argument(
        "--json-simple",
        action="store_true",
        help="When using --json-out, store terms as compact N3 strings instead of typed objects",
    )
    parser.add_argument(
        "--also-print",
        action="store_true",
        help="When using --json-out, also print to stdout (default: only write the JSON file)",
    )
    parser.add_argument("--triples", action="store_true", help="Print triples line-by-line with subject/predicate/object labels")
    parser.add_argument(
        "--ntriples",
        action="store_true",
        help="When using --triples, print in N-Triples-like form: <s> <p> <o> .",
    )
    parser.add_argument(
        "--separate",
        action="store_true",
        help="When using --triples, print each triple as 3 lines (subject/predicate/object).",
    )
    args = parser.parse_args()

    json_out: Path | None
    if args.json_out is None:
        json_out = None
    elif args.json_out == "__DEFAULT__":
        json_out = args.ttl.with_suffix(".json")
    else:
        json_out = Path(args.json_out)

    g = Graph()
    g.parse(args.ttl, format=args.in_format)
    if not args.quiet:
        print(f"Loaded {len(g)} triples from {args.ttl}", file=sys.stderr)

    try:
        if json_out is not None:
            nm = g.namespace_manager
            payload = {
                "source": str(args.ttl),
                "triple_count": len(g),
                "namespaces": [{"prefix": p, "namespace": str(ns)} for p, ns in nm.namespaces()],
                "triples": [
                    {
                        "subject": _term_to_json(s, nm, simple=args.json_simple),
                        "predicate": _term_to_json(p, nm, simple=args.json_simple),
                        "object": _term_to_json(o, nm, simple=args.json_simple),
                    }
                    for s, p, o in sorted(g, key=lambda t: (str(t[0]), str(t[1]), str(t[2])))
                ],
            }
            json_out.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            if not args.quiet:
                print(f"Wrote JSON to {json_out}", file=sys.stderr)
            if not args.also_print and not args.triples:
                return 0

        if args.triples:
            nm = g.namespace_manager
            for s, p, o in sorted(g, key=lambda t: (str(t[0]), str(t[1]), str(t[2]))):
                if args.ntriples:
                    print(f"{s.n3(nm)} {p.n3(nm)} {o.n3(nm)} .")
                elif args.separate:
                    print(f"subject: {s.n3(nm)}")
                    print(f"predicate: {p.n3(nm)}")
                    print(f"object: {o.n3(nm)}")
                    print()
                else:
                    print(f"subject: {s.n3(nm)} predicate: {p.n3(nm)} object: {o.n3(nm)}")
            return 0

        print(g.serialize(format=args.out_format))
    except BrokenPipeError:
        return 0
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
