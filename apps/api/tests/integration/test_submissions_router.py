from collections.abc import Iterator
from datetime import UTC, datetime
from unittest.mock import AsyncMock

import pytest
from httpx import AsyncClient

from app.main import app
from app.modules.auth.dependencies import get_auth_service
from app.modules.auth.schemas import CurrentUser
from app.modules.submissions.router import get_submission_service
from app.modules.submissions.schemas import SubmissionKind, SubmissionResponse, SubmissionStatus

EVENT_ID = "66d000000000000000000001"
ORIGIN = {"Origin": "http://localhost:5173"}


def response() -> SubmissionResponse:
    return SubmissionResponse(
        id="66d0000000000000000000aa",
        event_id=EVENT_ID,
        kind=SubmissionKind.DROP,
        status=SubmissionStatus.PENDING,
        position=1,
        row=1,
        column=1,
        card_id="c",
        card_revision=1,
        card_name="Vorkath",
        drop_key="skeletal-visage",
        drop_name="Skeletal Visage",
        progress_weight=2,
        quantity=1,
        note=None,
        submitted_at=datetime.now(UTC),
        reviewed_at=None,
        reviewer_name=None,
        rejection_reason=None,
        rejection_note=None,
    )


@pytest.fixture
def services() -> Iterator[tuple[AsyncMock, AsyncMock]]:
    auth, submissions = AsyncMock(), AsyncMock()
    auth.current_user.return_value = CurrentUser(
        id="66d000000000000000000002", discord_id="1", username="Hal", is_admin=False
    )
    submissions.submit.return_value = response()
    submissions.screenshot.return_value = ("https://bucket.example/signed", None, "image/png")

    async def auth_override() -> AsyncMock:
        return auth

    async def submissions_override() -> AsyncMock:
        return submissions

    app.dependency_overrides[get_auth_service] = auth_override
    app.dependency_overrides[get_submission_service] = submissions_override
    try:
        yield auth, submissions
    finally:
        app.dependency_overrides.pop(get_auth_service, None)
        app.dependency_overrides.pop(get_submission_service, None)


async def test_upload_route_accepts_screenshot_sized_multipart(
    client: AsyncClient, services: tuple[AsyncMock, AsyncMock]
) -> None:
    image = b"\x89PNG\r\n\x1a\n" + b"\x00" * 200_000
    result = await client.post(
        f"/events/{EVENT_ID}/submissions",
        data={"kind": "drop", "position": "1", "drop_key": "skeletal-visage"},
        files={"screenshot": ("proof.png", image, "image/png")},
        headers=ORIGIN,
    )

    assert result.status_code == 201
    args = services[1].submit.await_args.args
    assert args[0] == EVENT_ID and args[2] == SubmissionKind.DROP and args[3] == 1
    assert args[4] == "skeletal-visage" and args[6] == [image]


async def test_submit_route_takes_several_screenshots(
    client: AsyncClient, services: tuple[AsyncMock, AsyncMock]
) -> None:
    """093: the `screenshot` field repeated, in the order sent."""
    first, second = b"\x89PNG\r\n\x1a\n1", b"\x89PNG\r\n\x1a\n2"
    result = await client.post(
        f"/events/{EVENT_ID}/submissions",
        data={"kind": "preverification", "position": "2"},
        files=[
            ("screenshot", ("a.png", first, "image/png")),
            ("screenshot", ("b.png", second, "image/png")),
        ],
        headers=ORIGIN,
    )

    assert result.status_code == 201
    assert services[1].submit.await_args.args[6] == [first, second]


async def test_screenshot_by_index(
    client: AsyncClient, services: tuple[AsyncMock, AsyncMock]
) -> None:
    result = await client.get("/submissions/abc/screenshots/3")
    assert result.status_code == 307
    assert services[1].screenshot.await_args.args[2] == 3
    assert (await client.get("/submissions/abc/screenshots/-1")).status_code == 422


async def test_other_routes_keep_the_small_body_limit(
    client: AsyncClient, services: tuple[AsyncMock, AsyncMock]
) -> None:
    result = await client.post(
        "/admin/submissions/x/reject",
        content=b"{" + b" " * 200_000 + b"}",
        headers={**ORIGIN, "Content-Type": "application/json"},
    )
    assert result.status_code == 413


