import sqlite3
import tempfile
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import HTMLResponse, JSONResponse
import httpx
import pytest

from engine.assertions import AssertionEngine
from engine.correlator import correlate_and_deduplicate_findings
from engine.modules import ScanContext
from engine.modules.api_functional_qa import run_api_functional_qa
from engine.modules.api_health import run_api_health_audit
from engine.modules.boundary_edge_qa import run_boundary_edge_qa
from engine.modules.business_logic_qa import run_business_logic_qa
from engine.modules.data_consistency_qa import run_data_consistency_qa
from engine.modules.database_integrity import run_database_integrity
from engine.modules.datetime_timezone_qa import run_datetime_timezone_qa
from engine.modules.schema_contract_qa import run_schema_contract_qa
from engine.modules.search_retrieval_qa import run_search_retrieval_qa
from engine.modules.state_transition_qa import run_state_transition_qa
from engine.test_data import DeterministicTestDataGenerator


def _build_controlled_buggy_app() -> FastAPI:
    """Controlled FastAPI test target with known intentional defects + a healthy control route."""
    target_app = FastAPI()

    @target_app.get("/", response_class=HTMLResponse)
    async def home():
        return HTMLResponse("<html><body><h1>Shop</h1><p>[object Object]</p></body></html>")

    @target_app.get("/api/healthy")
    async def healthy(page: int = Query(default=1, ge=1), limit: int = Query(default=10, ge=1, le=50)):
        start = (page - 1) * limit + 1
        end = min(20, start + limit - 1)
        items = [{"id": i, "price": 10 * i, "status": "active", "created_at": "2026-01-01T00:00:00Z"} for i in range(start, end + 1)]
        return JSONResponse(
            {"total": 20, "per_page": limit, "total_pages": (20 + limit - 1) // limit, "items": items},
            headers={"Cache-Control": "no-store", "X-RateLimit-Limit": "100"},
        )

    @target_app.get("/api/buggy-orders")
    async def buggy_orders(page: int = 1, limit: int = 10):
        if page < 0 or limit <= 0:
            raise HTTPException(status_code=500, detail="Unhandled ZeroDivisionError on boundary")
        return {
            "total": 1,  # Defect 1: declared total < len(items)
            "per_page": 10,
            "total_pages": 5,  # Defect 2: wrong pagination math
            "items": [
                {
                    "id": 77,
                    "subtotal": 50.0,
                    "tax": 5.0,
                    "discount": 0.0,
                    "total": 99.0,  # Defect 3: wrong monetary total
                    "price": 10,
                    "stock": -4,  # Defect 4: negative stock
                    "status": "pending",
                    "completed_at": "2026-01-02T00:00:00Z",  # Defect 5: contradictory state
                    "deleted": True,  # Defect 6: soft-deleted leak
                    "created_at": "2026-01-10T00:00:00Z",
                    "updated_at": "2026-01-01T00:00:00Z",  # Defect 7: updated_at < created_at
                },
                {
                    "id": 77,  # Defect 8: duplicate ID
                    "price": "25.00",  # Defect 9: schema type drift (int vs str)
                    "status": "active",
                },
            ],
        }

    return target_app


class _AsgiHttpAdapter:
    def __init__(self, asgi_app: FastAPI):
        self._client = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=asgi_app),
            base_url="https://controlled.test",
        )

    def is_out_of_scope(self, _url: str) -> bool:
        return False

    async def get(self, url: str, headers=None, **_kwargs) -> httpx.Response:
        return await self._client.get(url, headers=headers)

    async def request(self, method: str, url: str, headers=None, **_kwargs) -> httpx.Response:
        return await self._client.request(method, url, headers=headers)

    async def close(self) -> None:
        await self._client.aclose()


def test_assertion_engine_and_seeded_data_generator():
    ok = AssertionEngine.assert_equals("status", 200, 200)
    assert ok.status == "passed"
    inc = AssertionEngine.inconclusive("dynamic_price", "No oracle available")
    assert inc.status == "inconclusive"

    g1 = DeterministicTestDataGenerator("scan_repro_123")
    g2 = DeterministicTestDataGenerator("scan_repro_123")
    assert g1.seed == g2.seed
    assert g1.realistic_order_payload() == g2.realistic_order_payload()


@pytest.mark.asyncio
async def test_controlled_defect_injection_and_deduplication():
    async def noop_emit(_stage: str, _level: str, _msg: str) -> dict:
        return {}

    # Controlled SQLite DB with a missing PK table
    db_file = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
    db_file.close()
    conn = sqlite3.connect(db_file.name)
    conn.execute("CREATE TABLE audit_events_no_pk (event_name TEXT)")
    conn.commit()
    conn.close()

    controlled_app = _build_controlled_buggy_app()
    adapter = _AsgiHttpAdapter(controlled_app)
    try:
        root_resp = await adapter.get("https://controlled.test/")
        ctx = ScanContext(
            scan_id="scan_controlled",
            org_id="org_acme",
            domain="controlled.test",
            root_url="https://controlled.test",
            profile="deep",
            user_agent="DeepTest-Controlled/1.0",
            blocked_patterns=[],
            scope_rules={"integrationConfig": {"databaseUrl": f"sqlite:///{db_file.name}"}},
            allow_local_dev=True,
            emit=noop_emit,
            http=adapter,
            root_response=root_resp,
            api_endpoints=[
                "https://controlled.test/api/buggy-orders",
                "https://controlled.test/api/healthy",
            ],
        )

        # Execute QA modules against the real controlled FastAPI app
        await run_api_functional_qa(ctx)
        await run_boundary_edge_qa(ctx)
        await run_business_logic_qa(ctx)
        await run_state_transition_qa(ctx)
        await run_datetime_timezone_qa(ctx)
        await run_data_consistency_qa(ctx)
        await run_schema_contract_qa(ctx)
        await run_search_retrieval_qa(ctx)
        await run_database_integrity(ctx)
        await run_api_health_audit(ctx)

        # Correlate & deduplicate cross-module findings
        deduped, merged_count = correlate_and_deduplicate_findings(ctx.findings)
        assert merged_count >= 1  # Multiple modules caught 500 on /api/buggy-orders -> cleanly merged!

        titles = [f.title for f in deduped]
        assert any("Incorrect Monetary Total" in t for t in titles)
        assert any("Duplicate Entity IDs" in t for t in titles)
        assert any("Invalid Negative Business Value" in t for t in titles)
        assert any("Soft-Deleted Records Leaked" in t for t in titles)
        assert any("Impossible Timestamp Chronology" in t for t in titles)
        assert any("Inconsistent JSON Field Types" in t for t in titles)
        assert any("Serialization Token" in t for t in titles)
        assert any("Missing Primary Keys" in t for t in titles)

        # Verify ZERO false positives on the clean /api/healthy endpoint!
        healthy_bugs = [
            f for f in deduped
            if "/api/healthy" in f.affected_url and f.severity in ("critical", "high", "medium")
        ]
        assert len(healthy_bugs) == 0
    finally:
        await adapter.close()
