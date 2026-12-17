from __future__ import annotations

import asyncio
import time
from urllib.parse import urljoin, urlparse
import httpx

from engine.scope import ScopeViolationError, assert_public_target


class SafeHttpClient:
    """
    Rate-limited, scope-enforced, redirect-safe HTTP client.
    Validates EVERY redirect hop against anti-SSRF and global blocklists
    so a public origin cannot 302-redirect the scanner into RFC1918 or cloud metadata IPs.
    """

    def __init__(
        self,
        *,
        user_agent: str,
        blocked_patterns: list[str],
        out_of_scope_patterns: list[str] | None = None,
        max_rate_per_sec: float = 15.0,
        allow_local_dev: bool = False,
        timeout: float = 10.0,
        max_redirects: int = 5,
    ) -> None:
        self.blocked_patterns = blocked_patterns
        self.out_of_scope_patterns = [
            p.strip().lower() for p in (out_of_scope_patterns or []) if p and p.strip()
        ]
        self.allow_local_dev = allow_local_dev
        self.max_redirects = max_redirects
        self._min_interval = 1.0 / max(1.0, float(max_rate_per_sec or 15.0))
        self._last_req_ts = 0.0
        self._lock = asyncio.Lock()
        self._client = httpx.AsyncClient(
            timeout=timeout,
            follow_redirects=False,
            headers={"User-Agent": user_agent},
        )

    async def __aenter__(self) -> "SafeHttpClient":
        return self

    async def __aexit__(self, *args) -> None:
        await self._client.aclose()

    def is_out_of_scope(self, url: str) -> bool:
        if not self.out_of_scope_patterns:
            return False
        parsed = urlparse(url)
        path_and_query = (parsed.path or "/").lower()
        if parsed.query:
            path_and_query = f"{path_and_query}?{parsed.query.lower()}"
        full_lower = url.lower()
        for pat in self.out_of_scope_patterns:
            if pat in path_and_query or pat in full_lower:
                return True
        return False

    async def _throttle(self) -> None:
        async with self._lock:
            now = time.monotonic()
            wait = self._min_interval - (now - self._last_req_ts)
            if wait > 0:
                await asyncio.sleep(wait)
            self._last_req_ts = time.monotonic()

    async def request(
        self,
        method: str,
        url: str,
        *,
        headers: dict[str, str] | None = None,
        json_body: dict | None = None,
        follow_redirects: bool = True,
        check_scope: bool = True,
    ) -> httpx.Response:
        current_url = url
        hops = 0

        while True:
            if check_scope and self.is_out_of_scope(current_url):
                raise ScopeViolationError(f"URL excluded by out-of-scope rule: {current_url}")

            # Validate every hop against anti-SSRF and global blocklist
            assert_public_target(
                current_url,
                blocked_patterns=self.blocked_patterns,
                allow_local_dev=self.allow_local_dev,
            )

            await self._throttle()
            resp = await self._client.request(
                method, current_url, headers=headers, json=json_body
            )

            if (
                not follow_redirects
                or resp.status_code not in (301, 302, 303, 307, 308)
                or "location" not in resp.headers
            ):
                return resp

            hops += 1
            if hops > self.max_redirects:
                return resp

            next_url = urljoin(str(resp.url), resp.headers["location"])
            current_url = next_url
            if resp.status_code == 303:
                method = "GET"
                json_body = None

    async def get(
        self,
        url: str,
        *,
        headers: dict[str, str] | None = None,
        follow_redirects: bool = True,
    ) -> httpx.Response:
        return await self.request(
            "GET", url, headers=headers, follow_redirects=follow_redirects
        )

    async def post(
        self,
        url: str,
        *,
        headers: dict[str, str] | None = None,
        json_body: dict | None = None,
        follow_redirects: bool = False,
    ) -> httpx.Response:
        return await self.request(
            "POST",
            url,
            headers=headers,
            json_body=json_body,
            follow_redirects=follow_redirects,
        )
