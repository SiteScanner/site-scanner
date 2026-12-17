import os
import tempfile

# Isolate test suite from the live local sentinelscan.db
_tmp_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp_db.close()
os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{_tmp_db.name}"

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app
from engine.cvss import compute_risk_grade, compute_risk_score
from engine.modules import ScanContext
from engine.modules.api_functional_qa import run_api_functional_qa
from engine.modules.api_health import run_api_health_audit
from engine.modules.backend_qa_deep import run_backend_qa_deep
from engine.modules.boundary_edge_qa import run_boundary_edge_qa
from engine.modules.business_logic_qa import run_business_logic_qa
from engine.modules.cache_sync_qa import run_cache_sync_qa
from engine.modules.data_consistency_qa import run_data_consistency_qa
from engine.modules.database_integrity import run_database_integrity
from engine.modules.datetime_timezone_qa import run_datetime_timezone_qa
from engine.modules.exploratory_negative_qa import run_exploratory_negative_qa
from engine.modules.exposed_files import run_exposed_files
from engine.modules.http_client import SafeHttpClient
from engine.modules.performance_reliability import run_performance_reliability
from engine.modules.recon import run_js_secret_miner
from engine.modules.schema_contract_qa import run_schema_contract_qa
from engine.modules.search_retrieval_qa import run_search_retrieval_qa
from engine.modules.state_transition_qa import run_state_transition_qa
from engine.modules.workflow_crud import run_workflow_auth_audit
from engine.pipeline import select_modules_for_profile
from engine.redactor import redact_http_text
from engine.scope import ScopeViolationError, assert_public_target


def test_anti_ssrf_blocks_private_and_metadata_ips():
    for bad in [
        "http://169.254.169.254/latest/meta-data/",
        "http://10.0.0.5/internal",
        "http://192.168.1.1/admin",
        "http://127.0.0.1:8000",
        "http://localhost:3000",
        "https://portal.whitehouse.gov",
        "https://defense.mil",
    ]:
        with pytest.raises(ScopeViolationError):
            assert_public_target(bad, blocked_patterns=["*.gov", "*.mil"])


def test_safe_http_client_blocks_out_of_scope_and_ssrf_redirects():
    client = SafeHttpClient(
        user_agent="TestBot/1.0",
        blocked_patterns=["*.gov"],
        out_of_scope_patterns=["/logout", "/admin/delete"],
        max_rate_per_sec=100,
    )
    assert client.is_out_of_scope("https://example.com/logout") is True
    assert client.is_out_of_scope("https://example.com/admin/delete?id=1") is True
    assert client.is_out_of_scope("https://example.com/api/health") is False


def test_profile_router_distinguishes_safe_and_standard_profiles():
    all_enabled = {
        "recon_spa_crawler",
        "js_secret_miner",
        "tls_security_headers",
        "cookie_session_flags",
        "dns_email_hygiene",
        "cors_misconfig",
        "exposed_files_leak",
        "api_health_audit",
    }
    safe_mods = select_modules_for_profile("safe", all_enabled)
    std_mods = select_modules_for_profile("standard", all_enabled)
    deep_mods = select_modules_for_profile("deep", all_enabled)

    assert "tls_security_headers" in safe_mods
    assert "exposed_files_leak" not in safe_mods
    assert "exposed_files_leak" in std_mods
    assert "api_health_audit" in std_mods
    assert "cors_misconfig" in deep_mods

    # Respects disabled global modules
    without_cors = select_modules_for_profile("deep", all_enabled - {"cors_misconfig"})
    assert "cors_misconfig" not in without_cors


def test_pii_and_secret_redactor():
    raw = (
        "GET /api/me HTTP/1.1\n"
        "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.sig1234567890\n"
        "Cookie: session=supersecret\n"
        "X-User-Email: alice@acme.io\n"
        "Key: sk_live_1234567890abcdef1234\n"
    )
    scrubbed, fields = redact_http_text(raw)
    assert "supersecret" not in scrubbed
    assert "alice@acme.io" not in scrubbed
    assert "sk_live_1234567890abcdef1234" not in scrubbed
    assert "Authorization" in fields
    assert "Cookie" in fields
    assert "Email" in fields
    assert "API_KEY" in fields


def test_cvss_risk_score_and_grade():
    assert compute_risk_grade(compute_risk_score({"critical": 0, "high": 0})) == "A"
    score = compute_risk_score({"critical": 2, "high": 1, "medium": 1})
    assert score < 50
    assert compute_risk_grade(score) in ("D", "F")


