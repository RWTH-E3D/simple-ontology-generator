# ABox editing on a large dataset: profile (issue #23)

Measured 2026-12-07 with `tests/e2e/abox-profile.js` (headless Chromium from
Playwright 1.64, Node 24, Intel Core Ultra 9 185H, WSL2), median of three runs.
SHACL validation is not part of any of these numbers.

The dataset is synthetic: one building, storeys of 50 rooms, each room with a
label, an area and two windows, 80,009 triples in 2.2 MB of Turtle (20,040
nodes). No representative real dataset of this size was available. Profile one
with `node abox-profile.js 0 path/to/data.ttl`.

| Step | Before (main, one record per project) | After (records per dataset, nodes in buckets of 512) |
|---|---:|---:|
| Open to first useful view | 6.9 s | 7.1 s |
| Store write after binding | 85 ms | 42 ms (44 records) |
| Lookup: search one room and show it | 29 ms | 35 ms |
| Edit to updated view (apply one area) | 121 ms | 126 ms |
| Store write after the edit | 86 ms (whole project) | 4 ms (4 records) |
| Recovery: reload until the instances are back | 250 ms | 237 ms |

A store write is timed from the start of the IndexedDB transaction to its
completion, with the structured cloning of the records included.

## Findings

- **The write cost of an edit no longer grows with the dataset.** Before, every
  edit, selection change or node drag cloned all datasets of the project,
  original files included, about 86 ms at this size on the main thread. Now an
  edit writes the dataset's small metadata record, the one bucket of nodes it
  changed, the new change-log entry and the project header.
- **One record per node is slower than one record per project.** A first
  version stored each node separately: an edit wrote 1 ms, but binding took
  20,040 puts and 961 ms, and recovery 411 ms. Buckets of 512 nodes keep the
  edit cheap and make binding and recovery faster than before.
- **Opening was dominated by picking the starting instance, not by storage.**
  The first useful view took 7 s; 3–4 s of it went into choosing the best
  connected instance, which sorted the current best node's neighbours again at
  every step (quadratic in its links). On the real building file
  `data/13.ttl` (34,543 triples, a heating system with 1,732 links) the same
  step took 40 s of a 44 s open. Counting each node's neighbours once brings
  the 80,000-triple open to 3.0–3.8 s and `13.ttl` to 1.3 s (see below).
- **What is left of opening is the server's parse.** The local server takes
  about 3 s to parse 80,000 triples with rdflib's pure-Python Turtle parser
  and answer with 8 MB of JSON (0.9 s for `13.ttl`). An earlier estimate of
  4 s included a 1 s wait of curl itself, which sends
  `Expect: 100-continue` for large bodies; browsers do not. Backend disk
  storage is not needed for the browser store.
- Lookup and edit-to-view were unchanged by this work and stay well under the
  interactive range.

## Opening a real building file (data/13.ttl)

`data/13.ttl` (2.8 MB, 34,543 triples, 4,172 subjects; not in the repository)
opened in the browser (two runs before, three after), with the stages the editor now
records as `abox-open-*` performance measures:

| Stage | Before | After |
|---|---:|---:|
| Server: parse and answer | 0.87 s | 0.84 s |
| Index in the browser | 30 ms | 30 ms |
| Pick the starting instance | 40–43 s | 6 ms |
| First render | 0.1 s | 0.1 s |
| Open to first useful view | 42–45 s | 1.3 s |

After opening, a search takes about 13 ms and selecting a typical instance
25 ms. Switching hops or selecting one of the system nodes takes 300–550 ms:
its inspector lists all 1,732 outgoing statements as editable rows and its
1,731 referencing instances, and that DOM dominates the time. Paging those
lists, as the graph already folds neighbours into "+N more", is left to a
follow-up.
