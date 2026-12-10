"""Wise Old Man client (feature 021): read and track players, nothing else."""

from dataclasses import dataclass
from datetime import datetime
from time import monotonic
from typing import Any

import httpx

from app.core.config import Settings
from app.modules.profiles.schemas import COMBAT_SKILLS, normalize_rsn

NOT_FOUND_STATUS = 404
BAD_REQUEST_STATUS = 400
# WOM answers 400 with these codes when tracking an RSN that doesn't exist in OSRS.
NOT_FOUND_CODES = {"HISCORES_USERNAME_NOT_FOUND", "INVALID_USERNAME"}
APPROVED_NAME_CHANGE = "approved"
UNRANKED_KILLS = -1
EHB_RATES_TTL_SECONDS = 24 * 60 * 60
OVERALL_SKILL = "overall"


class WomUnavailableError(Exception):
    """WOM is down, slow or rate-limited: callers keep the last stats they have."""


@dataclass(frozen=True)
class WomStats:
    display_name: str
    total_level: int
    ehp: float
    ehb: float
    boss_kc: int
    combat: dict[str, int]
    # Every skill WOM reports (feature 032), keyed by WOM's skill name; "overall" excluded.
    skills: dict[str, int]
    # Kill count per boss with at least one kill (feature 039), keyed by WOM's boss name.
    bosses: dict[str, int]
    updated_at: datetime | None
    # WOM's player id, kept across approved name changes (feature 115).
    wom_id: int | None = None


def parse_player(data: dict[str, Any]) -> WomStats:
    snapshot = (data.get("latestSnapshot") or {}).get("data") or {}
    bosses = snapshot.get("bosses") or {}
    skills = snapshot.get("skills") or {}
    overall = skills.get("overall") or {}
    updated = data.get("updatedAt")
    return WomStats(
        display_name=str(data.get("displayName") or data.get("username") or ""),
        total_level=_level(overall),
        ehp=float(data.get("ehp") or 0),
        ehb=float(data.get("ehb") or 0),
        # Unranked bosses come back as -1 kills.
        boss_kc=sum(max(int(boss.get("kills", UNRANKED_KILLS)), 0) for boss in bosses.values()),
        combat={skill: _level(skills.get(skill)) for skill in COMBAT_SKILLS},
        skills={name: _level(value) for name, value in skills.items() if name != OVERALL_SKILL},
        bosses={
            name: int(boss.get("kills", UNRANKED_KILLS))
            for name, boss in bosses.items()
            if int(boss.get("kills", UNRANKED_KILLS)) > 0
        },
        updated_at=datetime.fromisoformat(updated.replace("Z", "+00:00")) if updated else None,
        wom_id=int(data["id"]) if data.get("id") is not None else None,
    )


def _level(skill: dict[str, Any] | None) -> int:
    return max(int((skill or {}).get("level") or 0), 0)


class WomClient:
    def __init__(self, settings: Settings, transport: httpx.AsyncBaseTransport | None = None):
        headers = {"User-Agent": settings.wom_user_agent}
        if settings.wom_api_key.get_secret_value():
            headers["x-api-key"] = settings.wom_api_key.get_secret_value()
        self._client = httpx.AsyncClient(
            base_url=settings.wom_base_url,
            headers=headers,
            timeout=settings.wom_timeout_seconds,
            transport=transport,
        )
        self._ehb_rates: tuple[float, list[tuple[str, float]]] | None = None

    async def player(self, rsn: str) -> WomStats | None:
        """Stats of a tracked player, or None when WOM doesn't know the RSN."""
        return await self._request("GET", rsn)

    async def track(self, rsn: str) -> WomStats | None:
        """Asks WOM to track/update the RSN; None when the RSN doesn't exist in OSRS."""
        return await self._request("POST", rsn)

    async def player_by_id(self, wom_id: int) -> WomStats | None:
        """Stats of the WOM player with this id under its current name (feature 115)."""
        return await self._read("GET", f"/players/id/{wom_id}")

    async def renamed(self, rsn: str) -> WomStats | None:
        """Stats of the player whose newest approved WOM name change left `rsn`; None without
        one (feature 115)."""
        query = {"username": rsn, "status": APPROVED_NAME_CHANGE}
        changes = await self._json("GET", "/names", query)
        wanted = normalize_rsn(rsn)
        player_id = next(
            (
                change["playerId"]
                for change in changes or []
                if normalize_rsn(str(change.get("oldName") or "")) == wanted
            ),
            None,
        )
        return await self.player_by_id(int(player_id)) if player_id is not None else None

    async def submit_name_change(self, old_rsn: str, new_rsn: str) -> None:
        """Tells WOM about a name change (feature 115); WOM refusing it (not tracked, duplicate,
        already pending) is fine because the new name is read on its own."""
        try:
            response = await self._client.post(
                "/names", json={"oldName": old_rsn, "newName": new_rsn}
            )
        except httpx.HTTPError as exc:
            raise WomUnavailableError(str(exc)) from exc
        if response.status_code >= 400 and response.status_code != BAD_REQUEST_STATUS:
            raise WomUnavailableError(f"WOM answered {response.status_code}")

    async def ironman_ehb_rates(self) -> list[tuple[str, float]]:
        """(boss metric, ironman kills per hour) from WOM's EHB rates (feature 060), cached for a
        day because they change only with WOM releases."""
        now = monotonic()
        if self._ehb_rates is not None and now - self._ehb_rates[0] < EHB_RATES_TTL_SECONDS:
            return self._ehb_rates[1]
        try:
            response = await self._client.get(
                "/efficiency/rates", params={"metric": "ehb", "type": "ironman"}
            )
        except httpx.HTTPError as exc:
            raise WomUnavailableError(str(exc)) from exc
        if response.status_code >= 400:
            raise WomUnavailableError(f"WOM answered {response.status_code}")
        rates = [
            (str(item["boss"]), float(item["rate"]))
            for item in response.json()
            if float(item.get("rate") or 0) > 0
        ]
        self._ehb_rates = (now, rates)
        return rates

    async def close(self) -> None:
        await self._client.aclose()

    async def _request(self, method: str, rsn: str) -> WomStats | None:
        return await self._read(method, f"/players/{rsn}")

    async def _read(self, method: str, path: str) -> WomStats | None:
        data = await self._json(method, path)
        return parse_player(data) if data is not None else None

    async def _json(self, method: str, path: str, params: dict[str, str] | None = None) -> Any:
        """WOM's JSON answer; None when WOM doesn't know the player."""
        try:
            response = await self._client.request(method, path, params=params)
        except httpx.HTTPError as exc:
            raise WomUnavailableError(str(exc)) from exc
        if response.status_code == NOT_FOUND_STATUS:
            return None
        if response.status_code == BAD_REQUEST_STATUS and _error_code(response) in NOT_FOUND_CODES:
            return None
        if response.status_code >= 400:
            raise WomUnavailableError(f"WOM answered {response.status_code}")
        return response.json()


def _error_code(response: httpx.Response) -> str | None:
    try:
        code = response.json().get("code")
    except ValueError:
        return None
    return code if isinstance(code, str) else None