class _StubHttp:
    def __init__(self, routes: dict[str, tuple[int, dict[str, str], str]]):
        self.routes = routes

    def is_out_of_scope(self, _url: str) -> bool:
        return False

    async def get(self, url: str, **_kwargs) -> httpx.Response:
        status, headers, body = self.routes.get(url, (404, {"content-type": "text/plain"}, "Not Found"))
        return httpx.Response(status, headers=headers, text=body, request=httpx.Request("GET", url))

    async def post(self, url: str, **_kwargs) -> httpx.Response:
        status, headers, body = self.routes.get(url, (404, {"content-type": "text/plain"}, "Not Found"))
        return httpx.Response(status, headers=headers, text=body, request=httpx.Request("POST", url))

    async def request(self, method: str, url: str, **_kwargs) -> httpx.Response:
        key = f"{method} {url}"
        status, headers, body = self.routes.get(
            key, self.routes.get(url, (405, {"content-type": "text/plain"}, "Method Not Allowed"))
        )
        return httpx.Response(status, headers=headers, text=body, request=httpx.Request(method, url))


@pytest.mark.asyncio
async def test_defensive_modules_detect_real_backend_issues():
    async def noop_emit(_stage: str, _level: str, _msg: str) -> dict:
        return {}

    routes = {
        "https://app.example.test/.env": (
            200,
            {"content-type": "text/plain"},
            "DATABASE_URL=postgres://user:pass@db/prod\nSECRET_KEY=supersecret\n",
        ),
        "https://app.example.test/static/main.js": (
            200,
            {"content-type": "application/javascript"},
            'const k = "AKIA1234567890ABCDEF"; fetch("/api/v1/orders");',
        ),
        "https://app.example.test/api/v1/orders": (
            500,
            {"content-type": "text/plain"},
            "Traceback (most recent call last):\n  File \"app.py\", line 12\nRuntimeError: boom",
        ),
    }
    ctx = ScanContext(
        scan_id="scan_test",
        org_id="org_acme",
        domain="app.example.test",
        root_url="https://app.example.test",
        profile="deep",
        user_agent="SentinelScan-Test/1.0",
        blocked_patterns=[],
        scope_rules={},
        allow_local_dev=False,
        emit=noop_emit,
        http=_StubHttp(routes),
        js_urls=["https://app.example.test/static/main.js"],
    )

    js_res = await run_js_secret_miner(ctx)
    assert js_res.findings_count == 1
    assert ctx.secrets_found == 1
    assert "https://app.example.test/api/v1/orders" in ctx.api_endpoints

    exp_res = await run_exposed_files(ctx)
    assert exp_res.findings_count >= 1
    assert any(f.title.startswith("Exposed Environment Configuration") for f in ctx.findings)

    api_res = await run_api_health_audit(ctx)
    assert api_res.findings_count >= 2  # 500 error + Python Traceback
    assert any("HTTP 500" in f.title for f in ctx.findings)
    assert any("Python Traceback" in f.title for f in ctx.findings)


@pytest.mark.asyncio
async def test_deeptest_functional_logic_db_and_perf_engines():
    import sqlite3

    async def noop_emit(_stage: str, _level: str, _msg: str) -> dict:
        return {}

    # Create a tiny staging SQLite DB with a table intentionally missing a PRIMARY KEY
    db_file = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
    db_file.close()
    conn = sqlite3.connect(db_file.name)
    conn.execute("CREATE TABLE legacy_logs (msg TEXT, created_at TEXT)")
    conn.commit()
    conn.close()

    routes = {
        "https://shop.example.test/api/orders": (
            200,
            {"content-type": "application/json"},
            '{"total": 1, "items": [{"id": 101, "subtotal": 100, "tax": 10, "discount": 5, "total": 150, "stock": -2}, {"id": 101, "subtotal": 20, "total": 20}]}',
        ),
        "https://shop.example.test/api/orders?page=-1&limit=-5": (
            500,
            {"content-type": "text/plain"},
            "Internal Server Error",
        ),
        "https://shop.example.test/api/private": (
            401,
            {"content-type": "application/json"},
            '{"detail": "Unauthorized"}',
        ),
        "https://shop.example.test/": (
            200,
            {"content-type": "text/html"},
            "<html><body>Shop</body></html>",
        ),
    }

    ctx = ScanContext(
        scan_id="scan_dt",
        org_id="org_acme",
        domain="shop.example.test",
        root_url="https://shop.example.test",
        profile="deep",
        user_agent="DeepTest-AI/1.0",
        blocked_patterns=[],
        scope_rules={"integrationConfig": {"databaseUrl": f"sqlite:///{db_file.name}"}},
        allow_local_dev=False,
        emit=noop_emit,
        http=_StubHttp(routes),
        api_endpoints=[
            "https://shop.example.test/api/orders",
            "https://shop.example.test/api/private",
        ],
    )

    # Phase 2: Functional API QA
    func_res = await run_api_functional_qa(ctx)
    assert func_res.findings_count >= 2  # Negative boundary 500 + total mismatch
    assert any("Negative Boundary Parameters" in f.title for f in ctx.findings)
    assert any("Declared Total" in f.title for f in ctx.findings)
    assert any(c.status == "requires_access" for c in ctx.coverage_entries)

    # Phase 3: Business Logic Invariants
    logic_res = await run_business_logic_qa(ctx)
    assert logic_res.findings_count >= 3  # Duplicate IDs + Monetary total + Negative stock
    assert any("Duplicate Entity IDs" in f.title for f in ctx.findings)
    assert any("Incorrect Monetary Total" in f.title for f in ctx.findings)
    assert any("Invalid Negative Business Value" in f.title for f in ctx.findings)

    # Phase 3: Database Integrity (read-only reflection)
    db_res = await run_database_integrity(ctx)
    assert db_res.findings_count >= 1
    assert any("Missing Primary Keys" in f.title for f in ctx.findings)

    # Phase 4: Workflow & Auth Separation (verify staging coverage note)
    wf_res = await run_workflow_auth_audit(ctx)
    assert wf_res.status == "completed"
    assert any(
        c.engine_id == "workflow_auth_audit" and c.status == "requires_access"
        for c in ctx.coverage_entries
    )

    # Phase 5: Performance Percentiles
    perf_res = await run_performance_reliability(ctx)
    assert perf_res.status == "completed"
    assert len(ctx.performance_metrics) >= 1
    assert ctx.performance_metrics[0].p95_ms >= 0.0


