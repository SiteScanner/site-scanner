from __future__ import annotations

import json
import re
import time
from urllib.parse import urljoin, urlparse

from engine.scope import ScopeViolationError
from . import ModuleResult, ScanContext, format_http_response


SCRIPT_SRC_RE = re.compile(r'<script[^>]+src=["\']([^"\']+\.js[^"\']*)["\']', re.I)
HREF_RE = re.compile(r'<a[^>]+href=["\']([^"\'#]+)["\']', re.I)
IMG_SRC_RE = re.compile(r'<img[^>]+src=["\']([^"\']+)["\']', re.I)
FORM_BLOCK_RE = re.compile(r"<form([^>]*)>(.*?)</form>", re.I | re.S)
INPUT_TAG_RE = re.compile(r"<(?:input|select|textarea)([^>]+)>", re.I)
ATTR_RE = re.compile(r'([a-zA-Z_-]+)\s*=\s*["\']([^"\']*)["\']')
API_PATH_RE = re.compile(
    r'["\'](/api/[a-zA-Z0-9_./{}-]+|/graphql|/v[123]/[a-zA-Z0-9_./{}-]+|/rest/[a-zA-Z0-9_./{}-]+)["\']'
)
SITEMAP_LOC_RE = re.compile(r"<loc>\s*([^<\s]+)\s*</loc>", re.I)

JS_SECRET_PATTERNS: list[tuple[str, re.Pattern[str], str, float]] = [
    ("AWS Access Key ID", re.compile(r"\b(AKIA[0-9A-Z]{16})\b"), "critical", 9.1),
    ("Stripe Live Secret Key", re.compile(r"\b(sk_live_[A-Za-z0-9]{16,})\b"), "critical", 9.4),
    ("GitHub Personal Access Token", re.compile(r"\b(ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,})\b"), "critical", 9.0),
    ("Slack API Token", re.compile(r"\b(xox[baprs]-[0-9A-Za-z-]{16,})\b"), "high", 8.2),
    ("Private Key Material", re.compile(r"(-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)"), "critical", 9.8),
    ("Google Cloud / Firebase API Key", re.compile(r"\b(AIza[0-9A-Za-z_-]{35})\b"), "medium", 5.3),
]


def _same_origin(base_url: str, candidate: str) -> bool:
    b = urlparse(base_url)
    c = urlparse(candidate)
    return (c.hostname or "").lower() == (b.hostname or "").lower()


def _parse_attrs(tag_attrs: str) -> dict[str, str]:
    return {k.lower(): v for k, v in ATTR_RE.findall(tag_attrs)}


def _fingerprint_tech(resp_headers: dict[str, str], html: str) -> list[str]:
    stack: list[str] = []
    lower_hdrs = {k.lower(): v for k, v in resp_headers.items()}
    if lower_hdrs.get("server"):
        stack.append(lower_hdrs["server"])
    if lower_hdrs.get("x-powered-by"):
        stack.append(lower_hdrs["x-powered-by"])
    if "cf-ray" in lower_hdrs:
        stack.append("Cloudflare")
    if "x-vercel-id" in lower_hdrs:
        stack.append("Vercel")
    if "x-amz-cf-id" in lower_hdrs:
        stack.append("AWS CloudFront")
    if "__NEXT_DATA__" in html or "/_next/static/" in html:
        stack.append("Next.js")
    if "__NUXT__" in html:
        stack.append("Nuxt.js")
    if "wp-content/" in html or "wp-includes/" in html:
        stack.append("WordPress")
    if "csrfmiddlewaretoken" in html:
        stack.append("Django")
    if "laravel_session" in lower_hdrs.get("set-cookie", "").lower():
        stack.append("Laravel")
    return list(dict.fromkeys(stack))[:8]


