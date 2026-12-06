#!/usr/bin/env python3
"""Delete stored DropTracker drops the bingo didn't use (feature 094).

Before 094 the poller stored every clan drop. This removes the ones already looked at by the
bingo that never became a submission. Drops not processed yet are kept, so run it again after
the next poll cycle to clean those too.

Dry run by default (only counts); pass --apply to delete.

    MONGODB_URL=mongodb://... python scripts/droptracker_prune.py
    MONGODB_URL=mongodb://... python scripts/droptracker_prune.py --apply
"""

from __future__ import annotations

import argparse
import os
import sys
from typing import Any

from pymongo import MongoClient

DROPS_COLLECTION = "droptracker_drops"
SUBMISSIONS_COLLECTION = "submissions"
DEFAULT_DATABASE = "osrs_bingo"


def prune_filter(used_drop_ids: list[int]) -> dict[str, Any]:
    """Processed drops that no submission points to."""
    return {"bingo_outcome": {"$exists": True}, "drop_id": {"$nin": used_drop_ids}}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--database", default=DEFAULT_DATABASE)
    parser.add_argument(
        "--apply", action="store_true", help="delete (default: only count)"
    )
    args = parser.parse_args()
    url = os.environ.get("MONGODB_URL")
    if not url:
        print("Set MONGODB_URL.", file=sys.stderr)
        return 1

    database = MongoClient(url, serverSelectionTimeoutMS=15_000)[args.database]
    drops = database[DROPS_COLLECTION]
    used = database[SUBMISSIONS_COLLECTION].distinct(
        "droptracker_drop_id", {"droptracker_drop_id": {"$exists": True}}
    )
    query = prune_filter([int(drop_id) for drop_id in used])

    print(f"Stored drops: {drops.estimated_document_count()}")
    print(f"Drops used by submissions: {len(used)}")
    print(
        f"Not processed yet (kept): {drops.count_documents({'bingo_outcome': {'$exists': False}})}"
    )
    print(f"To delete: {drops.count_documents(query)}")
    if not args.apply:
        print("Dry run: nothing deleted. Pass --apply to delete.")
        return 0
    result = drops.delete_many(query)
    print(f"Deleted: {result.deleted_count}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