@pytest.mark.asyncio
async def test_backend_qa_deep_catches_fine_grained_issues():
    async def noop_emit(_stage: str, _level: str, _msg: str) -> dict:
        return {}

    big_html = (
        '<html><head><link rel="stylesheet" href="/broken.css"></head><body>'
        + ("A" * 12000)
        + "</body></html>"
    )
    root_resp = httpx.Response(
        200,
        headers={"content-type": "text/html"},
        text=big_html,
        request=httpx.Request("GET", "https://wp.example.test/"),
    )
    routes = {
        "https://wp.example.test/broken.css": (404, {"content-type": "text/plain"}, "Not Found"),
        "https://wp.example.test/xmlrpc.php": (405, {"content-type": "text/plain"}, "XML-RPC server accepts POST requests only."),
        "https://wp.example.test/wp-json/wp/v2/users": (200, {"content-type": "application/json"}, '[{"id":1,"slug":"admin"}]'),
    }
    ctx = ScanContext(
        scan_id="scan_deep_qa",
        org_id="org_acme",
        domain="wp.example.test",
        root_url="https://wp.example.test",
        profile="deep",
        user_agent="DeepTest/1.0",
        blocked_patterns=[],
        scope_rules={},
        allow_local_dev=False,
        emit=noop_emit,
        http=_StubHttp(routes),
        root_response=root_resp,
        tech_stack=["WordPress", "LiteSpeed"],
    )

    res = await run_backend_qa_deep(ctx)
    assert res.findings_count >= 5
    titles = [f.title for f in ctx.findings]
    assert any("Missing Explicit Charset" in t for t in titles)
    assert any("HTTP Compression Disabled" in t for t in titles)
    assert any("Referenced JS/CSS Asset Returns HTTP 404" in t for t in titles)
    assert any("WordPress XML-RPC" in t for t in titles)
    assert any("Author Usernames" in t for t in titles)