async def test_upload_requires_a_trusted_origin(
    client: AsyncClient, services: tuple[AsyncMock, AsyncMock]
) -> None:
    result = await client.post(
        f"/events/{EVENT_ID}/submissions",
        data={"kind": "drop", "position": "1"},
        files={"screenshot": ("proof.png", b"x", "image/png")},
        headers={"Origin": "https://evil.example"},
    )
    assert result.status_code == 403
    services[1].submit.assert_not_awaited()


async def test_screenshot_redirects_to_a_signed_url(
    client: AsyncClient, services: tuple[AsyncMock, AsyncMock]
) -> None:
    result = await client.get("/submissions/abc/screenshot")
    assert result.status_code == 307
    assert result.headers["location"] == "https://bucket.example/signed"


async def test_review_routes_let_the_service_check_team_reviewers_but_revert_is_admin_only(
    client: AsyncClient, services: tuple[AsyncMock, AsyncMock]
) -> None:
    # Captains and reviewers aren't admins (064): the service decides per event and team.
    services[1].accept.return_value = response()
    assert (await client.post("/admin/submissions/x/accept", headers=ORIGIN)).status_code == 200
    assert services[1].accept.await_args.args[1].is_admin is False
    revert = await client.post(
        "/admin/submissions/x/revert", json={"reason": "item_mismatch"}, headers=ORIGIN
    )
    assert revert.status_code == 403
    services[1].revert.assert_not_awaited()
    reopen = await client.post("/admin/submissions/x/revert-rejection", headers=ORIGIN)
    assert reopen.status_code == 403
    services[1].revert_rejection.assert_not_awaited()


async def test_screenshot_can_be_added_with_a_screenshot_sized_upload(
    client: AsyncClient, services: tuple[AsyncMock, AsyncMock]
) -> None:
    services[1].attach_screenshot.return_value = response()
    image = b"\x89PNG\r\n\x1a\n" + b"\x00" * 200_000
    result = await client.post(
        "/submissions/abc/screenshot",
        files={"screenshot": ("proof.png", image, "image/png")},
        headers=ORIGIN,
    )

    assert result.status_code == 200
    assert services[1].attach_screenshot.await_args.args[0] == "abc"
    assert services[1].attach_screenshot.await_args.args[2] == image


async def test_reviewers_hold_and_release_but_putting_back_on_hold_is_admin_only(
    client: AsyncClient, services: tuple[AsyncMock, AsyncMock]
) -> None:
    """119: hold follows accept/reject access; the revert branch follows the reverts."""
    services[1].hold.return_value = response()
    services[1].release.return_value = response()
    held = await client.post(
        "/admin/submissions/x/hold", json={"note": "gold ring ruling"}, headers=ORIGIN
    )
    assert held.status_code == 200
    assert services[1].hold.await_args.args[1].note == "gold ring ruling"
    assert (await client.post("/admin/submissions/x/hold", headers=ORIGIN)).status_code == 200
    assert services[1].hold.await_args.args[1].note is None
    assert (await client.post("/admin/submissions/x/release", headers=ORIGIN)).status_code == 200
    back = await client.post("/admin/submissions/x/revert-to-hold", headers=ORIGIN)
    assert back.status_code == 403
    services[1].revert_to_hold.assert_not_awaited()


async def test_submit_route_reads_the_screenshot_answers(
    client: AsyncClient, services: tuple[AsyncMock, AsyncMock]
) -> None:
    """120: answers come as one JSON form field; bad answers are a 422."""
    answers = '{"platform": "mobile", "drop_proof": ["none"], "bingo_proof": ["character_summary"]}'
    form = {"kind": "drop", "position": "1", "drop_key": "x", "note": "no message"}
    image = ("screenshot", ("a.png", b"\x89PNG\r\n\x1a\n", "image/png"))
    sent = await client.post(
        f"/events/{EVENT_ID}/submissions",
        data={**form, "proof": answers},
        files=[image],
        headers=ORIGIN,
    )
    assert sent.status_code == 201
    assert services[1].submit.await_args.kwargs["proof"].without_drop_message

    for bad in ('{"platform": "mobile"}', "not json"):
        refused = await client.post(
            f"/events/{EVENT_ID}/submissions",
            data={**form, "proof": bad},
            files=[image],
            headers=ORIGIN,
        )
        assert refused.status_code == 422
