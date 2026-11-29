"""Security headers and CSRF protection for every response (TASKS 8.5).

Plain ASGI middleware (not BaseHTTPMiddleware), so the invigilator's live feed (SSE) still streams.

CSRF: a double-submit token. Every response sets a `lekhak_csrf` cookie the page's own script can read; a
state-changing request (POST/PUT/PATCH/DELETE) that carries a sign-in cookie must repeat it in the
`X-CSRF-Token` header. Another site can make the browser send cookies, but can't read them to fill in the
header. Requests without a sign-in cookie (study mode, the public /verify check) carry no authority, so they
aren't checked, nor are the requests that create a sign-in (login, sign-up, join, password reset).
"""

import hmac
import secrets

from starlette.requests import cookie_parser

from .config import Settings

CSRF_COOKIE = "lekhak_csrf"
CSRF_HEADER = b"x-csrf-token"
SIGN_IN_COOKIES = ("lekhak_teacher", "lekhak_candidate")
UNSAFE = {"POST", "PUT", "PATCH", "DELETE"}
#: Requests that create a sign-in: there is nothing to forge yet.
CSRF_EXEMPT = {"/api/auth/login", "/api/auth/signup", "/api/auth/reset", "/api/candidate/join"}

# What the web app needs: its own scripts plus WebAssembly (onnxruntime-web runs the browser VAD), workers
# from blob: URLs, inline style attributes (React), KaTeX fonts, audio from /api (and blob: playback), and the
# Atkinson Hyperlegible / Noto Sans Devanagari fonts from Google Fonts (index.html; without them the page falls
# back to system fonts, so an offline exam hall still works).
APP_CSP = "; ".join(
    [
        "default-src 'self'",
        "script-src 'self' 'wasm-unsafe-eval'",
        "worker-src 'self' blob:",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "img-src 'self' data: blob:",
        "font-src 'self' data: https://fonts.gstatic.com",
        "media-src 'self' blob: data:",
        "connect-src 'self' blob: data:",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ]
)
# FastAPI's /api/docs page loads Swagger UI from a CDN with an inline script.
DOCS_CSP = (
    "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
    "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; img-src 'self' data: https://fastapi.tiangolo.com; "
    "frame-ancestors 'none'"
)


def _cookies(scope) -> dict[str, str]:
    """The request's cookies, read exactly as the app reads them (Starlette's parser).

    The CSRF check must see the same sign-in cookies the routes see. A stricter parser here (http.cookies)
    gave up on a header with one odd cookie in it, saw "no sign-in", and skipped the check, while the routes,
    with the lenient parser, still found the sign-in.
    """
    jar: dict[str, str] = {}
    for name, value in scope.get("headers", []):
        if name == b"cookie":
            jar.update(cookie_parser(value.decode("latin-1")))
    return jar


def _header(scope, name: bytes) -> str | None:
    return next((v.decode("latin-1") for k, v in scope.get("headers", []) if k == name), None)


class SecurityMiddleware:
    def __init__(self, app, settings: Settings):
        self.app = app
        self.settings = settings

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        path: str = scope.get("path", "")
        jar = _cookies(scope)
        csrf = jar.get(CSRF_COOKIE) or None

        if (
            scope["method"] in UNSAFE
            and path.startswith("/api/")
            and path not in CSRF_EXEMPT
            and any(name in jar for name in SIGN_IN_COOKIES)
        ):
            sent = _header(scope, CSRF_HEADER)
            if not csrf or not sent or not hmac.compare_digest(sent, csrf):
                return await self._refuse(send)

        new_csrf = None if csrf else secrets.token_urlsafe(24)

        async def send_with_headers(message):
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                headers += self._security_headers(path)
                if new_csrf:
                    headers.append((b"set-cookie", self._csrf_cookie(new_csrf)))
                message = {**message, "headers": headers}
            await send(message)

        await self.app(scope, receive, send_with_headers)

    def _csrf_cookie(self, value: str) -> bytes:
        parts = [f"{CSRF_COOKIE}={value}", "Path=/", "SameSite=Lax"]
        if self.settings.secure_cookies:
            parts.append("Secure")
        return "; ".join(parts).encode("latin-1")

    def _security_headers(self, path: str) -> list[tuple[bytes, bytes]]:
        csp = DOCS_CSP if path.startswith("/api/docs") else APP_CSP
        headers = [
            (b"content-security-policy", csp.encode()),
            (b"x-content-type-options", b"nosniff"),
            (b"x-frame-options", b"DENY"),
            (b"referrer-policy", b"no-referrer"),
            (b"cross-origin-opener-policy", b"same-origin"),
            (b"permissions-policy", b"microphone=(self), camera=(), geolocation=(), payment=(), usb=()"),
        ]
        if self.settings.secure_cookies:  # served over HTTPS
            headers.append((b"strict-transport-security", b"max-age=31536000; includeSubDomains"))
        return headers

    async def _refuse(self, send) -> None:
        body = b'{"error":"This request is missing its security token. Reload the page and try again."}'
        await send(
            {
                "type": "http.response.start",
                "status": 403,
                "headers": [
                    (b"content-type", b"application/json"),
                    (b"content-length", str(len(body)).encode()),
                    *self._security_headers("/api/"),
                ],
            }
        )
        await send({"type": "http.response.body", "body": body})
