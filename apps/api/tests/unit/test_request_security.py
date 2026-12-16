import re
from collections.abc import AsyncIterator
from unittest.mock import AsyncMock

import pytest
from httpx import AsyncClient
from pymongo.errors import PyMongoError
from starlette.requests import ClientDisconnect
from starlette.types import Receive, Scope, Send

from app.core.exceptions import AppException
from app.modules.security.middleware import RequestSafetyMiddleware
from app.modules.security.repository import RateLimitRepository
from app.modules.security.service import RequestLimiter


async def test_shared_rate_counter_rejects_excess_and_hashes_subject() -> None:
    repository = AsyncMock(spec=RateLimitRepository)
    repository.increment.side_effect = [1, 2, 3]
    limiter = RequestLimiter(repository)
    await limiter.check("mutation", "private-user-id", 2)
    await limiter.check("mutation", "private-user-id", 2)
    with pytest.raises(AppException) as result:
        await limiter.check("mutation", "private-user-id", 2)
    assert result.value.status_code == 429
    assert result.value.headers and int(result.value.headers["Retry-After"]) > 0
    assert "private-user-id" not in repository.increment.call_args.args[0]


async def test_rate_storage_failure_fails_closed() -> None:
    repository = AsyncMock(spec=RateLimitRepository)
    repository.increment.side_effect = PyMongoError("unavailable")
    with pytest.raises(AppException) as result:
        await RequestLimiter(repository).check("mutation", "user", 2)
    assert result.value.status_code == 503


def _stream(*chunks: bytes) -> AsyncMock:
    return AsyncMock(
        side_effect=[
            {"type": "http.request", "body": chunk, "more_body": index < len(chunks) - 1}
            for index, chunk in enumerate(chunks)
        ]
    )


async def _read_body(receive: Receive) -> bytes:
    body = b""
    while True:
        message = await receive()
        if message["type"] == "http.disconnect":
            raise ClientDisconnect()
        body += message.get("body", b"")
        if not message.get("more_body", False):
            return body


async def test_declared_oversized_body_is_rejected_before_application() -> None:
    app = AsyncMock()
    middleware = RequestSafetyMiddleware(app, max_body_bytes=4)
    send = AsyncMock()
    headers = [(b"content-length", b"5")]
    scope = {"type": "http", "method": "POST", "path": "/events", "headers": headers}
    await middleware(scope, _stream(b"12345"), send)
    app.assert_not_awaited()
    assert send.call_args_list[0].args[0]["status"] == 413


async def test_oversized_stream_is_stopped_while_the_route_reads_it() -> None:
    """123: the body is not buffered; going over the limit mid-stream still answers 413."""
    read: list[bytes] = []

    async def app(scope: Scope, receive: Receive, send: Send) -> None:
        read.append(await _read_body(receive))

    send = AsyncMock()
    scope = {"type": "http", "method": "POST", "path": "/events", "headers": []}
    await RequestSafetyMiddleware(app, max_body_bytes=4)(scope, _stream(b"123", b"45"), send)
    assert read == []
    assert send.call_args_list[0].args[0]["status"] == 413
    assert (b"cache-control", b"no-store") in send.call_args_list[0].args[0]["headers"]


async def test_body_under_the_limit_reaches_the_route_unchanged() -> None:
    read: list[bytes] = []

    async def app(scope: Scope, receive: Receive, send: Send) -> None:
        read.append(await _read_body(receive))

    scope = {"type": "http", "method": "POST", "path": "/events", "headers": []}
    await RequestSafetyMiddleware(app, max_body_bytes=4)(scope, _stream(b"12", b"34"), AsyncMock())
    assert read == [b"1234"]


async def test_chunked_body_over_the_limit_gets_413(client: AsyncClient) -> None:
    async def chunks() -> AsyncIterator[bytes]:
        for _ in range(3):
            yield b"x" * 30000

    response = await client.post("/events", content=chunks())
    assert response.status_code == 413
    assert response.json()["detail"] == "Request body too large"
    assert response.headers["Cache-Control"] == "no-store"


async def test_upload_routes_get_their_own_limits() -> None:
    """093: the site submit route takes a larger body than the other upload routes."""
    read: list[bytes] = []

    async def app(scope: Scope, receive: Receive, send: Send) -> None:
        read.append(await _read_body(receive))

    middleware = RequestSafetyMiddleware(
        app,
        max_body_bytes=4,
        upload_limits=[(re.compile(r"/one"), 6), (re.compile(r"/many"), 12)],
    )

    async def post(path: str, size: int) -> int | None:
        read.clear()
        send = AsyncMock()
        scope = {"type": "http", "method": "POST", "path": path, "headers": []}
        await middleware(scope, _stream(b"x" * size), send)
        return None if read else send.call_args_list[0].args[0]["status"]

    assert await post("/one", 6) is None
    assert await post("/one", 10) == 413
    assert await post("/many", 10) is None
    assert await post("/other", 5) == 413


async def test_large_body_and_private_headers(client: AsyncClient) -> None:
    response = await client.post("/events", content=b"x" * 65537)
    assert response.status_code == 413
    assert response.headers["Cache-Control"] == "no-store"
    assert response.headers["X-Content-Type-Options"] == "nosniff"
    assert response.headers["Referrer-Policy"] == "no-referrer"


async def test_auth_rate_rejection_ignores_forged_forwarded_ip(
    client: AsyncClient, request_limiter_override: AsyncMock
) -> None:
    request_limiter_override.check.side_effect = AppException(
        429, "Too many requests", headers={"Retry-After": "12"}
    )
    response = await client.get("/auth/discord/login", headers={"X-Forwarded-For": "forged"})
    assert response.status_code == 429
    assert response.headers["Retry-After"] == "12"
    assert request_limiter_override.check.call_args.args[1] == "127.0.0.1"
