from __future__ import annotations

import argparse
import sys

from tools.issue_map import DEFAULT_MAP, DEFAULT_ROUTER, by_id, load, ready


def pick(data: dict, lane: str, busy: set[str] | None = None, wip: int = 2,
         force: str | None = None, skip: set[str] | None = None) -> str | None:
    busy, skip = busy or set(), skip or set()
    index = by_id(data)
    if sum(1 for iid in busy if iid in index and index[iid]["lane"] == lane) >= wip:
        return None
    for i in ready(data):
        if (i["lane"] == lane and i["id"] not in busy | skip and i["owner"] != "human"
                and "session-only" not in i["labels"] and force in (None, i["id"])):
            return i["id"]
    return None


def main(argv: list[str] | None = None) -> int:
    router = load(DEFAULT_ROUTER)
    p = argparse.ArgumentParser(description="Choose the next issue for one lane.")
    s = p.add_subparsers(dest="cmd", required=True).add_parser("pick")
    s.add_argument("--lane", required=True, choices=sorted(router["lanes"]))
    s.add_argument("--busy", default="", help="IDs with an open pull request, comma-separated")
    s.add_argument("--issue", help="take only this issue")
    args = p.parse_args(argv)
    busy = {b.strip() for b in args.busy.split(",") if b.strip()}
    chosen = pick(load(DEFAULT_MAP), args.lane, busy, router["wip_per_lane"], args.issue or None)
    if chosen is None:
        print(f"no work for the {args.lane} lane", file=sys.stderr)
        return 1
    print(chosen)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
