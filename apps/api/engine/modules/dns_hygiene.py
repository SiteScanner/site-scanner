from __future__ import annotations

import asyncio
import ipaddress
import time
from . import ModuleResult, ScanContext


def _query_dns_hygiene_sync(domain: str) -> dict:
    import dns.resolver  # type: ignore

    apex = domain[4:] if domain.startswith("www.") else domain
    result = {"apex": apex, "spf": False, "dmarc": False, "caa": False, "error": None}

    def _get_txt(name: str) -> list[str]:
        try:
            answers = dns.resolver.resolve(name, "TXT", lifetime=3.5)
            out = []
            for rdata in answers:
                out.append(
                    "".join(
                        p.decode("utf-8", errors="ignore") if isinstance(p, bytes) else str(p)
                        for p in rdata.strings
                    )
                )
            return out
        except Exception:
            return []

    txt_records = _get_txt(apex)
    result["spf"] = any(t.lower().startswith("v=spf1") for t in txt_records)

    dmarc_records = _get_txt(f"_dmarc.{apex}")
    result["dmarc"] = any("v=dmarc1" in t.lower() for t in dmarc_records)

    try:
        caa_answers = dns.resolver.resolve(apex, "CAA", lifetime=3.5)
        result["caa"] = len(caa_answers) > 0
    except Exception:
        result["caa"] = False

    return result


async def run_dns_hygiene(ctx: ScanContext) -> ModuleResult:
    t0 = time.monotonic()
    findings_before = len(ctx.findings)

    # Skip DNS checks for raw IP targets or localhost
    try:
        ipaddress.ip_address(ctx.domain)
        is_ip = True
    except ValueError:
        is_ip = False

    if is_ip or ctx.domain == "localhost":
        return ModuleResult(
            module_id="dns_email_hygiene",
            name="DNS, SPF, DMARC & CAA Posture Audit",
            category="recon",
            trigger_reason="Skipped for IP/localhost target",
            status="completed",
            duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
            findings_count=0,
        )

    try:
        info = await asyncio.to_thread(_query_dns_hygiene_sync, ctx.domain)
        apex = info["apex"]
        missing_email: list[str] = []
        if not info["spf"]:
            missing_email.append("SPF (v=spf1)")
        if not info["dmarc"]:
            missing_email.append("DMARC (_dmarc TXT)")

        if missing_email:
            added = ctx.add_finding(
                module_id="dns_email_hygiene",
                category="DNS & Email Security",
                title="Missing Domain Email Authentication Records (SPF / DMARC)",
                severity="low",
                cvss_score=3.7,
                cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:L/A:N",
                cwe_id="CWE-290",
                owasp_category="A05:2021 Security Misconfiguration",
                affected_url=f"dns://{apex}",
                proof_signal=f"DNS TXT lookup on {apex} missing: {', '.join(missing_email)}",
                description="The domain lacks SPF and/or DMARC TXT records to prevent unauthorized email spoofing.",
                impact="Attackers can spoof emails appearing to come from your domain, increasing phishing risk for your users.",
                remediation_md=f"Publish a TXT record on {apex} with 'v=spf1 -all' (or your authorized mail senders) and a DMARC record on _dmarc.{apex} with 'v=DMARC1; p=quarantine; rua=mailto:security@{apex}'.",
                raw_request=f"DNS TXT {apex} & _dmarc.{apex}",
                raw_response=f"SPF present: {info['spf']}\nDMARC present: {info['dmarc']}\nCAA present: {info['caa']}",
                curl_poc=f"dig +short TXT {apex} && dig +short TXT _dmarc.{apex}",
            )
            if added:
                await ctx.emit("checks", "FINDING", f"[DNS] Missing {', '.join(missing_email)} on {apex}")
    except Exception:
        pass

    return ModuleResult(
        module_id="dns_email_hygiene",
        name="DNS, SPF, DMARC & CAA Posture Audit",
        category="recon",
        trigger_reason=f"DNS TXT/CAA posture lookup for {ctx.domain}",
        status="completed",
        duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
        findings_count=len(ctx.findings) - findings_before,
    )