def _extract_forms(base_url: str, html: str) -> list[dict]:
    forms: list[dict] = []
    for form_attrs, body in FORM_BLOCK_RE.findall(html)[:12]:
        fa = _parse_attrs(form_attrs)
        action = urljoin(base_url, fa.get("action") or "")
        method = (fa.get("method") or "GET").upper()
        fields: list[dict] = []
        for inp in INPUT_TAG_RE.findall(body)[:20]:
            ia = _parse_attrs(inp)
            name = ia.get("name") or ia.get("id")
            if name:
                fields.append(
                    {
                        "name": name,
                        "type": ia.get("type", "text").lower(),
                        "required": "required" in inp.lower(),
                    }
                )
        forms.append({"action": action, "method": method, "fields": fields})
    return forms


def _ingest_postman_collection(ctx: ScanContext, collection: dict, source: str) -> int:
    """Recursively parses Postman Collection v2.1 JSON into discovered API endpoints."""
    items = collection.get("item")
    if not isinstance(items, list):
        return 0
    added = 0

    def _walk(nodes: list) -> None:
        nonlocal added
        for node in nodes:
            if not isinstance(node, dict):
                continue
            if isinstance(node.get("item"), list):
                _walk(node["item"])
                continue
            req = node.get("request")
            if not isinstance(req, dict):
                continue
            method = str(req.get("method") or "GET").upper()
            url_obj = req.get("url")
            raw_url = url_obj.get("raw") if isinstance(url_obj, dict) else (url_obj if isinstance(url_obj, str) else "")
            if not raw_url:
                continue
            full_url = raw_url if raw_url.startswith(("http://", "https://")) else urljoin(ctx.root_url + "/", raw_url.lstrip("/"))
            if full_url not in ctx.api_endpoints:
                ctx.api_endpoints.append(full_url)
            ctx.add_asset(asset_type="endpoint", url=full_url, method=method, source=source)
            added += 1

    _walk(items)
    return added


def _ingest_openapi_spec(ctx: ScanContext, spec: dict, source: str) -> int:
    paths = spec.get("paths")
    if not isinstance(paths, dict):
        return 0
    added = 0
    for path, methods_obj in list(paths.items())[:40]:
        if not isinstance(methods_obj, dict):
            continue
        for method, meta in methods_obj.items():
            m_up = method.upper()
            if m_up not in ("GET", "POST", "PUT", "PATCH", "DELETE"):
                continue
            full_url = urljoin(ctx.root_url + "/", path.lstrip("/"))
            params = []
            if isinstance(meta, dict):
                for p in meta.get("parameters") or []:
                    if isinstance(p, dict) and p.get("name"):
                        params.append(str(p["name"]))
            ctx.openapi_endpoints.append(
                {
                    "url": full_url,
                    "path": path,
                    "method": m_up,
                    "params": params,
                    "summary": meta.get("summary", "") if isinstance(meta, dict) else "",
                }
            )
            if full_url not in ctx.api_endpoints:
                ctx.api_endpoints.append(full_url)
            ctx.add_asset(
                asset_type="endpoint",
                url=full_url,
                method=m_up,
                params=params,
                source=source,
            )
            added += 1
    return added


