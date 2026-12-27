"""What the end of bingo page shows of a profile (features 125, 127, 131)."""

from app.modules.profiles.models import ProfileDocument
from app.modules.profiles.schemas import ProgressionTier
from app.modules.profiles.tier import tier_info


def character_version(profile: ProfileDocument | None) -> str | None:
    image = profile.get("character") if profile else None
    return image["version"] if image else None


def shown_tier(profile: ProfileDocument | None) -> ProgressionTier | None:
    if not profile:
        return None
    return tier_info(profile.get("accounts", []), profile.get("tier_override")).tier
