from __future__ import annotations

from urllib.parse import urlparse

from app.models import FindingModel


SEVERITY_RANK = {"critical": 4, "high": 3, "medium": 2, "low": 1, "info": 0}


def _root_cause_bucket(finding: FindingModel) -> str:
    title_l = (finding.title or "").lower()
    cat_l = (finding.category or "").lower()
    if "http 500" in title_l or "http 502" in title_l or "http 503" in title_l or "5xx" in title_l:
        return "server_5xx_crash"
    if "stack trace" in title_l or "traceback" in title_l:
        return "debug_stack_trace"
    if "cors" in cat_l or "cors" in title_l:
        return "cors_policy"
    if "broken" in title_l and ("link" in title_l or "asset" in title_l):
        return "broken_resource"
    if "pagination" in cat_l or "limit" in title_l:
        return "pagination_behavior"
    return f"{finding.module_id}:{title_l[:60]}"


def _base_url(url: str) -> str:
    p = urlparse(url or "")
    return f"{p.scheme}://{p.netloc}{p.path}".rstrip("/") if p.scheme else (url or "")


def correlate_and_deduplicate_findings(
    findings: list[FindingModel],
) -> tuple[list[FindingModel], int]:
    """
    Groups related findings originating from the same root cause on the same base endpoint
    across different QA modules, keeping the highest-severity primary finding and recording
    all corroborating modules in evidence_json.
    """
    groups: dict[tuple[str, str], list[FindingModel]] = {}
    for f in findings:
        key = (_base_url(f.affected_url), _root_cause_bucket(f))
        groups.setdefault(key, []).append(f)

    deduped: list[FindingModel] = []
    merged_count = 0

    for _key, bucket in groups.items():
        if len(bucket) == 1:
            deduped.append(bucket[0])
            continue

        # Sort highest severity & highest CVSS first
        bucket.sort(
            key=lambda x: (SEVERITY_RANK.get(x.severity, 0), x.cvss_score),
            reverse=True,
        )
        primary = bucket[0]
        others = bucket[1:]
        merged_count += len(others)

        related_modules = sorted({f.module_id for f in bucket})
        extra_signals = [f.proof_signal for f in others if f.proof_signal and f.proof_signal != primary.proof_signal]

        ev = dict(primary.evidence_json or {})
        ev["relatedModules"] = related_modules
        ev["mergedSignalsCount"] = len(others)
        if extra_signals:
            ev["corroboratedSignals"] = extra_signals[:5]
        primary.evidence_json = ev
        deduped.append(primary)

    return deduped, merged_count