async def run_recon_discovery(ctx: ScanContext) -> ModuleResult:
    t0 = time.monotonic()
    findings_before = len(ctx.findings)

    try:
        resp = await ctx.http.get(ctx.root_url)
        ctx.root_response = resp
    except ScopeViolationError as exc:
        ctx.add_coverage(
            engine_id="recon_spa_crawler",
            category="discovery",
            target_ref=ctx.root_url,
            status="not_accessible",
            reason=str(exc),
        )
        await ctx.emit("recon", "WARN", f"Origin blocked by scope guardrail: {exc}")
        return ModuleResult(
            module_id="recon_spa_crawler",
            name="Phase 1: Application Discovery, Routes, Forms & OpenAPI Mapper",
            category="discovery",
            trigger_reason="Always-on Phase 1 Discovery",
            status="failed",
            duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
            findings_count=0,
        )
    except Exception as exc:
        ctx.add_coverage(
            engine_id="recon_spa_crawler",
            category="discovery",
            target_ref=ctx.root_url,
            status="not_accessible",
            reason=f"Origin unreachable: {exc}",
        )
        await ctx.emit("recon", "WARN", f"Origin HTTP probe unreachable ({exc}).")
        return ModuleResult(
            module_id="recon_spa_crawler",
            name="Phase 1: Application Discovery, Routes, Forms & OpenAPI Mapper",
            category="discovery",
            trigger_reason="Always-on Phase 1 Discovery",
            status="completed",
            duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
            findings_count=0,
        )

    html = resp.text or ""
    ctx.tech_stack = _fingerprint_tech(dict(resp.headers), html)
    ctx.add_coverage(
        engine_id="recon_spa_crawler",
        category="discovery",
        target_ref=str(resp.url),
        status="tested",
        reason=f"HTTP {resp.status_code}; fingerprinted {len(ctx.tech_stack)} stack signal(s).",
    )
    ctx.add_test_case(
        engine_id="recon_spa_crawler",
        category="functional",
        name="Root homepage reachable and returns valid HTTP response",
        endpoint=str(resp.url),
        http_method="GET",
        status="passed" if resp.status_code < 400 else "failed",
        expected="HTTP 2xx/3xx",
        actual=f"HTTP {resp.status_code}",
        duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
        assertions=[f"status_code == {resp.status_code}"],
    )

    ctx.add_asset(
        asset_type="endpoint",
        url=str(resp.url),
        method="GET",
        status_code=resp.status_code,
        tech_tags=ctx.tech_stack[:5],
        source="httpx",
    )

    # Detect auth mechanisms
    if resp.headers.get_list("set-cookie"):
        ctx.auth_mechanisms.append("Session Cookies")
    if "oauth" in html.lower() or "openid" in html.lower():
        ctx.auth_mechanisms.append("OAuth / OpenID Connect")
    if 'type="password"' in html.lower() or "type='password'" in html.lower():
        ctx.auth_mechanisms.append("HTML Password Login Form")

    # Extract forms & input fields
    forms = _extract_forms(str(resp.url), html)
    ctx.discovered_forms.extend(forms)
    for f in forms:
        ctx.add_asset(
            asset_type="endpoint",
            url=f["action"],
            method=f["method"],
            params=[fld["name"] for fld in f["fields"]],
            source="form_parser",
        )

    # Honest coverage for authenticated workflows when no credentials supplied
    if ctx.auth_mechanisms and not ctx.integration_config.get("authHeader"):
        ctx.add_coverage(
            engine_id="recon_spa_crawler",
            category="authentication",
            target_ref="Authenticated Application Workflows",
            status="requires_access",
            reason=f"Detected {', '.join(ctx.auth_mechanisms)} but no test account/auth token was provided. Add credentials in Target Settings to test private workflows.",
        )

    # Extract JS bundles
    for js_src in list(dict.fromkeys(SCRIPT_SRC_RE.findall(html)))[:15]:
        full_js = urljoin(str(resp.url), js_src)
        if _same_origin(str(resp.url), full_js):
            ctx.js_urls.append(full_js)
        ctx.add_asset(
            asset_type="js_file",
            url=full_js,
            method="GET",
            status_code=200,
            tech_tags=["JavaScript"],
            source="html_parser",
        )

    # Extract internal links & crawl up to 5 pages for broken links / extra forms / APIs
    for href in list(dict.fromkeys(HREF_RE.findall(html)))[:25]:
        full = urljoin(str(resp.url), href)
        if _same_origin(str(resp.url), full) and not ctx.http.is_out_of_scope(full):
            if full not in ctx.internal_links:
                ctx.internal_links.append(full)
            ctx.add_asset(asset_type="endpoint", url=full, method="GET", source="html_crawler")

    max_crawl = 6 if ctx.profile == "deep" else (4 if ctx.profile == "standard" else 2)
    broken_links = 0
    for page_url in ctx.internal_links[:max_crawl]:
        if page_url.rstrip("/") == str(resp.url).rstrip("/"):
            continue
        try:
            p_t0 = time.monotonic()
            p_resp = await ctx.http.get(page_url, follow_redirects=True)
            p_ms = max(5, int((time.monotonic() - p_t0) * 1000))
            p_html = p_resp.text or ""
            ctx.add_test_case(
                engine_id="recon_spa_crawler",
                category="functional",
                name=f"Internal route reachable: {urlparse(page_url).path or '/'}",
                endpoint=page_url,
                http_method="GET",
                status="passed" if p_resp.status_code < 400 else "failed",
                expected="HTTP < 400",
                actual=f"HTTP {p_resp.status_code}",
                duration_ms=p_ms,
                assertions=[f"status_code == {p_resp.status_code}"],
            )
            if p_resp.status_code >= 404:
                broken_links += 1
                added = ctx.add_finding(
                    module_id="recon_spa_crawler",
                    category="Functional / Navigation",
                    title=f"Broken Internal Link Returns HTTP {p_resp.status_code}",
                    severity="medium" if p_resp.status_code >= 500 else "low",
                    cvss_score=5.3 if p_resp.status_code >= 500 else 3.1,
                    cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:L",
                    cwe_id="CWE-755",
                    owasp_category="Functional Reliability",
                    affected_url=page_url,
                    proof_signal=f"Linked route {urlparse(page_url).path} returned HTTP {p_resp.status_code}",
                    description=f"An internal navigation link discovered on {ctx.root_url} returned HTTP {p_resp.status_code}.",
                    impact="Users navigating the site hit dead pages or server errors, breaking user journeys.",
                    remediation_md="Fix the broken route handler or update/remove the dead link in navigation templates.",
                    raw_request=f"GET {urlparse(page_url).path or '/'} HTTP/1.1\nHost: {ctx.domain}",
                    raw_response=format_http_response(p_resp),
                    curl_poc=f"curl -sI '{page_url}'",
                    classification="confirmed_bug",
                    expected_result="Internal navigation links return HTTP 200 OK",
                    actual_result=f"Returned HTTP {p_resp.status_code}",
                    root_cause="Missing route handler, stale link target, or unhandled backend error.",
                )
                if added:
                    await ctx.emit("recon", "FINDING", f"[BROKEN-LINK] {urlparse(page_url).path} -> HTTP {p_resp.status_code}")
            else:
                # Mine APIs & forms from crawled subpages too
                for api_path in list(dict.fromkeys(API_PATH_RE.findall(p_html)))[:10]:
                    full_api = urljoin(ctx.root_url + "/", api_path.lstrip("/"))
                    if full_api not in ctx.api_endpoints:
                        ctx.api_endpoints.append(full_api)
                ctx.discovered_forms.extend(_extract_forms(page_url, p_html))
        except Exception:
            continue

    # Check up to 4 same-origin images/media for broken assets
    for img_src in list(dict.fromkeys(IMG_SRC_RE.findall(html)))[:4]:
        full_img = urljoin(str(resp.url), img_src)
        if not _same_origin(str(resp.url), full_img) or full_img.startswith("data:"):
            continue
        try:
            i_resp = await ctx.http.get(full_img, follow_redirects=True)
            if i_resp.status_code >= 400:
                ctx.add_finding(
                    module_id="recon_spa_crawler",
                    category="File & Media",
                    title=f"Broken Media Asset Returns HTTP {i_resp.status_code}",
                    severity="low",
                    cvss_score=2.5,
                    cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:L",
                    cwe_id="CWE-755",
                    owasp_category="Functional Reliability",
                    affected_url=full_img,
                    proof_signal=f"Image asset {urlparse(full_img).path} returned HTTP {i_resp.status_code}",
                    description="An image referenced on the page failed to load.",
                    impact="Degraded UI and broken visual assets.",
                    remediation_md="Restore the missing media file or fix the broken asset path.",
                    raw_request=f"GET {urlparse(full_img).path} HTTP/1.1\nHost: {ctx.domain}",
                    raw_response=format_http_response(i_resp),
                    curl_poc=f"curl -sI '{full_img}'",
                    classification="confirmed_bug",
                    expected_result="Referenced media asset returns HTTP 200 OK",
                    actual_result=f"Returned HTTP {i_resp.status_code}",
                )
        except Exception:
            continue

    # Extract API paths referenced in root HTML
    for api_path in list(dict.fromkeys(API_PATH_RE.findall(html)))[:15]:
        full_api = urljoin(ctx.root_url + "/", api_path.lstrip("/"))
        if full_api not in ctx.api_endpoints:
            ctx.api_endpoints.append(full_api)
        ctx.add_asset(asset_type="endpoint", url=full_api, method="GET", source="html_api_miner")

    # Auto-probe standard backend health & CMS JSON endpoints so Phase 2/5 always test live APIs
    common_api_probes = ["/api/health", "/health"]
    if any("wordpress" in t.lower() for t in ctx.tech_stack):
        common_api_probes.extend(["/wp-json/wp/v2/posts", "/wp-json/wp/v2/pages"])
    for probe_path in common_api_probes:
        probe_url = f"{ctx.root_url}{probe_path}"
        if probe_url in ctx.api_endpoints or ctx.http.is_out_of_scope(probe_url):
            continue
        try:
            pr = await ctx.http.get(probe_url, follow_redirects=False)
            if pr.status_code == 200 and "json" in pr.headers.get("content-type", "").lower():
                ctx.api_endpoints.append(probe_url)
                ctx.add_asset(
                    asset_type="endpoint",
                    url=probe_url,
                    method="GET",
                    status_code=200,
                    source="api_auto_probe",
                )
        except Exception:
            continue

    # Auto-discover OpenAPI / Swagger spec OR ingest user-supplied OpenAPI / Postman Collection
    user_openapi = ctx.integration_config.get("openapiSpec")
    openapi_count = 0
    if isinstance(user_openapi, dict):
        if "paths" in user_openapi:
            openapi_count += _ingest_openapi_spec(ctx, user_openapi, "user_openapi")
        elif "item" in user_openapi:
            openapi_count += _ingest_postman_collection(ctx, user_openapi, "postman_collection")
    else:
        for spec_path in ("/openapi.json", "/swagger.json", "/v3/api-docs"):
            try:
                sp_resp = await ctx.http.get(f"{ctx.root_url}{spec_path}", follow_redirects=False)
                if sp_resp.status_code == 200 and "json" in sp_resp.headers.get("content-type", "").lower():
                    parsed_spec = json.loads(sp_resp.text)
                    openapi_count += _ingest_openapi_spec(ctx, parsed_spec, "openapi_auto")
                    if openapi_count > 0:
                        break
            except Exception:
                continue

    # Probe robots.txt & sitemap.xml
    try:
        r_resp = await ctx.http.get(f"{ctx.root_url}/robots.txt", follow_redirects=False)
        if r_resp.status_code == 200 and "text/plain" in r_resp.headers.get("content-type", "").lower():
            for line in r_resp.text.splitlines()[:60]:
                stripped = line.strip()
                if stripped.lower().startswith("disallow:"):
                    path = stripped.split(":", 1)[1].strip()
                    if path and path != "/" and not path.startswith("*"):
                        full = urljoin(ctx.root_url + "/", path.lstrip("/"))
                        ctx.add_asset(asset_type="endpoint", url=full, method="GET", source="robots_txt")
                        if any(k in path.lower() for k in ("/api", "/graphql", "/v1", "/v2")):
                            if full not in ctx.api_endpoints:
                                ctx.api_endpoints.append(full)
    except Exception:
        pass

    try:
        s_resp = await ctx.http.get(f"{ctx.root_url}/sitemap.xml", follow_redirects=False)
        if s_resp.status_code == 200 and "<urlset" in (s_resp.text or "").lower():
            for loc in SITEMAP_LOC_RE.findall(s_resp.text)[:20]:
                if _same_origin(ctx.root_url, loc):
                    ctx.add_asset(asset_type="endpoint", url=loc, method="GET", source="sitemap_xml")
                    if loc not in ctx.internal_links:
                        ctx.internal_links.append(loc)
    except Exception:
        pass

    await ctx.emit(
        "recon",
        "SURFACE",
        f"Mapped {len(ctx.discovered_assets)} assets ({len(ctx.discovered_forms)} forms, {len(ctx.api_endpoints)} API routes, {openapi_count} OpenAPI ops, {broken_links} broken links). Tech: {', '.join(ctx.tech_stack) or 'Standard HTTP'}.",
    )

    return ModuleResult(
        module_id="recon_spa_crawler",
        name="Phase 1: Application Discovery, Routes, Forms & OpenAPI Mapper",
        category="discovery",
        trigger_reason="Always-on Phase 1 Discovery",
        status="completed",
        duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
        findings_count=len(ctx.findings) - findings_before,
    )


