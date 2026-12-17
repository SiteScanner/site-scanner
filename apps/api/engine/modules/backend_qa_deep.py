from __future__ import annotations

import re
import secrets
import time
from urllib.parse import urljoin, urlparse

from . import ModuleResult, ScanContext, format_http_response


CSS_HREF_RE = re.compile(r'<link[^>]+rel=["\']stylesheet["\'][^>]+href=["\']([^"\']+)["\']', re.I)


async def run_backend_qa_deep(ctx: ScanContext) -> ModuleResult:
    """
    100% Pure-Python Fine-Grained Backend QA & Hygiene Engine.
    Catches small and large backend/delivery bugs on ANY website URL:
    - Proper 404 handling vs Soft-404 (200 OK) or 5xx crash on invalid routes
    - Broken CSS & JS static assets (404/5xx)
    - Missing HTTP compression (gzip/br/zstd) on large responses
    - Oversized HTML payload bloat (> 500KB)
    - Missing UTF-8 charset / Content-Type hygiene
    - Uncached static JS/CSS assets (missing Cache-Control / ETag)
    - WordPress / CMS backend hygiene (/xmlrpc.php, /wp-json/wp/v2/users)
    """
    t0 = time.monotonic()
    findings_before = len(ctx.findings)
    resp = ctx.root_response

    if resp is None:
        return ModuleResult(
            module_id="backend_qa_deep",
            name="Deep Backend QA: 404s, Broken Assets, Gzip, Caching & CMS Hygiene",
            category="functional",
            trigger_reason="Skipped (origin unreachable)",
            status="completed",
            duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
            findings_count=0,
        )

    html = resp.text or ""
    ct = resp.headers.get("content-type", "")
    path = urlparse(str(resp.url)).path or "/"

    # 1. Invalid Route 404 Handling (Soft-404 vs 5xx Crash vs Clean 404)
    rand_path = f"/__deeptest_nonexistent_{secrets.token_hex(6)}"
    rand_url = f"{ctx.root_url}{rand_path}"
    try:
        r404_t0 = time.monotonic()
        r404 = await ctx.http.get(rand_url, follow_redirects=False)
        r404_ms = max(5, int((time.monotonic() - r404_t0) * 1000))
        if r404.status_code >= 500:
            ctx.add_test_case(
                engine_id="backend_qa_deep",
                category="error_handling",
                name="Non-existent route returns clean HTTP 404 (no 5xx crash)",
                endpoint=rand_url,
                http_method="GET",
                status="failed",
                expected="HTTP 404 Not Found",
                actual=f"HTTP {r404.status_code} Server Error",
                duration_ms=r404_ms,
            )
            added = ctx.add_finding(
                module_id="backend_qa_deep",
                category="Error Handling Bug",
                title=f"Non-Existent Route Crashes Backend With HTTP {r404.status_code}",
                severity="high",
                cvss_score=6.5,
                cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:H",
                cwe_id="CWE-755",
                owasp_category="Error Handling & Reliability",
                affected_url=rand_url,
                proof_signal=f"GET {rand_path} returned HTTP {r404.status_code} instead of 404",
                description="Requesting an unknown URL path caused an unhandled 5xx backend error instead of returning a clean 404 Not Found.",
                impact="Broken links, bots, or user typos trigger backend exceptions and pollute error monitoring.",
                remediation_md="Add a catch-all 404 route handler in your backend/framework that returns HTTP 404 cleanly.",
                raw_request=f"GET {rand_path} HTTP/1.1\nHost: {ctx.domain}",
                raw_response=format_http_response(r404, include_body_snippet=True),
                curl_poc=f"curl -s -i '{rand_url}'",
                classification="confirmed_bug",
                expected_result="HTTP 404 Not Found",
                actual_result=f"HTTP {r404.status_code}",
            )
            if added:
                await ctx.emit("checks", "FINDING", f"[404-CRASH] Unknown path returned HTTP {r404.status_code}")
        elif r404.status_code == 200:
            ctx.add_test_case(
                engine_id="backend_qa_deep",
                category="error_handling",
                name="Non-existent route returns HTTP 404 (no Soft-404)",
                endpoint=rand_url,
                http_method="GET",
                status="failed",
                expected="HTTP 404 Not Found",
                actual="HTTP 200 OK (Soft-404)",
                duration_ms=r404_ms,
            )
            added = ctx.add_finding(
                module_id="backend_qa_deep",
                category="Routing / Soft-404 Bug",
                title="Non-Existent URLs Return HTTP 200 OK (Soft-404 Misconfiguration)",
                severity="low",
                cvss_score=3.1,
                cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:L/A:N",
                cwe_id="CWE-755",
                owasp_category="Routing & HTTP Semantics",
                affected_url=rand_url,
                proof_signal=f"GET {rand_path} returned HTTP 200 OK instead of 404",
                description="Unknown URLs return HTTP 200 OK instead of HTTP 404 Not Found.",
                impact="Breaks HTTP clients, API consumers, caching layers, and search engine indexing (soft-404 penalty).",
                remediation_md="Configure your web server or SPA router to return HTTP 404 status codes for unmatched routes.",
                raw_request=f"GET {rand_path} HTTP/1.1\nHost: {ctx.domain}",
                raw_response=format_http_response(r404),
                curl_poc=f"curl -sI '{rand_url}'",
                classification="confirmed_bug",
                expected_result="HTTP 404 Not Found",
                actual_result="HTTP 200 OK",
            )
            if added:
                await ctx.emit("checks", "FINDING", "[SOFT-404] Unknown route returned HTTP 200 OK")
        else:
            ctx.add_test_case(
                engine_id="backend_qa_deep",
                category="error_handling",
                name="Non-existent route returns clean HTTP 404",
                endpoint=rand_url,
                http_method="GET",
                status="passed",
                expected="HTTP 404/410",
                actual=f"HTTP {r404.status_code}",
                duration_ms=r404_ms,
            )
    except Exception:
        pass

    # 2. Content-Type & UTF-8 Charset Hygiene
    if "text/html" in ct.lower() and "charset=" not in ct.lower():
        ctx.add_finding(
            module_id="backend_qa_deep",
            category="HTTP Hygiene",
            title="HTML Response Missing Explicit Charset (charset=utf-8)",
            severity="info",
            cvss_score=2.0,
            cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:L/A:N",
            cwe_id="CWE-116",
            owasp_category="HTTP Content Hygiene",
            affected_url=str(resp.url),
            affected_param="Content-Type",
            proof_signal=f"Content-Type: {ct} (no charset declared)",
            description="The backend Content-Type header omits charset=utf-8.",
            impact="Can cause character encoding glitches or legacy browser encoding sniffing issues.",
            remediation_md="Set Content-Type: text/html; charset=utf-8 on HTML responses.",
            raw_request=f"GET {path} HTTP/1.1\nHost: {ctx.domain}",
            raw_response=format_http_response(resp),
            curl_poc=f"curl -sI '{resp.url}' | grep -i content-type",
            classification="potential_bug",
            expected_result="Content-Type includes charset=utf-8",
            actual_result=f"Content-Type: {ct}",
        )

    # 3. Compression Check (gzip / br / zstd) & Payload Bloat Check
    body_bytes = len(resp.content or b"")
    enc = resp.headers.get("content-encoding", "").lower()
    if body_bytes > 10_240 and not any(c in enc for c in ("gzip", "br", "deflate", "zstd")):
        ctx.add_test_case(
            engine_id="backend_qa_deep",
            category="performance",
            name="Large HTML response served with HTTP compression (gzip/br)",
            endpoint=str(resp.url),
            http_method="GET",
            status="failed",
            expected="Content-Encoding: gzip or br",
            actual=f"Uncompressed ({body_bytes // 1024} KB)",
            duration_ms=5,
        )
        added = ctx.add_finding(
            module_id="backend_qa_deep",
            category="Performance & Delivery",
            title=f"HTTP Compression Disabled on Large Response ({body_bytes // 1024} KB)",
            severity="low",
            cvss_score=3.0,
            cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:L",
            cwe_id="CWE-400",
            owasp_category="Performance Optimization",
            affected_url=str(resp.url),
            affected_param="Content-Encoding",
            proof_signal=f"Response size is {body_bytes} bytes with no Content-Encoding (gzip/br)",
            description="The server returned a large text/HTML payload without gzip or Brotli compression.",
            impact="Increases bandwidth costs and slows down page loads on mobile and high-latency networks.",
            remediation_md="Enable Brotli (br) and gzip compression at your reverse proxy (Nginx/LiteSpeed/Cloudflare) or application middleware.",
            raw_request=f"GET {path} HTTP/1.1\nHost: {ctx.domain}\nAccept-Encoding: gzip, br",
            raw_response=format_http_response(resp),
            curl_poc=f"curl -sI -H 'Accept-Encoding: gzip, br' '{resp.url}' | grep -i content-encoding",
            classification="performance_warning",
            expected_result="Content-Encoding: br or gzip",
            actual_result="No Content-Encoding header",
        )
        if added:
            await ctx.emit("checks", "FINDING", f"[GZIP] Uncompressed response ({body_bytes // 1024} KB)")
    elif body_bytes > 10_240:
        ctx.add_test_case(
            engine_id="backend_qa_deep",
            category="performance",
            name="Large HTML response served with HTTP compression (gzip/br)",
            endpoint=str(resp.url),
            http_method="GET",
            status="passed",
            expected="Content-Encoding: gzip or br",
            actual=f"Content-Encoding: {enc}",
            duration_ms=5,
        )

    if body_bytes > 500_000:
        ctx.add_finding(
            module_id="backend_qa_deep",
            category="Performance & Delivery",
            title=f"Oversized HTML Document Returned ({body_bytes // 1024} KB)",
            severity="low",
            cvss_score=3.1,
            cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:L",
            cwe_id="CWE-400",
            owasp_category="Performance Optimization",
            affected_url=str(resp.url),
            proof_signal=f"HTML payload is {body_bytes // 1024} KB (> 500 KB threshold)",
            description="The root HTML document exceeds 500 KB, indicating heavy inline payloads, unpaginated SSR data, or unminified markup.",
            impact="Slows Time-to-First-Byte (TTFB), DOM parsing, and Core Web Vitals.",
            remediation_md="Paginate initial server-rendered data, trim inline JSON/CSS blobs, and lazy-load below-the-fold sections.",
            raw_request=f"GET {path} HTTP/1.1\nHost: {ctx.domain}",
            raw_response=f"Content-Length: {body_bytes} bytes",
            curl_poc=f"curl -s '{resp.url}' | wc -c",
            classification="performance_warning",
            expected_result="HTML size <= 500 KB",
            actual_result=f"HTML size = {body_bytes // 1024} KB",
        )

    # 4. Broken CSS / JS Static Assets & Static Caching Hygiene
    css_urls = [
        urljoin(str(resp.url), href)
        for href in list(dict.fromkeys(CSS_HREF_RE.findall(html)))[:4]
    ]
    static_assets = (ctx.js_urls[:4] + css_urls)[:6]
    uncached_static: list[str] = []

    for asset_url in static_assets:
        if ctx.http.is_out_of_scope(asset_url):
            continue
        try:
            a_resp = await ctx.http.get(asset_url, follow_redirects=True)
            if a_resp.status_code >= 400:
                ctx.add_test_case(
                    engine_id="backend_qa_deep",
                    category="file_media",
                    name=f"Static asset loads cleanly: {urlparse(asset_url).path}",
                    endpoint=asset_url,
                    http_method="GET",
                    status="failed",
                    expected="HTTP 200 OK",
                    actual=f"HTTP {a_resp.status_code}",
                    duration_ms=10,
                )
                added = ctx.add_finding(
                    module_id="backend_qa_deep",
                    category="Broken Static Asset",
                    title=f"Referenced JS/CSS Asset Returns HTTP {a_resp.status_code}",
                    severity="medium",
                    cvss_score=4.5,
                    cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:L",
                    cwe_id="CWE-755",
                    owasp_category="Frontend-Backend Asset Integrity",
                    affected_url=asset_url,
                    proof_signal=f"Asset {urlparse(asset_url).path} returned HTTP {a_resp.status_code}",
                    description="A stylesheet or JavaScript file referenced in the HTML failed to load.",
                    impact="Breaks UI layout, interactive components, or client-side API calls.",
                    remediation_md="Verify build artifact deployment and asset paths on the web server/CDN.",
                    raw_request=f"GET {urlparse(asset_url).path} HTTP/1.1\nHost: {ctx.domain}",
                    raw_response=format_http_response(a_resp),
                    curl_poc=f"curl -sI '{asset_url}'",
                    classification="confirmed_bug",
                    expected_result="HTTP 200 OK",
                    actual_result=f"HTTP {a_resp.status_code}",
                )
                if added:
                    await ctx.emit("checks", "FINDING", f"[BROKEN-ASSET] {urlparse(asset_url).path} -> HTTP {a_resp.status_code}")
            else:
                cc = a_resp.headers.get("cache-control", "").lower()
                if "max-age" not in cc and not a_resp.headers.get("etag"):
                    uncached_static.append(urlparse(asset_url).path)
        except Exception:
            continue

    if uncached_static:
        ctx.add_finding(
            module_id="backend_qa_deep",
            category="Performance & Caching",
            title=f"Static JS/CSS Assets Missing Cache-Control & ETag ({len(uncached_static)})",
            severity="info",
            cvss_score=2.0,
            cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:L",
            cwe_id="CWE-400",
            owasp_category="Caching & Performance",
            affected_url=ctx.root_url,
            proof_signal=f"No Cache-Control max-age or ETag on: {', '.join(uncached_static[:3])}",
            description="Static JS/CSS assets are served without browser caching directives or ETag validators.",
            impact="Forces browsers to re-download static bundles on every navigation.",
            remediation_md="Set Cache-Control: public, max-age=31536000, immutable on fingerprinted static assets.",
            raw_request=f"GET {uncached_static[0]} HTTP/1.1\nHost: {ctx.domain}",
            raw_response="Cache-Control max-age and ETag absent.",
            curl_poc=f"curl -sI '{ctx.root_url}{uncached_static[0]}'",
            classification="performance_warning",
            expected_result="Cache-Control max-age or ETag header present",
            actual_result="Both Cache-Control max-age and ETag missing",
        )

    # 5. WordPress / CMS Specific Backend Hygiene (when WordPress is detected)
    if any("wordpress" in t.lower() for t in ctx.tech_stack):
        # Check /xmlrpc.php
        xmlrpc_url = f"{ctx.root_url}/xmlrpc.php"
        try:
            xr = await ctx.http.get(xmlrpc_url, follow_redirects=False)
            if xr.status_code in (200, 405) and "xml-rpc server accepts post requests only" in (xr.text or "").lower():
                added = ctx.add_finding(
                    module_id="backend_qa_deep",
                    category="CMS Backend Misconfiguration",
                    title="WordPress XML-RPC Endpoint Enabled (/xmlrpc.php)",
                    severity="medium",
                    cvss_score=5.3,
                    cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:L",
                    cwe_id="CWE-307",
                    owasp_category="A05:2021 Security Misconfiguration",
                    affected_url=xmlrpc_url,
                    proof_signal="GET /xmlrpc.php confirmed active XML-RPC handler",
                    description="WordPress xmlrpc.php is publicly enabled, which is frequently abused for credential brute-forcing (system.multicall) and pingback amplification.",
                    impact="Increases brute-force login and resource-exhaustion risk.",
                    remediation_md="Disable XML-RPC in WordPress or block /xmlrpc.php at the Nginx/LiteSpeed/WAF layer if Jetpack/mobile XML-RPC is not required.",
                    raw_request=f"GET /xmlrpc.php HTTP/1.1\nHost: {ctx.domain}",
                    raw_response=format_http_response(xr, include_body_snippet=True),
                    curl_poc=f"curl -s -i '{xmlrpc_url}'",
                    classification="security_vulnerability",
                    expected_result="HTTP 403/404 on /xmlrpc.php",
                    actual_result=f"HTTP {xr.status_code} XML-RPC active",
                )
                if added:
                    await ctx.emit("checks", "FINDING", "[CMS] WordPress /xmlrpc.php is publicly enabled")
        except Exception:
            pass

        # Check /wp-json/wp/v2/users public enumeration
        wp_users_url = f"{ctx.root_url}/wp-json/wp/v2/users"
        try:
            wu = await ctx.http.get(wp_users_url, follow_redirects=False)
            if wu.status_code == 200 and '"slug"' in (wu.text or "") and "json" in wu.headers.get("content-type", "").lower():
                added = ctx.add_finding(
                    module_id="backend_qa_deep",
                    category="CMS API Exposure",
                    title="WordPress REST API Exposes Author Usernames (/wp-json/wp/v2/users)",
                    severity="low",
                    cvss_score=3.7,
                    cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N",
                    cwe_id="CWE-200",
                    owasp_category="A01:2021 Broken Access Control",
                    affected_url=wp_users_url,
                    proof_signal="GET /wp-json/wp/v2/users returned public JSON user list with slugs",
                    description="The WordPress REST API exposes registered author usernames/slugs without authentication.",
                    impact="Leaks valid login usernames for targeted credential stuffing.",
                    remediation_md="Restrict /wp-json/wp/v2/users to authenticated administrators via a WordPress rest_endpoints filter.",
                    raw_request=f"GET /wp-json/wp/v2/users HTTP/1.1\nHost: {ctx.domain}",
                    raw_response=format_http_response(wu, include_body_snippet=True),
                    curl_poc=f"curl -s '{wp_users_url}'",
                    classification="security_vulnerability",
                    expected_result="HTTP 401/403 on /wp-json/wp/v2/users",
                    actual_result="HTTP 200 OK with public user slugs",
                )
                if added:
                    await ctx.emit("checks", "FINDING", "[CMS] WordPress /wp-json/wp/v2/users publicly exposed")
        except Exception:
            pass

    ctx.add_coverage(
        engine_id="backend_qa_deep",
        category="functional",
        target_ref="Deep Backend QA (404, Assets, Gzip, Cache, CMS)",
        status="tested",
        reason=f"Checked 404 semantics, compression, charset, {len(static_assets)} static asset(s), and CMS hygiene.",
    )

    return ModuleResult(
        module_id="backend_qa_deep",
        name="Deep Backend QA: 404s, Broken Assets, Gzip, Caching & CMS Hygiene",
        category="functional",
        trigger_reason="Always-on fine-grained backend QA checks",
        status="completed",
        duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
        findings_count=len(ctx.findings) - findings_before,
    )
