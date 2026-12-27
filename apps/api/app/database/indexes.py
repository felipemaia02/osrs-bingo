from typing import ClassVar

from motor.motor_asyncio import AsyncIOMotorDatabase
from pymongo.errors import DuplicateKeyError

from app.core.logging import get_logger, log_event
from app.database.board_card_links import relink_orphaned_board_cards

logger = get_logger(__name__)


class IndexManager:
    """Manages MongoDB index definitions and their application at startup."""

    _definitions: ClassVar[list[tuple[str, list[tuple[str, int]], dict[str, object]]]] = [
        (
            "events",
            [("status", 1)],
            {
                "name": "events_single_active_unique",
                "unique": True,
                "partialFilterExpression": {"status": "active"},
            },
        ),
        ("events", [("status", 1), ("created_at", -1)], {"name": "events_status_created_at"}),
        (
            "progress_adjustments",
            [("event_id", 1), ("team_id", 1), ("_id", -1)],
            {"name": "progress_adjustments_event_team"},
        ),
        (
            "teams",
            [("event_id", 1), ("normalized_name", 1)],
            {"name": "teams_event_normalized_name_unique", "unique": True},
        ),
        (
            "players",
            [("event_id", 1), ("normalized_display_name", 1)],
            {"name": "players_event_normalized_name_unique", "unique": True},
        ),
        (
            "players",
            [("event_id", 1), ("status", 1), ("normalized_display_name", 1), ("_id", 1)],
            {"name": "players_event_status_name"},
        ),
        ("players", [("event_id", 1), ("team_id", 1)], {"name": "players_event_team"}),
        (
            "players",
            [("event_id", 1), ("team_id", 1)],
            {
                # One captain per team (feature 023).
                "name": "players_team_captain_unique",
                "unique": True,
                "partialFilterExpression": {"role": "captain"},
            },
        ),
        (
            "players",
            [("event_id", 1), ("user_id", 1)],
            {
                "name": "players_event_user_unique",
                "unique": True,
                "partialFilterExpression": {"user_id": {"$type": "objectId"}},
            },
        ),
        ("users", [("discord_id", 1)], {"name": "users_discord_unique", "unique": True}),
        ("bot_keys", [("key_hash", 1)], {"name": "bot_keys_hash_unique", "unique": True}),
        ("bot_keys", [("name", 1)], {"name": "bot_keys_name_unique", "unique": True}),
        ("auth_states", [("expires_at", 1)], {"name": "auth_states_ttl", "expireAfterSeconds": 0}),
        ("sessions", [("expires_at", 1)], {"name": "sessions_ttl", "expireAfterSeconds": 0}),
        (
            "request_limits",
            [("expires_at", 1)],
            {"name": "request_limits_ttl", "expireAfterSeconds": 0},
        ),
        ("tile_cards", [("slug", 1)], {"name": "tile_cards_slug_unique", "unique": True}),
        (
            "tile_cards",
            [("status", 1), ("revisions.0.name", 1)],
            {"name": "tile_cards_status_name"},
        ),
        ("catalog_imports", [("imported_at", -1)], {"name": "catalog_imports_imported_at"}),
        (
            "event_boards",
            [("event_id", 1)],
            {"name": "event_boards_event_unique", "unique": True},
        ),
        (
            "submissions",
            [("event_id", 1), ("status", 1), ("kind", 1), ("submitted_at", 1)],
            {"name": "submissions_event_status_kind_time"},
        ),
        (
            "submissions",
            [("event_id", 1), ("user_id", 1), ("submitted_at", -1)],
            {"name": "submissions_event_user_time"},
        ),
        (
            "submissions",
            [("event_id", 1), ("kind", 1), ("player_id", 1), ("position", 1)],
            {"name": "submissions_event_preverification"},
        ),
        (
            "player_profiles",
            [("accounts.normalized", 1)],
            {
                # An RSN can be linked to only one user (feature 021).
                "name": "player_profiles_rsn_unique",
                "unique": True,
                "partialFilterExpression": {"accounts.normalized": {"$exists": True}},
            },
        ),
        (
            "droptracker_drops",
            [("drop_id", 1)],
            {"name": "droptracker_drops_id_unique", "unique": True},
        ),
        (
            "droptracker_drops",
            [("received_at", -1), ("drop_id", -1)],
            {"name": "droptracker_drops_recent"},
        ),
        (
            "droptracker_drops",
            [("expires_at", 1)],
            # Raw drops expire after DROPTRACKER_RETENTION_DAYS (stored per drop).
            {"name": "droptracker_drops_ttl", "expireAfterSeconds": 0},
        ),
        (
            "submissions",
            [("droptracker_drop_id", 1), ("position", 1)],
            {
                # One automatic submission per DropTracker drop and card (feature 030).
                "name": "submissions_droptracker_drop_unique",
                "unique": True,
                "partialFilterExpression": {"droptracker_drop_id": {"$exists": True}},
            },
        ),
        (
            "droptracker_drops",
            [("bingo_outcome", 1), ("received_at", 1)],
            {"name": "droptracker_drops_bingo_pending"},
        ),
        # Card drop check (feature 033): clan drops by item ID or name, case-insensitive.
        ("droptracker_drops", [("item_id", 1)], {"name": "droptracker_drops_item_id"}),
        (
            "droptracker_drops",
            [("item_name", 1)],
            {
                "name": "droptracker_drops_item_name_ci",
                "collation": {"locale": "en", "strength": 2},
            },
        ),
        ("osrs_items", [("normalized_name", 1)], {"name": "osrs_items_normalized_name"}),
        # Review context (feature 035): a team's drops on a tile, a player's drops on a tile,
        # and identical screenshot files.
        (
            "submissions",
            [("event_id", 1), ("team_id", 1), ("position", 1), ("submitted_at", -1)],
            {"name": "submissions_team_tile"},
        ),
        (
            "submissions",
            [("event_id", 1), ("player_id", 1), ("position", 1)],
            {"name": "submissions_player_tile"},
        ),
        # Team page (feature 050): a team's newest accepted drops.
        (
            "submissions",
            [("event_id", 1), ("team_id", 1), ("status", 1), ("reviewed_at", -1)],
            {"name": "submissions_team_recent"},
        ),
        (
            "submissions",
            [("event_id", 1), ("screenshot_sha256", 1)],
            {
                "name": "submissions_screenshot_sha256",
                "partialFilterExpression": {"screenshot_sha256": {"$exists": True}},
            },
        ),
        # Same-file duplicates among the extra images of a submission (feature 093).
        (
            "submissions",
            [("event_id", 1), ("more_screenshots.sha256", 1)],
            {
                "name": "submissions_more_screenshots_sha256",
                "partialFilterExpression": {"more_screenshots": {"$exists": True}},
            },
        ),
        ("osrs_items", [("batch", 1)], {"name": "osrs_items_batch"}),
        (
            "submissions",
            [("preverification_gate", 1)],
            {
                "name": "submissions_preverification_gate_unique",
                "unique": True,
                "partialFilterExpression": {"preverification_gate": {"$exists": True}},
            },
        ),
        (
            "event_infographics",
            [("event_id", 1), ("team_id", 1), ("position", 1)],
            {
                # One image per team and tile (feature 126).
                "name": "event_infographics_tile_unique",
                "unique": True,
                "partialFilterExpression": {"kind": "tile"},
            },
        ),
        (
            "event_infographics",
            [("event_id", 1), ("slot", 1)],
            {
                # One image per fixed place of the page (feature 127).
                "name": "event_infographics_slot_unique",
                "unique": True,
                "partialFilterExpression": {"kind": "fixed"},
            },
        ),
        (
            "event_infographics",
            [("event_id", 1), ("team_id", 1)],
            {
                # One logo per team (feature 132).
                "name": "event_infographics_logo_unique",
                "unique": True,
                "partialFilterExpression": {"kind": "logo"},
            },
        ),
        # Audit log (feature 059): newest first, per event or action, removed after expires_at.
        ("audit_log", [("at", -1), ("_id", -1)], {"name": "audit_log_at"}),
        ("audit_log", [("event_id", 1), ("at", -1)], {"name": "audit_log_event_at"}),
        ("audit_log", [("action", 1), ("at", -1)], {"name": "audit_log_action_at"}),
        ("audit_log", [("expires_at", 1)], {"name": "audit_log_expiry", "expireAfterSeconds": 0}),
        # Who works on which tile (feature 061): one mark per player and tile, gone after 7 days.
        (
            "tile_activity",
            [("event_id", 1), ("team_id", 1), ("player_id", 1), ("position", 1)],
            {"name": "tile_activity_unique", "unique": True},
        ),
        (
            "tile_activity",
            [("expires_at", 1)],
            {"name": "tile_activity_expiry", "expireAfterSeconds": 0},
        ),
    ]

    async def ensure_all(self, db: AsyncIOMotorDatabase) -> None:  # type: ignore[type-arg]
        log_event(logger, 20, "database_indexes_ensuring", count=len(self._definitions))
        for collection, keys, options in self._definitions:
            try:
                await db[collection].create_index(keys, **options)  # type: ignore[arg-type]
            except DuplicateKeyError as exc:
                if options.get("name") != "events_single_active_unique":
                    raise
                raise RuntimeError(
                    "Multiple legacy events are active. Explicitly finish the surplus events "
                    "before restarting the API; no event was changed automatically. "
                    "See docs/architecture/authentication.md (Operator recovery and upgrades)."
                ) from exc
        await db["players"].update_many(
            {"status": {"$exists": False}}, {"$set": {"status": "approved"}}
        )
        # The instructor role was removed in feature 064.
        await db["players"].update_many({"role": "instructor"}, {"$set": {"role": None}})
        # The card type ("kind") was removed in feature 066: categories group cards instead.
        await db["tile_cards"].update_many(
            {"revisions.kind": {"$exists": True}}, {"$unset": {"revisions.$[].kind": ""}}
        )
        await db["event_boards"].update_many(
            {"positions.card.kind": {"$exists": True}},
            {"$unset": {"positions.$[].card.kind": ""}},
        )
        await relink_orphaned_board_cards(db)
        log_event(logger, 20, "database_indexes_ready")
