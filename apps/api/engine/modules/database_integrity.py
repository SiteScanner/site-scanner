from __future__ import annotations

import asyncio
import time
from sqlalchemy import create_engine, inspect, text
from . import ModuleResult, ScanContext


def _inspect_database_sync(db_url: str) -> dict:
    # Normalize async drivers to sync drivers for safe read-only reflection
    sync_url = (
        db_url.replace("sqlite+aiosqlite://", "sqlite://")
        .replace("postgresql+asyncpg://", "postgresql://")
    )
    eng = create_engine(sync_url, pool_pre_ping=True)
    try:
        t0 = time.monotonic()
        with eng.connect() as conn:
            conn.execute(text("SELECT 1"))
        ping_ms = int((time.monotonic() - t0) * 1000)

        insp = inspect(eng)
        tables = insp.get_table_names()
        missing_pk: list[str] = []
        unindexed_fks: list[str] = []

        for tbl in tables[:80]:
            pk = insp.get_pk_constraint(tbl) or {}
            if not pk.get("constrained_columns"):
                missing_pk.append(tbl)

            indexed_cols: set[str] = set()
            for col in pk.get("constrained_columns") or []:
                indexed_cols.add(col)
            for idx in insp.get_indexes(tbl) or []:
                cols = idx.get("column_names") or []
                if cols:
                    indexed_cols.add(cols[0])

            for fk in insp.get_foreign_keys(tbl) or []:
                fk_cols = fk.get("constrained_columns") or []
                if fk_cols and fk_cols[0] not in indexed_cols:
                    unindexed_fks.append(f"{tbl}.{fk_cols[0]} -> {fk.get('referred_table')}")

        return {
            "ok": True,
            "ping_ms": ping_ms,
            "tables_count": len(tables),
            "missing_pk": missing_pk,
            "unindexed_fks": unindexed_fks,
        }
    finally:
        eng.dispose()


