#!/usr/bin/env python3
"""Fails if any production .gs file looks up a person in RM_Hierarchy / Manager_Directory by indexing the
loaded tables with a hand-normalised name, instead of the shared name rule.

Why (2026-12-11, backstop plan part 3): the email lookup and the chain lookup used to normalise names
differently. The leads-sheet "Jugnu ." matched his email but not his chain, so his leads went to the
"Unmatched RMs (backstop)" email for days after the email side was fixed. Every lookup now goes through
lookupRmChain_ (chains) or managerEmailByNameGs_ (emails), both in RmHierarchy.gs.

Flags   byRmNameLower[<expr>.toLowerCase()]   and   emailByManagerNameLower[<expr>.toLowerCase()]
(and the same through the short local names the code uses for those tables: rows/dir/byRm/emails),
outside Tests_*.gs and outside the two helpers themselves. A literal key ('snehil chhimwal') is allowed.

Usage: python3 test/check-name-lookups.py     exit 0 = clean, 1 = findings (listed).
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
PATTERN = re.compile(
    r"\b(byRmNameLower|emailByManagerNameLower|rows|dir|byRm|emails)\s*\[\s*[^\]'\"]*\.toLowerCase\(\)\s*\]"
)
# Lines that index a table by a key taken from that table's own keys (not a person's name), or that build the table, are fine.
ALLOWED = [
    re.compile(r"rows\[names\[i\]\]"),
    re.compile(r"\.toLowerCase\(\)\s*\]\s*=[^=]"),  # building the table (an assignment), not a lookup
]


def main():
    findings = []
    for path in sorted(ROOT.glob("*.gs")):
        if path.name.startswith("Tests_") or path.name.endswith(".private.gs"):
            continue
        for no, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            if line.lstrip().startswith("//"):
                continue
            if PATTERN.search(line) and not any(a.search(line) for a in ALLOWED):
                findings.append("%s:%d: %s" % (path.name, no, line.strip()[:160]))
    if findings:
        print("Name lookups that bypass lookupRmChain_ / managerEmailByNameGs_ (use one of those instead):")
        for f in findings:
            print("  " + f)
        return 1
    print("OK - every RM_Hierarchy / Manager_Directory name lookup goes through the shared name rule.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
