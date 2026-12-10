from __future__ import annotations

import re
from builtins import list as builtin_list
from collections.abc import Mapping, Sequence
from datetime import UTC, datetime
from typing import Any, cast

from bson import ObjectId
from bson.errors import InvalidId
from motor.motor_asyncio import AsyncIOMotorDatabase
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.modules.balance.kc import kc_expression
from app.modules.balance.repository import BossKcSettingsRepository
from app.modules.events.repository import EVENTS_COLLECTION
from app.modules.events.schemas import EventStatus
from app.modules.players.models import (
    NewRegistration,
    PlayerDocument,
    RosterDocument,
    TeamExperience,
)
from app.modules.players.schemas import (
    BuyInStatus,
    ParticipantRole,
    PlayerUpdate,
    RegistrationStatus,
)

PLAYERS_COLLECTION = "players"
USERS_COLLECTION = "users"
PROFILES_COLLECTION = "player_profiles"


class CaptainTakenError(Exception):
    """The team already has a captain (unique partial index, feature 023)."""


def _experience_stages(excluded: builtin_list[str]) -> builtin_list[dict[str, Any]]:
    """Adds the player's current profile totals (feature 021 rule) to registrations made
    with an account (feature 022); nickname registrations get None. Boss KC leaves out the
    excluded bosses and the raids, which get their own total (feature 039)."""
    accounts = {"$ifNull": [{"$first": "$profile.accounts"}, []]}
    counted = {
        "$filter": {
            "input": accounts,
            "as": "account",
            "cond": {
                "$and": [
                    {"$ne": ["$$account.wom_status", "not_found"]},
                    {"$ne": [{"$ifNull": ["$$account.boss_kc", None]}, None]},
                ]
            },
        }
    }
    joined = {"$ne": [{"$ifNull": ["$account_id", None]}, None]}
    # The account playing the bingo (feature 081), when WOM has it and its boss KC is stored.
    bingo_account = {
        "$first": {
            "$filter": {
                "input": "$counted_accounts",
                "as": "account",
                "cond": {"$eq": ["$$account.id", "$account_id"]},
            }
        }
    }
    has_bingo_account = {"$ne": [{"$type": "$bingo_account"}, "missing"]}
    return [
        {
            "$lookup": {
                "from": PROFILES_COLLECTION,
                "localField": "user_id",
                "foreignField": "_id",
                "as": "profile",
            }
        },
        {"$addFields": {"counted_accounts": counted}},
        {"$addFields": {"bingo_account": bingo_account}},
        {
            "$addFields": {
                "bingo_kc": kc_expression("$bingo_account", excluded),
                "account_kc": {
                    "$map": {
                        "input": "$counted_accounts",
                        "as": "account",
                        "in": kc_expression("$$account", excluded),
                    }
                },
            }
        },
        {
            "$addFields": {
                "boss_kc_total": {"$cond": [joined, {"$sum": "$account_kc.boss"}, None]},
                "raids_kc_total": {"$cond": [joined, {"$sum": "$account_kc.raids"}, None]},
                "ehb_total": {
                    "$cond": [joined, {"$round": [{"$sum": "$counted_accounts.ehb"}, 2]}, None]
                },
                "account_boss_kc": {"$cond": [has_bingo_account, "$bingo_kc.boss", None]},
                "account_raids_kc": {"$cond": [has_bingo_account, "$bingo_kc.raids", None]},
                "account_ehb": {
                    "$cond": [
                        has_bingo_account,
                        {"$round": [{"$ifNull": ["$bingo_account.ehb", 0]}, 2]},
                        None,
                    ]
                },
                "account_count": {"$cond": [joined, {"$size": accounts}, None]},
                "profile_accounts": {"$cond": [joined, accounts, []]},
                "timezone": {"$first": "$profile.timezone"},
                "tier_override": {"$first": "$profile.tier_override"},
            }
        },
        {
            "$project": {
                "profile": 0,
                "counted_accounts": 0,
                "account_kc": 0,
                "bingo_account": 0,
                "bingo_kc": 0,
            }
        },
    ]


def _clear_captain(team: Any) -> dict[str, Any]:
    """Pipeline value: keeps the role unless it's captain and the team changes (BR-003)."""
    moved = {"$and": [{"$eq": ["$role", ParticipantRole.CAPTAIN]}, {"$ne": ["$team_id", team]}]}
    return {"$cond": [moved, None, {"$ifNull": ["$role", None]}]}


