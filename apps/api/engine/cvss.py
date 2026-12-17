def compute_risk_score(severity_counts: dict[str, int]) -> int:
    penalty = (
        severity_counts.get("critical", 0) * 24
        + severity_counts.get("high", 0) * 14
        + severity_counts.get("medium", 0) * 7
        + severity_counts.get("low", 0) * 3
        + severity_counts.get("info", 0) * 1
    )
    return max(12, min(100, 100 - penalty))


def compute_risk_grade(score: int) -> str:
    if score >= 90:
        return "A"
    if score >= 78:
        return "B"
    if score >= 62:
        return "C"
    if score >= 45:
        return "D"
    return "F"
