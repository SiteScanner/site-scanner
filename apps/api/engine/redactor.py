import re


SENSITIVE_HEADER_RE = re.compile(
    r"(?im)^(Authorization|Cookie|Set-Cookie|X-Api-Key|X-Auth-Token|Proxy-Authorization):\s*(.+)$"
)
JWT_RE = re.compile(r"eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}")
SECRET_KEY_RE = re.compile(
    r"(sk_live_[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})"
)
EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")


def redact_http_text(text: str) -> tuple[str, list[str]]:
    """
    Deterministically scrubs cookies, Authorization headers, JWTs, API keys,
    and emails from stored HTTP evidence before persistence.
    """
    redacted_fields: set[str] = set()

    def _replace_header(match: re.Match[str]) -> str:
        name = match.group(1)
        redacted_fields.add(name)
        return f"{name}: [REDACTED]"

    out = SENSITIVE_HEADER_RE.sub(_replace_header, text)

    if JWT_RE.search(out):
        redacted_fields.add("JWT")
        out = JWT_RE.sub("[REDACTED_JWT]", out)

    if SECRET_KEY_RE.search(out):
        redacted_fields.add("API_KEY")
        out = SECRET_KEY_RE.sub("[REDACTED_SECRET]", out)

    if EMAIL_RE.search(out):
        redacted_fields.add("Email")
        out = EMAIL_RE.sub("[REDACTED_EMAIL]", out)

    return out, sorted(redacted_fields)
