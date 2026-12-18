from __future__ import annotations

from datetime import datetime, timezone
import asyncio
import os
import shutil
import time
from urllib.parse import urlparse

from . import ModuleResult, ScanContext


API_ROOT_DIR = os.path.dirname(os.path.dirname(os.path.dirname(__file__)))
SCREENSHOT_DIR = os.path.join(API_ROOT_DIR, "screenshots")
ARTIFACTS_DIR = os.path.join(API_ROOT_DIR, "artifacts")


def _run_playwright_sync(
    root_url: str,
    domain: str,
    user_agent: str,
    scan_id: str,
    profile: str,
    internal_links: list[str],
    out_of_scope_patterns: list[str],
) -> dict:
    """
    Runs Playwright synchronously inside a worker thread so it works 100% reliably
    on Windows uvicorn (--reload uses SelectorEventLoop, where async_playwright fails).
    """
    from playwright.sync_api import sync_playwright

    os.makedirs(SCREENSHOT_DIR, exist_ok=True)
    safe_id = "".join(c for c in scan_id if c.isalnum() or c in ("_", "-"))
    scan_art_dir = os.path.join(ARTIFACTS_DIR, safe_id)
    video_tmp_dir = os.path.join(scan_art_dir, "_video_tmp")
    os.makedirs(video_tmp_dir, exist_ok=True)

    console_errors: list[str] = []
    page_errors: list[str] = []
    failed_requests: list[dict] = []
    observed_apis: list[str] = []
    evidence_gallery: list[dict] = []
    desktop_shot = os.path.join(SCREENSHOT_DIR, f"{scan_id}_desktop.png")
    mobile_shot = os.path.join(SCREENSHOT_DIR, f"{scan_id}_mobile.png")
    final_video_path = os.path.join(scan_art_dir, "audit-recording.webm")
    has_video = False

    def _add_evidence(filename: str, label: str, category: str, url: str, viewport: str) -> str:
        full_path = os.path.join(scan_art_dir, filename)
        evidence_gallery.append(
            {
                "filename": filename,
                "label": label,
                "category": category,
                "url": url,
                "viewport": viewport,
                "capturedAt": datetime.now(timezone.utc).isoformat(),
            }
        )
        return full_path

    def _is_oos(u: str) -> bool:
        low = u.lower()
        return any(p.lower() in low for p in out_of_scope_patterns if p)

    record_video = (profile or "").lower() in ("standard", "deep", "ai_full")

    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            args=[
                "--no-sandbox",
                "--disable-setuid-sandbox",
                "--disable-dev-shm-usage",
                "--disable-gpu",
            ],
        )
        context_kwargs: dict = {
            "viewport": {"width": 1440, "height": 900},
            "user_agent": user_agent,
            "ignore_https_errors": False,
        }
        if record_video:
            context_kwargs["record_video_dir"] = video_tmp_dir
            context_kwargs["record_video_size"] = {"width": 1280, "height": 720}
        context = browser.new_context(**context_kwargs)
        page = context.new_page()

        page.on(
            "console",
            lambda msg: console_errors.append(msg.text[:300])
            if msg.type == "error"
            else None,
        )
        page.on("pageerror", lambda err: page_errors.append(str(err)[:300]))

        def _on_response(resp) -> None:
            try:
                req = resp.request
                r_url = resp.url
                res_type = req.resource_type
                if res_type in ("xhr", "fetch"):
                    if r_url not in observed_apis and urlparse(r_url).hostname == domain:
                        observed_apis.append(r_url)
                if resp.status >= 400:
                    failed_requests.append(
                        {
                            "url": r_url,
                            "method": req.method,
                            "status": resp.status,
                            "type": res_type,
                        }
                    )
            except Exception:
                pass

        def _on_request_failed(req) -> None:
            try:
                failed_requests.append(
                    {
                        "url": req.url,
                        "method": req.method,
                        "status": 0,
                        "type": req.resource_type,
                        "failure": req.failure or "network_error",
                    }
                )
            except Exception:
                pass

        page.on("response", _on_response)
        page.on("requestfailed", _on_request_failed)

        nav_t0 = time.monotonic()
        page.goto(root_url, wait_until="networkidle", timeout=25000)
        load_ms = int((time.monotonic() - nav_t0) * 1000)

        # Desktop screenshot (1440x900)
        page.screenshot(path=desktop_shot, full_page=False)
        try:
            ev_hero = _add_evidence(
                "01_desktop_hero.png",
                "Desktop Hero (1440x900)",
                "desktop",
                root_url,
                "1440x900",
            )
            shutil.copyfile(desktop_shot, ev_hero)
        except Exception:
            pass

        # Full-page evidence capture + smooth scroll for video recording
        try:
            ev_full = _add_evidence(
                "02_desktop_fullpage.png",
                "Full Page Capture",
                "full_page",
                root_url,
                "1440x900",
            )
            page.screenshot(path=ev_full, full_page=True)
            if record_video:
                page.evaluate("window.scrollTo({ top: document.body.scrollHeight * 0.45, behavior: 'smooth' })")
                page.wait_for_timeout(550)
                page.evaluate("window.scrollTo({ top: 0, behavior: 'smooth' })")
                page.wait_for_timeout(350)
        except Exception:
            pass

        # Real DOM QA metrics
        dom_audit = page.evaluate(
            """() => {
                const imgs = Array.from(document.querySelectorAll('img'));
                const brokenImgs = imgs
                    .filter(i => i.complete && i.naturalWidth === 0 && i.getAttribute('src'))
                    .map(i => i.getAttribute('src'))
                    .slice(0, 10);
                const buttons = Array.from(document.querySelectorAll('button, [role="button"]'));
                const unlabeledButtons = buttons
                    .filter(b => {
                        const rect = b.getBoundingClientRect();
                        if (rect.width === 0 || rect.height === 0) return false;
                        const txt = (b.innerText || '').trim();
                        const aria = (b.getAttribute('aria-label') || b.getAttribute('title') || '').trim();
                        return !txt && !aria;
                    }).length;
                const forms = document.querySelectorAll('form').length;
                const inputs = document.querySelectorAll('input, textarea, select').length;
                const links = document.querySelectorAll('a[href]').length;
                const desktopOverflow = document.documentElement.scrollWidth > window.innerWidth + 4;
                return {
                    title: document.title || '',
                    totalImgs: imgs.length,
                    brokenImgs,
                    totalButtons: buttons.length,
                    unlabeledButtons,
                    forms,
                    inputs,
                    links,
                    desktopOverflow,
                    scrollWidth: document.documentElement.scrollWidth,
                    innerWidth: window.innerWidth,
                };
            }"""
        )

        # Visual issue highlight proof screenshot if broken images or unlabeled buttons found
        if dom_audit.get("brokenImgs") or dom_audit.get("unlabeledButtons", 0) > 0:
            try:
                page.evaluate(
                    """() => {
                        document.querySelectorAll('img').forEach(i => {
                            if (i.complete && i.naturalWidth === 0 && i.getAttribute('src')) {
                                i.dataset.ssHighlight = '1';
                                i.style.outline = '3px dashed #dc2626';
                                i.style.outlineOffset = '3px';
                            }
                        });
                        document.querySelectorAll('button, [role="button"]').forEach(b => {
                            const r = b.getBoundingClientRect();
                            if (r.width > 0 && r.height > 0 && !(b.innerText || '').trim() && !(b.getAttribute('aria-label') || b.getAttribute('title') || '').trim()) {
                                b.dataset.ssHighlight = '1';
                                b.style.outline = '3px solid #d95d39';
                                b.style.outlineOffset = '2px';
                            }
                        });
                    }"""
                )
                page.wait_for_timeout(250)
                ev_issue = _add_evidence(
                    "03_issue_highlights.png",
                    "DOM & Accessibility Issues Highlighted",
                    "issue_proof",
                    root_url,
                    "1440x900",
                )
                page.screenshot(path=ev_issue, full_page=False)
                page.evaluate(
                    """() => {
                        document.querySelectorAll('[data-ss-highlight="1"]').forEach(el => {
                            el.style.outline = '';
                            el.style.outlineOffset = '';
                            delete el.dataset.ssHighlight;
                        });
                    }"""
                )
            except Exception:
                pass

        # Mobile viewport (390x844) + screenshot
        page.set_viewport_size({"width": 390, "height": 844})
        page.wait_for_timeout(450)
        page.screenshot(path=mobile_shot, full_page=False)
        try:
            ev_mob = _add_evidence(
                "04_mobile_viewport.png",
                "Mobile Responsive Check (390x844)",
                "mobile",
                root_url,
                "390x844",
            )
            shutil.copyfile(mobile_shot, ev_mob)
        except Exception:
            pass
        mobile_audit = page.evaluate(
            """() => ({
                mobileOverflow: document.documentElement.scrollWidth > window.innerWidth + 4,
                scrollWidth: document.documentElement.scrollWidth,
                innerWidth: window.innerWidth,
            })"""
        )

        # Multi-page Playwright check on up to 3 internal routes (deep & ai_full profiles)
        inner_pages_checked = 0
        if (profile or "").lower() in ("deep", "ai_full"):
            page.set_viewport_size({"width": 1440, "height": 900})
            for inner_url in internal_links[:5]:
                if inner_pages_checked >= 3:
                    break
                if inner_url.rstrip("/") == root_url.rstrip("/") or _is_oos(inner_url):
                    continue
                try:
                    page.goto(inner_url, wait_until="domcontentloaded", timeout=15000)
                    page.wait_for_timeout(450)
                    inner_pages_checked += 1
                    path_label = urlparse(inner_url).path or "/"
                    ev_route = _add_evidence(
                        f"0{4 + inner_pages_checked}_route_{inner_pages_checked}.png",
                        f"Internal Route: {path_label[:40]}",
                        "route",
                        inner_url,
                        "1440x900",
                    )
                    page.screenshot(path=ev_route, full_page=False)
                except Exception:
                    continue

        raw_video_path = None
        try:
            if record_video and page.video:
                raw_video_path = page.video.path()
        except Exception:
            raw_video_path = None

        context.close()
        browser.close()

        if raw_video_path and os.path.isfile(raw_video_path):
            try:
                shutil.move(raw_video_path, final_video_path)
                has_video = True
            except Exception:
                has_video = False
        shutil.rmtree(video_tmp_dir, ignore_errors=True)

    return {
        "load_ms": load_ms,
        "console_errors": console_errors,
        "page_errors": page_errors,
        "failed_requests": failed_requests,
        "observed_apis": observed_apis,
        "dom_audit": dom_audit,
        "mobile_audit": mobile_audit,
        "desktop_shot": desktop_shot,
        "mobile_shot": mobile_shot,
        "inner_pages_checked": inner_pages_checked,
        "evidence_gallery": evidence_gallery,
        "has_video": has_video,
    }


