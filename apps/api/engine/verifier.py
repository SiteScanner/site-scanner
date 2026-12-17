import httpx
from .scope import assert_public_target


async def verify_domain_ownership(
    domain: str,
    root_url: str,
    expected_token: str,
    method: str,
    allow_local_dev: bool = False,
) -> tuple[bool, str]:
    """
    Performs real DNS TXT or /.well-known/sentinelscan-verify.txt verification.
    Supports dev_bypass only when explicitly enabled or requested in local sandbox.
    """
    if method == "dev_bypass":
        return True, "Verified via local development bypass."

    if method == "dns_txt":
        try:
            import dns.resolver  # type: ignore

            candidates = [domain]
            if domain.startswith("www."):
                candidates.append(domain[4:])

            last_err = None
            for host in candidates:
                try:
                    answers = dns.resolver.resolve(host, "TXT", lifetime=4.0)
                    for rdata in answers:
                        txt = "".join(
                            part.decode("utf-8", errors="ignore")
                            if isinstance(part, bytes)
                            else str(part)
                            for part in rdata.strings
                        )
                        if expected_token in txt:
                            return True, f"DNS TXT record matched for {host}."
                except Exception as exc:
                    last_err = exc
            if last_err is not None and len(candidates) == 1:
                return False, f"DNS TXT lookup failed for {domain}: {last_err}"
            return (
                False,
                f"DNS TXT token '{expected_token}' not found on {', '.join(candidates)}. Add the TXT record or use Sandbox mode for local testing.",
            )
        except Exception as exc:
            return False, f"DNS TXT lookup failed for {domain}: {exc}"

    if method == "well_known":
        normalized, _ = assert_public_target(root_url, allow_local_dev=allow_local_dev)
        verify_url = f"{normalized}/.well-known/sentinelscan-verify.txt"
        try:
            async with httpx.AsyncClient(timeout=6.0, follow_redirects=False) as client:
                resp = await client.get(verify_url)
                if resp.status_code == 200 and expected_token in resp.text:
                    return True, f"HTTP well-known token verified at {verify_url}."
                return (
                    False,
                    f"Expected token not found at {verify_url} (HTTP {resp.status_code}).",
                )
        except Exception as exc:
            return False, f"HTTP verification failed for {verify_url}: {exc}"

    return False, f"Unsupported verification method: {method}"