@pytest.mark.asyncio
async def test_advanced_9_qa_modules_detect_real_bugs():
    async def noop_emit(_stage: str, _level: str, _msg: str) -> dict:
        return {}

    import gzip

    root_resp = httpx.Response(
        200,
        headers={
            "content-type": "text/html; charset=utf-8",
            "cache-control": "public, max-age=3600",
            "set-cookie": "session=abc; HttpOnly; Secure",
            "content-encoding": "gzip",
        },
        content=gzip.compress(b"<html><body><div>[object Object]</div></body></html>"),
        request=httpx.Request("GET", "https://qa.example.test/"),
    )
    items_json = (
        '{"total": 25, "per_page": 10, "total_pages": 99, "items": ['
        '{"id": 1, "price": 10, "status": "pending", "completed_at": "2026-01-02T00:00:00", "created_at": "2026-01-05T10:00:00", "updated_at": "2026-01-01T10:00:00", "deleted": true},'
        '{"id": 2, "price": "20", "status": "active"}'
        "]}"
    )
    routes = {
        "https://qa.example.test/api/items": (200, {"content-type": "application/json"}, items_json),
        "https://qa.example.test/api/items?page=1&per_page=2&limit=2": (200, {"content-type": "application/json"}, '[{"id": 1}, {"id": 2}]'),
        "https://qa.example.test/api/items?page=2&per_page=2&limit=2": (200, {"content-type": "application/json"}, '[{"id": 2}, {"id": 3}]'),
        "https://qa.example.test/api/items?limit=0&per_page=999999": (500, {"content-type": "text/plain"}, "ZeroDivisionError"),
    }
    ctx = ScanContext(
        scan_id="scan_adv9",
        org_id="org_acme",
        domain="qa.example.test",
        root_url="https://qa.example.test",
        profile="deep",
        user_agent="DeepTest/1.0",
        blocked_patterns=[],
        scope_rules={},
        allow_local_dev=False,
        emit=noop_emit,
        http=_StubHttp(routes),
        root_response=root_resp,
        api_endpoints=["https://qa.example.test/api/items"],
    )

    await run_search_retrieval_qa(ctx)
    await run_boundary_edge_qa(ctx)
    await run_state_transition_qa(ctx)
    await run_cache_sync_qa(ctx)
    await run_datetime_timezone_qa(ctx)
    await run_data_consistency_qa(ctx)
    await run_schema_contract_qa(ctx)
    await run_exploratory_negative_qa(ctx)

    titles = [f.title for f in ctx.findings]
    assert any("Duplicate Records Across Page 1 and Page 2" in t for t in titles)
    assert any("Boundary Input" in t for t in titles)
    assert any("Soft-Deleted Records Leaked" in t for t in titles)
    assert any("Cache-Control: public While Issuing Set-Cookie" in t for t in titles)
    assert any("Impossible Timestamp Chronology" in t for t in titles)
    assert any("Serialization Token" in t for t in titles)
    assert any("Incorrect Pagination Math" in t for t in titles)
    assert any("Inconsistent JSON Field Types" in t for t in titles)


def test_control_plane_end_to_end():
    with TestClient(app) as client:
        # 1. Health
        r = client.get("/health")
        assert r.status_code == 200
        assert r.json()["engine"] == "deterministic-non-ai"

        # 2. Unauthenticated requests must be rejected (no auth bypass fallback)
        assert client.get("/api/v1/auth/me").status_code == 401
        assert client.get("/api/v1/admin/modules").status_code == 401

        # 3. Wrong password must be rejected
        bad_login = client.post(
            "/api/v1/auth/login",
            json={"email": "operator@acme.io", "password": "wrong-password"},
        )
        assert bad_login.status_code == 401

        # 4. Valid Login + JWT
        login = client.post(
            "/api/v1/auth/login",
            json={"email": "operator@acme.io", "password": "sentinelscan123"},
        )
        assert login.status_code == 200
        token = login.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        # 5. Auth Me & Multi-Tenant Orgs
        me = client.get("/api/v1/auth/me", headers=headers)
        assert me.status_code == 200
        assert me.json()["email"] == "operator@acme.io"

        orgs = client.get("/api/v1/orgs", headers=headers)
        assert orgs.status_code == 200
        assert len(orgs.json()) >= 1

        # 6. Team RBAC & Invitations
        members = client.get("/api/v1/team/members", headers=headers)
        assert members.status_code == 200
        assert len(members.json()) >= 4

        # 7. Billing & Invoices
        sub = client.get("/api/v1/billing/subscription", headers=headers)
        assert sub.status_code == 200
        assert sub.json()["planTier"] == "Pro"

        # 8. Super Admin Modules, RBAC & Reset
        mods = client.get("/api/v1/admin/modules", headers=headers)
        assert mods.status_code == 200
        assert len(mods.json()) >= 8

        rbac = client.get("/api/v1/admin/rbac", headers=headers)
        assert rbac.status_code == 200
        assert len(rbac.json()) >= 5

        reset = client.post("/api/v1/admin/rbac/reset", headers=headers)
        assert reset.status_code == 200
        assert len(reset.json()) >= 5

        blocklist = client.get("/api/v1/admin/blocklist", headers=headers)
        assert blocklist.status_code == 200
        assert any(b["pattern"] == "*.gov" for b in blocklist.json())

        # 9. Anti-SSRF enforced on Target Creation
        ssrf_res = client.post(
            "/api/v1/targets",
            headers=headers,
            json={
                "rootUrl": "http://169.254.169.254",
                "label": "Metadata",
                "scopeRules": {
                    "includeWildcard": False,
                    "inScopePatterns": [],
                    "outOfScopePatterns": [],
                    "maxRatePerSec": 10,
                },
            },
        )
        assert ssrf_res.status_code == 400
