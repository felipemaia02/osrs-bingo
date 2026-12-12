"""Feature 120: "Check your screenshot" answers on drops sent from the site."""

from typing import Any

import pytest
from pydantic import ValidationError

from app.core.exceptions import AppException
from app.modules.submissions.schemas import ProofChecklist, SubmissionKind
from tests.unit.test_submissions_service import (
    EVENT_ID,
    PNG,
    USER,
    deps,  # noqa: F401  (fixture)
)

ANSWERS = {
    "platform": "desktop",
    "drop_proof": ["game_message", "clan_broadcast", "game_message"],
    "bingo_proof": ["character_summary", "wom_plugin"],
}


def checklist(**changes: Any) -> ProofChecklist:
    return ProofChecklist.model_validate({**ANSWERS, **changes})


def test_answers_are_known_and_unique() -> None:
    assert checklist().drop_proof == ["game_message", "clan_broadcast"]
    assert not checklist().without_drop_message
    assert checklist(drop_proof=["none"]).without_drop_message


@pytest.mark.parametrize(
    "changes",
    [
        {"drop_proof": []},
        {"bingo_proof": []},
        {"drop_proof": ["none", "game_message"]},
        {"platform": "mobile"},  # the Wise Old Man plugin is RuneLite only
        {"drop_proof": ["screenshot_of_my_bank"]},
        {"platform": "tablet"},
    ],
)
def test_inconsistent_answers_are_refused(changes: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        checklist(**changes)


async def send(
    deps: dict[str, Any],  # noqa: F811
    proof: ProofChecklist,
    note: str | None,
    kind: str = "drop",
) -> Any:
    drop_key = "skeletal-visage" if kind == "drop" else None
    return await deps["service"].submit(
        str(EVENT_ID),
        USER,
        SubmissionKind(kind),
        1 if kind == "drop" else 2,
        drop_key,
        note,
        [PNG],
        proof=proof,
    )


async def test_the_answers_are_stored_and_returned(deps: dict[str, Any]) -> None:  # noqa: F811
    result = await send(deps, checklist(), None)

    document = deps["submissions"].insert.await_args.args[0]
    assert document["proof_checklist"] == {
        "platform": "desktop",
        "drop_proof": ["game_message", "clan_broadcast"],
        "bingo_proof": ["character_summary", "wom_plugin"],
    }
    assert result.proof_checklist == checklist()


async def test_no_drop_message_needs_a_note(deps: dict[str, Any]) -> None:  # noqa: F811
    with pytest.raises(AppException, match="why there's no drop message"):
        await send(deps, checklist(drop_proof=["none"]), "   ")
    deps["submissions"].insert.assert_not_awaited()

    await send(deps, checklist(drop_proof=["none"]), "Mobile, crystal seed: no message")
    assert deps["submissions"].insert.await_args.args[0]["note"] == (
        "Mobile, crystal seed: no message"
    )


async def test_preverifications_answer_no_questions(deps: dict[str, Any]) -> None:  # noqa: F811
    with pytest.raises(AppException, match="Only drops"):
        await send(deps, checklist(), None, kind="preverification")
