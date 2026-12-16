import re
from collections.abc import Sequence

from starlette.datastructures import Headers, MutableHeaders
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

BODY_TOO_LARGE_DETAIL = "Request body too large"
PAYLOAD_TOO_LARGE = 413


class RequestSafetyMiddleware:
    def __init__(
        self,
        app: ASGIApp,
        max_body_bytes: int,
        upload_limits: Sequence[tuple[re.Pattern[str], int]] = (),
    ) -> None:
        self._app = app
        self._max_body_bytes = max_body_bytes
        # Upload routes (screenshots) get a larger limit each; every other route keeps the
        # default.
        self._upload_limits = [
            (pattern, max(limit, max_body_bytes)) for pattern, limit in upload_limits
        ]

    def _limit(self, scope: Scope) -> int:
        for pattern, limit in self._upload_limits:
            if pattern.fullmatch(scope["path"]):
                return limit
        return self._max_body_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self._app(scope, receive, send)
            return

        async def safe_send(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers["Cache-Control"] = "no-store"
                headers["X-Content-Type-Options"] = "nosniff"
                headers["Referrer-Policy"] = "no-referrer"
            await send(message)

        if scope["path"] == "/health":
            await self._app(scope, receive, safe_send)
            return
        limit = self._limit(scope)
        headers = Headers(scope=scope)
        try:
            length = int(headers.get("content-length", "0"))
        except ValueError:
            await JSONResponse({"detail": "Invalid content length"}, 400)(scope, receive, safe_send)
            return
        if length < 0 or length > limit:
            await JSONResponse({"detail": BODY_TOO_LARGE_DETAIL}, PAYLOAD_TOO_LARGE)(
                scope, receive, safe_send
            )
            return
        body = _CountedBody(scope, receive, safe_send, limit)
        try:
            await self._app(scope, body.receive, body.send)
        except Exception:
            if not body.refused:
                raise  # the route's own error; after a 413 the client has its answer


class _CountedBody:
    """Passes the body on chunk by chunk (no copy kept) and only counts it (feature 123).

    Past the limit it answers 413 itself, tells the route the client left (so the route stops
    reading and never runs its endpoint) and drops whatever the route then tries to send."""

    def __init__(self, scope: Scope, receive: Receive, send: Send, limit: int) -> None:
        self._scope = scope
        self._receive = receive
        self._send = send
        self._limit = limit
        self._received = 0
        self.refused = False

    async def receive(self) -> Message:
        if self.refused:
            return {"type": "http.disconnect"}
        message = await self._receive()
        if message["type"] == "http.request":
            self._received += len(message.get("body", b""))
            if self._received > self._limit:
                self.refused = True
                await JSONResponse({"detail": BODY_TOO_LARGE_DETAIL}, PAYLOAD_TOO_LARGE)(
                    self._scope, self._receive, self._send
                )
                return {"type": "http.disconnect"}
        return message

    async def send(self, message: Message) -> None:
        if not self.refused:
            await self._send(message)