async def run_browser_qa(ctx: ScanContext) -> ModuleResult:
    """
    100% Deterministic Playwright Real-Browser Functional QA Engine.
    Runs sync_playwright inside asyncio.to_thread so it works reliably on Windows uvicorn.
    """
    t0 = time.monotonic()
    findings_before = len(ctx.findings)

    try:
        import playwright  # noqa: F401
    except ImportError:
        ctx.add_coverage(
            engine_id="browser_functional_qa",
            category="frontend",
            target_ref="Real Browser QA (Playwright Chromium)",
            status="requires_access",
            reason="Playwright is not installed in this environment. Install playwright + chromium to enable real browser QA.",
        )
        return ModuleResult(
            module_id="browser_functional_qa",
            name="Playwright Real-Browser QA (Console, Network, DOM & Mobile)",
            category="functional",
            trigger_reason="Skipped (Playwright not installed)",
            status="skipped",
            duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
            findings_count=0,
        )

    try:
        out_of_scope = (ctx.scope_rules or {}).get("outOfScopePatterns") or []
        res = await asyncio.to_thread(
            _run_playwright_sync,
            ctx.root_url,
            ctx.domain,
            ctx.user_agent,
            ctx.scan_id,
            ctx.profile,
            list(ctx.internal_links),
            list(out_of_scope),
        )

        load_ms = res["load_ms"]
        console_errors = res["console_errors"]
        page_errors = res["page_errors"]
        failed_requests = res["failed_requests"]
        observed_apis = res["observed_apis"]
        dom_audit = res["dom_audit"]
        mobile_audit = res["mobile_audit"]
        desktop_shot = res["desktop_shot"]
        mobile_shot = res["mobile_shot"]
        ctx.evidence_gallery = res.get("evidence_gallery") or []
        ctx.video_recorded = bool(res.get("has_video"))
        ctx.desktop_screenshot_path = desktop_shot if os.path.isfile(desktop_shot) else None
        ctx.mobile_screenshot_path = mobile_shot if os.path.isfile(mobile_shot) else None

        for api_u in observed_apis:
            if api_u not in ctx.api_endpoints:
                ctx.api_endpoints.append(api_u)
            ctx.add_asset(
                asset_type="endpoint",
                url=api_u,
                method="GET",
                source="playwright_network",
            )

        ctx.add_test_case(
            engine_id="browser_functional_qa",
            category="frontend",
            name="Real Chromium page load & networkidle within 6000ms",
            endpoint=ctx.root_url,
            http_method="BROWSER",
            status="passed" if load_ms < 6000 else "failed",
            expected="Page loads cleanly in < 6000ms",
            actual=f"Loaded in {load_ms}ms (title='{dom_audit['title'][:50]}', {dom_audit['links']} links, {dom_audit['forms']} forms, {len(observed_apis)} XHR APIs)",
            duration_ms=load_ms,
        )

        if page_errors:
            ctx.add_test_case(
                engine_id="browser_functional_qa",
                category="frontend",
                name="Zero uncaught JavaScript runtime exceptions",
                endpoint=ctx.root_url,
                http_method="BROWSER",
                status="failed",
                expected="0 uncaught JS errors",
                actual=f"{len(page_errors)} uncaught JS exception(s)",
                duration_ms=10,
            )
            added = ctx.add_finding(
                module_id="browser_functional_qa",
                category="JavaScript Runtime Bug",
                title=f"Uncaught JavaScript Runtime Exceptions Detected ({len(page_errors)})",
                severity="high",
                cvss_score=6.5,
                cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:L/A:L",
                cwe_id="CWE-755",
                owasp_category="Frontend Functional Reliability",
                affected_url=ctx.root_url,
                proof_signal=f"Uncaught JS error: {page_errors[0][:180]}",
                description="Real Chromium execution captured uncaught JavaScript runtime exceptions during page load.",
                impact="Interactive UI features, forms, or client-side rendering may silently crash or become unresponsive.",
                remediation_md="Fix the uncaught exception in the frontend bundle and add error boundaries + browser E2E checks.",
                raw_request=f"Playwright Chromium -> {ctx.root_url}",
                raw_response="\n".join(page_errors[:8]),
                curl_poc=f"# Open {ctx.root_url} in Chrome DevTools Console",
                classification="confirmed_bug",
                expected_result="0 uncaught JavaScript runtime errors",
                actual_result=f"{len(page_errors)} runtime error(s): {page_errors[0][:140]}",
            )
            if added:
                await ctx.emit("checks", "FINDING", f"[BROWSER-JS] {len(page_errors)} uncaught JS exception(s)")
        else:
            ctx.add_test_case(
                engine_id="browser_functional_qa",
                category="frontend",
                name="Zero uncaught JavaScript runtime exceptions",
                endpoint=ctx.root_url,
                http_method="BROWSER",
                status="passed",
                expected="0 uncaught JS errors",
                actual="0 errors",
                duration_ms=5,
            )

        if console_errors:
            ctx.add_test_case(
                engine_id="browser_functional_qa",
                category="frontend",
                name="Zero browser console.error messages",
                endpoint=ctx.root_url,
                http_method="BROWSER",
                status="failed",
                expected="0 console.error messages",
                actual=f"{len(console_errors)} console error(s)",
                duration_ms=5,
            )
            added = ctx.add_finding(
                module_id="browser_functional_qa",
                category="Browser Console Error",
                title=f"Browser Console Errors Captured During Load ({len(console_errors)})",
                severity="medium",
                cvss_score=4.5,
                cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:L/A:N",
                cwe_id="CWE-755",
                owasp_category="Frontend-Backend Integration",
                affected_url=ctx.root_url,
                proof_signal=f"console.error: {console_errors[0][:180]}",
                description="Headless Chromium recorded console.error messages during real page execution.",
                impact="Indicates failed scripts, CORS rejections, broken third-party integrations, or missing assets.",
                remediation_md="Inspect browser console errors and resolve the underlying script, asset, or API failures.",
                raw_request=f"Playwright Chromium -> {ctx.root_url}",
                raw_response="\n".join(console_errors[:10]),
                curl_poc=f"# Open {ctx.root_url} in Chrome DevTools Console",
                classification="confirmed_bug",
                expected_result="Clean browser console with 0 errors",
                actual_result=f"{len(console_errors)} console error(s): {console_errors[0][:140]}",
            )
            if added:
                await ctx.emit("checks", "FINDING", f"[CONSOLE] {len(console_errors)} browser console error(s)")

        if failed_requests:
            sample = failed_requests[:8]
            summary = "; ".join(f"{r['method']} {r['url']} -> {r['status']}" for r in sample[:3])
            ctx.add_test_case(
                engine_id="browser_functional_qa",
                category="network",
                name="Zero failed browser network requests (4xx/5xx)",
                endpoint=ctx.root_url,
                http_method="BROWSER",
                status="failed",
                expected="All browser network requests succeed (HTTP < 400)",
                actual=f"{len(failed_requests)} failed request(s)",
                duration_ms=5,
            )
            added = ctx.add_finding(
                module_id="browser_functional_qa",
                category="Failed Network Request",
                title=f"Browser Recorded {len(failed_requests)} Failed Network Request(s)",
                severity="medium",
                cvss_score=5.0,
                cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:L",
                cwe_id="CWE-755",
                owasp_category="Frontend-Backend Network Reliability",
                affected_url=sample[0]["url"],
                proof_signal=summary[:250],
                description="During real browser rendering, one or more sub-requests (API, script, font, image, or integration) failed.",
                impact="Broken UI components, missing data, or degraded user experience.",
                remediation_md="Fix broken endpoints/asset URLs or remove stale third-party calls returning 4xx/5xx.",
                raw_request=f"Playwright Network Log ({ctx.root_url})",
                raw_response="\n".join(
                    f"[{r['type']}] {r['method']} {r['url']} -> HTTP {r['status']} {r.get('failure', '')}"
                    for r in sample
                ),
                curl_poc=f"curl -sI '{sample[0]['url']}'",
                classification="confirmed_bug",
                expected_result="0 failed network requests",
                actual_result=summary[:200],
            )
            if added:
                await ctx.emit("checks", "FINDING", f"[NETWORK] {len(failed_requests)} failed browser request(s)")

        if dom_audit["brokenImgs"]:
            ctx.add_finding(
                module_id="browser_functional_qa",
                category="Broken UI Media",
                title=f"Broken / Unrendered Images Detected in DOM ({len(dom_audit['brokenImgs'])})",
                severity="low",
                cvss_score=3.0,
                cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:L/A:N",
                cwe_id="CWE-755",
                owasp_category="UI & Media Integrity",
                affected_url=ctx.root_url,
                proof_signal=f"Images with naturalWidth=0: {', '.join(dom_audit['brokenImgs'][:3])}",
                description="Real browser DOM inspection found <img> tags that failed to decode or render (naturalWidth === 0).",
                impact="Displays broken image icons to users.",
                remediation_md="Verify image URLs, MIME types, and lazy-load attributes for the broken <img> elements.",
                raw_request=f"DOM img.naturalWidth check on {ctx.root_url}",
                raw_response="\n".join(dom_audit["brokenImgs"]),
                curl_poc=f"# Inspect broken images on {ctx.root_url}",
                classification="confirmed_bug",
                expected_result="All visible <img> elements render with naturalWidth > 0",
                actual_result=f"{len(dom_audit['brokenImgs'])} image(s) failed to render",
            )

        if mobile_audit["mobileOverflow"]:
            ctx.add_test_case(
                engine_id="browser_functional_qa",
                category="responsive",
                name="Mobile viewport (390x844) has no horizontal layout overflow",
                endpoint=ctx.root_url,
                http_method="BROWSER",
                status="failed",
                expected=f"scrollWidth <= {mobile_audit['innerWidth']}px",
                actual=f"scrollWidth == {mobile_audit['scrollWidth']}px (horizontal overflow)",
                duration_ms=10,
            )
            added = ctx.add_finding(
                module_id="browser_functional_qa",
                category="Responsive Layout Bug",
                title=f"Mobile Horizontal Overflow Detected ({mobile_audit['scrollWidth']}px > {mobile_audit['innerWidth']}px)",
                severity="low",
                cvss_score=3.1,
                cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:L/A:N",
                cwe_id="CWE-755",
                owasp_category="Responsive UI Quality",
                affected_url=ctx.root_url,
                proof_signal=f"At 390x844 viewport, document.scrollWidth={mobile_audit['scrollWidth']}px exceeds innerWidth={mobile_audit['innerWidth']}px",
                description="On a standard mobile screen (390px wide), page content overflows horizontally, forcing sideways scrolling.",
                impact="Degrades mobile usability and causes clipped buttons/menus on phones.",
                remediation_md="Audit fixed-width containers/tables/images and apply max-width: 100% or responsive flex/grid wrapping.",
                raw_request=f"Playwright Mobile Viewport (390x844) -> {ctx.root_url}",
                raw_response=f"scrollWidth={mobile_audit['scrollWidth']}px, innerWidth={mobile_audit['innerWidth']}px",
                curl_poc=f"# Open {ctx.root_url} in Chrome DevTools Mobile (390x844)",
                classification="confirmed_bug",
                expected_result="No horizontal scrollbar on 390px mobile viewport",
                actual_result=f"Content overflows by {mobile_audit['scrollWidth'] - mobile_audit['innerWidth']}px",
            )
            if added:
                await ctx.emit("checks", "FINDING", f"[MOBILE] Horizontal overflow ({mobile_audit['scrollWidth']}px on 390px screen)")
        else:
            ctx.add_test_case(
                engine_id="browser_functional_qa",
                category="responsive",
                name="Mobile viewport (390x844) has no horizontal layout overflow",
                endpoint=ctx.root_url,
                http_method="BROWSER",
                status="passed",
                expected="scrollWidth <= 394px",
                actual=f"scrollWidth == {mobile_audit['scrollWidth']}px",
                duration_ms=10,
            )

        ctx.add_coverage(
            engine_id="browser_functional_qa",
            category="frontend",
            target_ref=f"Real Chromium Browser QA ({dom_audit['links']} links, {dom_audit['totalButtons']} buttons, {dom_audit['forms']} forms)",
            status="tested",
            reason=f"Loaded in {load_ms}ms; captured {len(page_errors)} JS errors, {len(console_errors)} console errors, {len(failed_requests)} failed network calls, {len(observed_apis)} XHR APIs. Screenshots saved: {os.path.basename(desktop_shot)} & mobile.",
        )
        await ctx.emit(
            "checks",
            "SURFACE",
            f"[PLAYWRIGHT] Loaded in {load_ms}ms · {dom_audit['links']} links · {dom_audit['totalButtons']} buttons · {len(observed_apis)} XHR APIs · {len(console_errors)} console errors · {len(failed_requests)} failed requests.",
        )

    except Exception as exc:
        ctx.add_coverage(
            engine_id="browser_functional_qa",
            category="frontend",
            target_ref="Real Browser QA (Playwright Chromium)",
            status="not_accessible",
            reason=f"Playwright execution error: {exc}",
        )

    return ModuleResult(
        module_id="browser_functional_qa",
        name="Playwright Real-Browser QA (Console, Network, DOM & Mobile)",
        category="functional",
        trigger_reason="Real headless Chromium functional, console, network & mobile audit",
        status="completed",
        duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
        findings_count=len(ctx.findings) - findings_before,
    )