class PlayerRepository:
    def __init__(self, database: AsyncIOMotorDatabase) -> None:  # type: ignore[type-arg]
        self._collection = database[PLAYERS_COLLECTION]
        self._events = database[EVENTS_COLLECTION]
        self._kc_settings = BossKcSettingsRepository(database)

    async def create(
        self, event_id: str, registration: NewRegistration, user_id: str
    ) -> PlayerDocument | None:
        event_object_id = self._object_id(event_id)
        user_object_id = self._object_id(user_id)
        if event_object_id is None or user_object_id is None:
            return None
        document = self._new_document(ObjectId(), event_object_id, user_object_id, registration)
        try:
            await self._collection.insert_one(document)
        except DuplicateKeyError:
            return None
        return document

    async def rejoin(
        self, event_id: str, player_id: str, registration: NewRegistration, user_id: str
    ) -> PlayerDocument | None:
        """Turns a removed registration into a fresh pending one (feature 047).

        The document is replaced, not inserted, because a user has one per event."""
        event_object_id, player_object_id = self._object_id(event_id), self._object_id(player_id)
        user_object_id = self._object_id(user_id)
        if event_object_id is None or player_object_id is None or user_object_id is None:
            return None
        document = self._new_document(
            player_object_id, event_object_id, user_object_id, registration
        )
        try:
            result = await self._collection.replace_one(
                {
                    "_id": player_object_id,
                    "event_id": event_object_id,
                    "user_id": user_object_id,
                    "status": RegistrationStatus.REMOVED,
                },
                document,
            )
        except DuplicateKeyError:
            return None
        return document if result.modified_count else None

    def _new_document(
        self,
        player_id: ObjectId,
        event_id: ObjectId,
        user_id: ObjectId,
        registration: NewRegistration,
    ) -> PlayerDocument:
        now = datetime.now(UTC)
        return {
            "_id": player_id,
            "event_id": event_id,
            "team_id": None,
            "user_id": user_id,
            "status": RegistrationStatus.PENDING,
            "display_name": registration.display_name,
            "normalized_display_name": self._normalize(registration.display_name),
            "account_id": registration.account_id,
            "activity": registration.activity,
            "teammate_ids": [ObjectId(item) for item in registration.teammate_ids],
            "agreements_accepted_at": now,
            "joined_late": registration.joined_late,
            "buy_in": {"status": BuyInStatus.PENDING, "admin_id": None, "updated_at": now},
            "created_at": now,
            "updated_at": now,
        }

    async def get(self, event_id: str, player_id: str) -> PlayerDocument | None:
        event_object_id = self._object_id(event_id)
        player_object_id = self._object_id(player_id)
        if event_object_id is None or player_object_id is None:
            return None
        return cast(
            PlayerDocument | None,
            await self._collection.find_one({"_id": player_object_id, "event_id": event_object_id}),
        )

    async def page(
        self,
        event_id: str,
        *,
        status: RegistrationStatus | None,
        assigned: bool | None,
        search: str,
        team_id: str | None,
        offset: int,
        limit: int,
    ) -> tuple[builtin_list[RosterDocument], int]:
        """A page of registrations with their Discord username and profile experience, highest
        EHB first; search matches either name."""
        match: dict[str, Any] = {
            "event_id": self._object_id(event_id),
            "status": status
            if status
            else {"$in": [RegistrationStatus.PENDING, RegistrationStatus.APPROVED]},
        }
        if assigned is not None:
            match["team_id"] = {"$ne": None} if assigned else None
        if team_id:
            match["team_id"] = self._object_id(team_id)
        pipeline: builtin_list[dict[str, Any]] = [
            {"$match": match},
            {
                "$lookup": {
                    "from": USERS_COLLECTION,
                    "localField": "user_id",
                    "foreignField": "_id",
                    "as": "discord_user",
                }
            },
            {"$addFields": {"discord_username": {"$first": "$discord_user.username"}}},
            {"$project": {"discord_user": 0}},
        ]
        if search.strip():
            pipeline.append(
                {
                    "$match": {
                        "$or": [
                            {
                                "normalized_display_name": {
                                    "$regex": re.escape(self._normalize(search))
                                }
                            },
                            {
                                "discord_username": {
                                    "$regex": re.escape(search.strip()),
                                    "$options": "i",
                                }
                            },
                        ]
                    }
                }
            )
        pipeline.extend(_experience_stages(await self._kc_settings.excluded()))
        pipeline.append(
            {
                "$facet": {
                    "items": [
                        {"$sort": {"ehb_total": -1, "normalized_display_name": 1, "_id": 1}},
                        {"$skip": offset},
                        {"$limit": limit},
                        *self._row_lookups(),
                    ],
                    "total": [{"$count": "value"}],
                }
            }
        )
        results = await self._collection.aggregate(pipeline).to_list(length=1)
        page = results[0] if results else {"items": [], "total": []}
        total = page["total"][0]["value"] if page["total"] else 0
        return cast(builtin_list[RosterDocument], page["items"]), int(total)

    async def approved_with_discord(self, event_id: str) -> builtin_list[dict[str, Any]]:
        """The event's approved registrations with their Discord ID and username (048 r2)."""
        pipeline: builtin_list[dict[str, Any]] = [
            {
                "$match": {
                    "event_id": self._object_id(event_id),
                    "status": RegistrationStatus.APPROVED,
                }
            },
            {
                "$lookup": {
                    "from": USERS_COLLECTION,
                    "localField": "user_id",
                    "foreignField": "_id",
                    "as": "discord_user",
                }
            },
            {"$unwind": "$discord_user"},
            {
                "$project": {
                    "_id": 0,
                    "display_name": 1,
                    "team_id": 1,
                    "role": 1,
                    "discord_id": "$discord_user.discord_id",
                    "discord_username": "$discord_user.username",
                }
            },
        ]
        return await self._collection.aggregate(pipeline).to_list(length=None)

    @staticmethod
    def _row_lookups() -> builtin_list[dict[str, Any]]:
        """Names for wanted teammates (users + profiles) and the buy-in's receiving admin."""
        return [
            {
                "$lookup": {
                    "from": USERS_COLLECTION,
                    "localField": "teammate_ids",
                    "foreignField": "_id",
                    "as": "mate_users",
                    "pipeline": [{"$project": {"username": 1}}],
                }
            },
            {
                "$lookup": {
                    "from": PROFILES_COLLECTION,
                    "localField": "teammate_ids",
                    "foreignField": "_id",
                    "as": "mate_profiles",
                    "pipeline": [{"$project": {"accounts.rsn": 1, "accounts.is_main": 1}}],
                }
            },
            {
                "$lookup": {
                    "from": USERS_COLLECTION,
                    "localField": "buy_in.admin_id",
                    "foreignField": "_id",
                    "as": "buy_in_admin",
                    "pipeline": [{"$project": {"username": 1}}],
                }
            },
        ]

    async def event_ids_for_user(self, user_id: str) -> builtin_list[ObjectId]:
        """Events where the user has a pending or approved registration (feature 026)."""
        user_object_id = self._object_id(user_id)
        if user_object_id is None:
            return []
        ids = await self._collection.distinct(
            "event_id",
            {
                "user_id": user_object_id,
                "status": {"$in": [RegistrationStatus.PENDING, RegistrationStatus.APPROVED]},
            },
        )
        return builtin_list(ids)

    async def approved_with_team(self, event_id: str) -> builtin_list[PlayerDocument]:
        """Registrations that can score: approved and on a team (feature 030)."""
        cursor = self._collection.find(
            {
                "event_id": self._object_id(event_id),
                "status": RegistrationStatus.APPROVED,
                "team_id": {"$ne": None},
            }
        )
        return [cast(PlayerDocument, document) async for document in cursor]

    async def captains(self, event_id: str) -> builtin_list[RosterDocument]:
        """Approved captains with their profile experience (feature 024)."""
        pipeline: builtin_list[dict[str, Any]] = [
            {
                "$match": {
                    "event_id": self._object_id(event_id),
                    "status": RegistrationStatus.APPROVED,
                    "role": ParticipantRole.CAPTAIN,
                }
            },
            *_experience_stages(await self._kc_settings.excluded()),
        ]
        return cast(
            builtin_list[RosterDocument],
            await self._collection.aggregate(pipeline).to_list(length=None),
        )

    async def team_experience(self, event_id: str) -> builtin_list[TeamExperience]:
        """Per team: approved players, their profile totals and the captain (feature 023)."""
        pipeline: builtin_list[dict[str, Any]] = [
            {
                "$match": {
                    "event_id": self._object_id(event_id),
                    "status": RegistrationStatus.APPROVED,
                    "team_id": {"$ne": None},
                }
            },
            *_experience_stages(await self._kc_settings.excluded()),
            {
                "$group": {
                    "_id": "$team_id",
                    "player_count": {"$sum": 1},
                    "boss_kc_total": {"$sum": {"$ifNull": ["$boss_kc_total", 0]}},
                    "raids_kc_total": {"$sum": {"$ifNull": ["$raids_kc_total", 0]}},
                    "ehb_total": {"$sum": {"$ifNull": ["$ehb_total", 0]}},
                    "captains": {
                        "$push": {
                            "$cond": [
                                {"$eq": ["$role", ParticipantRole.CAPTAIN]},
                                "$display_name",
                                "$$REMOVE",
                            ]
                        }
                    },
                }
            },
        ]
        return cast(
            builtin_list[TeamExperience],
            await self._collection.aggregate(pipeline).to_list(length=None),
        )

    async def set_participation(
        self,
        event_id: str,
        player_id: str,
        *,
        role: ParticipantRole | None,
        team_id: ObjectId | None,
        buy_in: dict[str, Any] | None,
        bosses: builtin_list[str] | None = None,
    ) -> PlayerDocument | None:
        """Sets role (and buy-in and bosses when given) while the registration is still
        approved and on the same team; None when it changed meanwhile."""
        changes: dict[str, Any] = {"role": role, "updated_at": datetime.now(UTC)}
        if buy_in is not None:
            changes["buy_in"] = buy_in
        if bosses is not None:
            changes["bosses"] = bosses
        query: dict[str, Any] = {
            "_id": self._object_id(player_id),
            "event_id": self._object_id(event_id),
            "status": {"$in": [RegistrationStatus.PENDING, RegistrationStatus.APPROVED]},
        }
        if role is not None:
            query["status"] = RegistrationStatus.APPROVED
            query["team_id"] = team_id
        try:
            document = await self._collection.find_one_and_update(
                query, {"$set": changes}, return_document=ReturnDocument.AFTER
            )
        except DuplicateKeyError as exc:
            raise CaptainTakenError from exc
        return cast(PlayerDocument | None, document)

    async def approve_selected(self, event_id: str, player_ids: builtin_list[str]) -> int:
        """Approves listed registrations that are still pending; returns how many changed."""
        return await self._update_selected(
            event_id,
            player_ids,
            {"status": RegistrationStatus.PENDING},
            {"status": RegistrationStatus.APPROVED},
        )

    async def assign_selected(
        self,
        event_id: str,
        player_ids: builtin_list[str],
        team_id: str,
        only_without_team: bool = False,
    ) -> tuple[int, int]:
        """Assigns approved players to a team; returns (changed, already in that team)."""
        team_object_id = self._object_id(team_id)
        object_ids = [oid for oid in map(self._object_id, player_ids) if oid is not None]
        event_object_id = self._object_id(event_id)
        if event_object_id is None or team_object_id is None or not object_ids:
            return 0, 0
        scope = {"_id": {"$in": object_ids}, "event_id": event_object_id}
        already = await self._collection.count_documents(
            {**scope, "status": RegistrationStatus.APPROVED, "team_id": team_object_id}
        )
        now = datetime.now(UTC)
        result = await self._collection.update_many(
            {
                **scope,
                "status": RegistrationStatus.APPROVED,
                "team_id": None if only_without_team else {"$ne": team_object_id},
            },
            [
                {
                    "$set": {
                        "role": _clear_captain(team_object_id),
                        "team_id": team_object_id,
                        "team_assigned_at": now,
                        "updated_at": now,
                    }
                }
            ],
        )
        return int(result.modified_count), int(already)

    async def apply_draft_move(
        self, event_id: str, player_id: str, from_team_id: str | None, team_id: str | None
    ) -> bool:
        """One draft-board change (feature 076): only for an approved non-captain still on
        `from_team_id`. Returns whether it was applied."""
        event_object_id, player_object_id = self._object_id(event_id), self._object_id(player_id)
        if event_object_id is None or player_object_id is None:
            return False
        from_team = self._object_id(from_team_id) if from_team_id else None
        team = self._object_id(team_id) if team_id else None
        now = datetime.now(UTC)
        result = await self._collection.update_one(
            {
                "_id": player_object_id,
                "event_id": event_object_id,
                "status": RegistrationStatus.APPROVED,
                "team_id": from_team,
                "role": {"$ne": ParticipantRole.CAPTAIN},
            },
            {
                "$set": {
                    "team_id": team,
                    "team_assigned_at": now if team else None,
                    "updated_at": now,
                }
            },
        )
        return bool(result.modified_count)

    async def remove_selected(
        self, event_id: str, player_ids: builtin_list[str], only_without_team: bool = False
    ) -> int:
        """Soft-removes listed pending/approved registrations, clearing their team."""
        return await self._update_selected(
            event_id,
            player_ids,
            {
                "status": {"$in": [RegistrationStatus.PENDING, RegistrationStatus.APPROVED]},
                **({"team_id": None} if only_without_team else {}),
            },
            {"status": RegistrationStatus.REMOVED, "team_id": None},
        )

    async def _update_selected(
        self,
        event_id: str,
        player_ids: builtin_list[str],
        state: dict[str, Any],
        changes: dict[str, Any],
    ) -> int:
        object_ids = [oid for oid in map(self._object_id, player_ids) if oid is not None]
        event_object_id = self._object_id(event_id)
        if event_object_id is None or not object_ids:
            return 0
        if "team_id" in changes:
            changes = {"role": _clear_captain(changes["team_id"]), **changes}
        result = await self._collection.update_many(
            {"_id": {"$in": object_ids}, "event_id": event_object_id, **state},
            [{"$set": {**changes, "updated_at": datetime.now(UTC)}}],
        )
        return int(result.modified_count)

    async def counts(self, event_id: str) -> dict[str, int]:
        base = {"event_id": self._object_id(event_id)}
        pending = await self._collection.count_documents(
            {**base, "status": RegistrationStatus.PENDING}
        )
        unassigned = await self._collection.count_documents(
            {**base, "status": RegistrationStatus.APPROVED, "team_id": None}
        )
        assigned = await self._collection.count_documents(
            {**base, "status": RegistrationStatus.APPROVED, "team_id": {"$ne": None}}
        )
        return {"pending": int(pending), "unassigned": int(unassigned), "assigned": int(assigned)}

    async def update(
        self, event_id: str, player_id: str, payload: PlayerUpdate, only_without_team: bool = False
    ) -> PlayerDocument | None:
        event_object_id = self._object_id(event_id)
        player_object_id = self._object_id(player_id)
        team_object_id = self._object_id(payload.team_id) if payload.team_id else None
        if event_object_id is None or player_object_id is None:
            return None
        document = await self._collection.find_one_and_update(
            {
                "_id": player_object_id,
                "event_id": event_object_id,
                "status": RegistrationStatus.APPROVED,
                # During the event only players still without a team can be placed (037).
                **({"team_id": None} if only_without_team else {}),
            },
            [
                {
                    "$set": {
                        "role": _clear_captain(team_object_id),
                        "team_id": team_object_id,
                        "team_assigned_at": datetime.now(UTC) if team_object_id else None,
                        "updated_at": datetime.now(UTC),
                    }
                }
            ],
            return_document=ReturnDocument.AFTER,
        )
        return cast(PlayerDocument | None, document)

    async def rename_account(self, user_id: str, account_id: str, rsn: str) -> None:
        """The account's registrations (pending or approved) in events not finished take its new
        RSN (feature 115); finished events keep the name they were played with."""
        user_object_id = self._object_id(user_id)
        if user_object_id is None:
            return
        open_events = await self._events.distinct("_id", {"status": {"$ne": EventStatus.FINISHED}})
        await self._collection.update_many(
            {
                "user_id": user_object_id,
                "account_id": account_id,
                "event_id": {"$in": open_events},
                "status": {"$in": [RegistrationStatus.PENDING, RegistrationStatus.APPROVED]},
            },
            {
                "$set": {
                    "display_name": rsn,
                    "normalized_display_name": self._normalize(rsn),
                    "updated_at": datetime.now(UTC),
                }
            },
        )

    async def get_many(self, player_ids: builtin_list[ObjectId]) -> dict[ObjectId, PlayerDocument]:
        if not player_ids:
            return {}
        cursor = self._collection.find({"_id": {"$in": player_ids}})
        return {document["_id"]: cast(PlayerDocument, document) async for document in cursor}

    async def ids_named_like(self, event_id: str, text: str) -> builtin_list[ObjectId]:
        """Players of the event whose name contains the text (review search, feature 035)."""
        object_id = self._object_id(event_id)
        if object_id is None or not text.strip():
            return []
        cursor = self._collection.find(
            {
                "event_id": object_id,
                "normalized_display_name": {"$regex": re.escape(self._normalize(text))},
            },
            {"_id": 1},
        )
        return [document["_id"] async for document in cursor]

    async def list_assigned(self, event_id: str) -> builtin_list[PlayerDocument]:
        """Approved players that have a team, sorted by name."""
        object_id = self._object_id(event_id)
        if object_id is None:
            return []
        cursor = self._collection.find(
            {"event_id": object_id, "status": "approved", "team_id": {"$ne": None}}
        ).sort("normalized_display_name", 1)
        return cast(builtin_list[PlayerDocument], await cursor.to_list(length=None))

    async def get_for_user(self, event_id: str, user_id: str) -> PlayerDocument | None:
        event_object_id, user_object_id = self._object_id(event_id), self._object_id(user_id)
        if event_object_id is None or user_object_id is None:
            return None
        return cast(
            PlayerDocument | None,
            await self._collection.find_one(
                {"event_id": event_object_id, "user_id": user_object_id}
            ),
        )

    async def approve(
        self, event_id: str, player_id: str, role: ParticipantRole | None = None
    ) -> PlayerDocument | None:
        event_object_id, player_object_id = self._object_id(event_id), self._object_id(player_id)
        if event_object_id is None or player_object_id is None:
            return None
        changes: dict[str, Any] = {
            "status": RegistrationStatus.APPROVED,
            "updated_at": datetime.now(UTC),
        }
        if role is not None:
            changes["role"] = role
        return cast(
            PlayerDocument | None,
            await self._collection.find_one_and_update(
                {
                    "_id": player_object_id,
                    "event_id": event_object_id,
                    "status": RegistrationStatus.PENDING,
                },
                {"$set": changes},
                return_document=ReturnDocument.AFTER,
            ),
        )

    async def approve_all(self, event_id: str) -> int:
        event_object_id = self._object_id(event_id)
        if event_object_id is None:
            return 0
        result = await self._collection.update_many(
            {"event_id": event_object_id, "status": RegistrationStatus.PENDING},
            {"$set": {"status": RegistrationStatus.APPROVED, "updated_at": datetime.now(UTC)}},
        )
        return int(result.modified_count)

    async def remove(
        self, event_id: str, player_id: str, only_without_team: bool = False
    ) -> PlayerDocument | None:
        event_object_id, player_object_id = self._object_id(event_id), self._object_id(player_id)
        if event_object_id is None or player_object_id is None:
            return None
        return cast(
            PlayerDocument | None,
            await self._collection.find_one_and_update(
                {
                    "_id": player_object_id,
                    "event_id": event_object_id,
                    "status": {"$in": [RegistrationStatus.PENDING, RegistrationStatus.APPROVED]},
                    **({"team_id": None} if only_without_team else {}),
                },
                [
                    {
                        "$set": {
                            "role": _clear_captain(None),
                            "status": RegistrationStatus.REMOVED,
                            "team_id": None,
                            "updated_at": datetime.now(UTC),
                        }
                    }
                ],
                return_document=ReturnDocument.AFTER,
            ),
        )

    async def count_by_team_ids(self, team_ids: builtin_list[ObjectId]) -> dict[ObjectId, int]:
        if not team_ids:
            return {}
        pipeline: Sequence[Mapping[str, Any]] = [
            {"$match": {"team_id": {"$in": team_ids}, "status": RegistrationStatus.APPROVED}},
            {"$group": {"_id": "$team_id", "count": {"$sum": 1}}},
        ]
        return {item["_id"]: item["count"] async for item in self._collection.aggregate(pipeline)}

    @staticmethod
    def _normalize(value: str) -> str:
        return " ".join(value.split()).casefold()

    @staticmethod
    def _object_id(value: str | None) -> ObjectId | None:
        if value is None:
            return None
        try:
            return ObjectId(value)
        except (InvalidId, TypeError):
            return None