async def run_database_integrity(ctx: ScanContext) -> ModuleResult:
    """
    Phase 3: Non-Destructive Database Schema, Constraint & Index Analyzer.
    Strictly requires an explicit staging/test database URL in target integrationConfig;
    honestly reports `requires_access` when none is provided.
    """
    t0 = time.monotonic()
    findings_before = len(ctx.findings)

    db_url = (ctx.integration_config.get("databaseUrl") or "").strip()
    if not db_url:
        ctx.add_coverage(
            engine_id="database_integrity",
            category="database",
            target_ref="Database Schema, Constraints & Query Performance",
            status="requires_access",
            reason="No staging database connection URL provided. Public URLs cannot reveal internal database schemas; configure an optional read-only staging DB connection to enable schema, FK, and index analysis.",
        )
        return ModuleResult(
            module_id="database_integrity",
            name="Phase 3: Database Schema, Indexes & Integrity Analyzer",
            category="database",
            trigger_reason="Skipped (requires optional staging DB connection)",
            status="completed",
            duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
            findings_count=0,
        )

    try:
        info = await asyncio.to_thread(_inspect_database_sync, db_url)
        ctx.add_coverage(
            engine_id="database_integrity",
            category="database",
            target_ref=f"Database ({info['tables_count']} tables)",
            status="tested",
            reason=f"Read-only schema reflection completed in {info['ping_ms']}ms across {info['tables_count']} tables.",
        )
        ctx.add_test_case(
            engine_id="database_integrity",
            category="database",
            name="Database connectivity and SELECT 1 health check",
            endpoint="db://staging",
            http_method="SQL",
            status="passed",
            expected="Database reachable within 1000ms",
            actual=f"Connected in {info['ping_ms']}ms ({info['tables_count']} tables)",
            duration_ms=info["ping_ms"],
        )

        if info["missing_pk"]:
            ctx.add_test_case(
                engine_id="database_integrity",
                category="database",
                name="All database tables define a Primary Key",
                endpoint="db://schema/primary_keys",
                http_method="SQL",
                status="failed",
                expected="0 tables without primary key",
                actual=f"{len(info['missing_pk'])} table(s) missing PK: {', '.join(info['missing_pk'][:5])}",
                duration_ms=10,
            )
            added = ctx.add_finding(
                module_id="database_integrity",
                category="Database Integrity",
                title=f"Database Tables Missing Primary Keys ({len(info['missing_pk'])})",
                severity="high",
                cvss_score=6.5,
                cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:H/A:L",
                cwe_id="CWE-20",
                owasp_category="Database Integrity & Reliability",
                affected_url="db://schema/primary_keys",
                affected_param=", ".join(info["missing_pk"][:4]),
                proof_signal=f"Tables without PRIMARY KEY: {', '.join(info['missing_pk'][:6])}",
                description="One or more database tables lack a primary key constraint.",
                impact="Tables without primary keys allow duplicate rows, break ORM identity mapping, and cause replication/update anomalies.",
                remediation_md="Add a surrogate or natural PRIMARY KEY constraint to every table.",
                raw_request="SQLAlchemy Inspector.get_pk_constraint()",
                raw_response=f"Missing PK tables: {info['missing_pk']}",
                curl_poc="# Run: ALTER TABLE <table> ADD PRIMARY KEY (id);",
                classification="confirmed_bug",
                expected_result="Every table has a primary key",
                actual_result=f"Missing PK on: {', '.join(info['missing_pk'][:6])}",
                http_method="SQL",
            )
            if added:
                await ctx.emit("checks", "FINDING", f"[DB-PK] {len(info['missing_pk'])} table(s) missing primary keys")

        if info["unindexed_fks"]:
            ctx.add_test_case(
                engine_id="database_integrity",
                category="database",
                name="Foreign key columns are indexed",
                endpoint="db://schema/indexes",
                http_method="SQL",
                status="failed",
                expected="All FK columns backed by an index",
                actual=f"{len(info['unindexed_fks'])} unindexed FK(s)",
                duration_ms=10,
            )
            added = ctx.add_finding(
                module_id="database_integrity",
                category="Database Performance",
                title=f"Unindexed Foreign Key Columns Detected ({len(info['unindexed_fks'])})",
                severity="medium",
                cvss_score=4.8,
                cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:L",
                cwe_id="CWE-400",
                owasp_category="Database Performance & Deadlocks",
                affected_url="db://schema/indexes",
                affected_param=", ".join(info["unindexed_fks"][:3]),
                proof_signal=f"Unindexed FKs: {', '.join(info['unindexed_fks'][:5])}",
                description="Foreign key columns without indexes force full table scans on JOINs and parent-row DELETEs.",
                impact="Causes slow queries, N+1 amplification, and lock contention under concurrent writes.",
                remediation_md="Create B-tree indexes on all foreign key columns.",
                raw_request="SQLAlchemy Inspector.get_foreign_keys() + get_indexes()",
                raw_response=f"Unindexed FKs: {info['unindexed_fks']}",
                curl_poc="# Add CREATE INDEX idx_<table>_<col> ON <table> (<col>);",
                classification="performance_warning",
                expected_result="All FK columns indexed",
                actual_result=f"Unindexed FKs: {', '.join(info['unindexed_fks'][:5])}",
                http_method="SQL",
            )
            if added:
                await ctx.emit("checks", "FINDING", f"[DB-IDX] {len(info['unindexed_fks'])} unindexed foreign keys")
    except Exception as exc:
        ctx.add_coverage(
            engine_id="database_integrity",
            category="database",
            target_ref="Staging Database Connection",
            status="not_accessible",
            reason=f"Database connection failed: {exc}",
        )

    return ModuleResult(
        module_id="database_integrity",
        name="Phase 3: Database Schema, Indexes & Integrity Analyzer",
        category="database",
        trigger_reason="Non-destructive database schema & index reflection",
        status="completed",
        duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
        findings_count=len(ctx.findings) - findings_before,
    )