async def run_js_secret_miner(ctx: ScanContext) -> ModuleResult:
    t0 = time.monotonic()
    findings_before = len(ctx.findings)
    max_bundles = 8 if ctx.profile == "deep" else 5

    scanned_bundles = 0
    for js_url in ctx.js_urls[:max_bundles]:
        if ctx.http.is_out_of_scope(js_url):
            continue
        try:
            resp = await ctx.http.get(js_url, follow_redirects=True)
            if resp.status_code != 200:
                continue
            body = (resp.text or "")[:250_000]
            scanned_bundles += 1

            for api_path in list(dict.fromkeys(API_PATH_RE.findall(body)))[:12]:
                full_api = urljoin(ctx.root_url + "/", api_path.lstrip("/"))
                if full_api not in ctx.api_endpoints:
                    ctx.api_endpoints.append(full_api)
                ctx.add_asset(asset_type="endpoint", url=full_api, method="GET", source="js_miner")

            for label, pattern, severity, cvss in JS_SECRET_PATTERNS:
                match = pattern.search(body)
                if match:
                    matched_val = match.group(1)
                    masked = (
                        matched_val[:6] + "..." + matched_val[-4:]
                        if len(matched_val) > 12
                        else "[REDACTED]"
                    )
                    ctx.secrets_found += 1
                    added = ctx.add_finding(
                        module_id="js_secret_miner",
                        category="Hardcoded Secrets",
                        title=f"Exposed {label} in Public JavaScript Bundle",
                        severity=severity,
                        cvss_score=cvss,
                        cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:N"
                        if severity in ("critical", "high")
                        else "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N",
                        cwe_id="CWE-798",
                        owasp_category="A02:2021 Cryptographic Failures",
                        affected_url=js_url,
                        affected_param=label,
                        proof_signal=f"Matched {label} pattern ({masked}) in public JS asset",
                        description=f"A hardcoded {label} was detected in a publicly served client-side JavaScript bundle.",
                        impact="Any visitor can extract embedded credentials from browser assets.",
                        remediation_md="Revoke and rotate the exposed key immediately and proxy secret-bearing calls through your backend.",
                        raw_request=f"GET {urlparse(js_url).path} HTTP/1.1\nHost: {ctx.domain}",
                        raw_response=format_http_response(resp) + f"\n\n[Matched {label}: {masked}]",
                        curl_poc=f"curl -s '{js_url}'",
                        classification="security_vulnerability",
                    )
                    if added:
                        await ctx.emit("checks", "FINDING", f"[JS-SECRET] Detected {label} in {urlparse(js_url).path}")
        except Exception:
            continue

    return ModuleResult(
        module_id="js_secret_miner",
        name="Frontend JS Bundle Endpoint & Secret Miner",
        category="discovery",
        trigger_reason=f"Analyzed {scanned_bundles} same-origin JS bundles",
        status="completed",
        duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
        findings_count=len(ctx.findings) - findings_before,
    )
