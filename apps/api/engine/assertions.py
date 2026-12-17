from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Literal

AssertionStatus = Literal["passed", "failed", "inconclusive"]


@dataclass
class AssertionOutcome:
    name: str
    status: AssertionStatus
    expected: str
    actual: str
    test_input: Any = None
    reason: str = ""
    evidence: dict[str, Any] = field(default_factory=dict)

    def to_summary(self) -> str:
        return f"[{self.status.upper()}] {self.name}: expected={self.expected} | actual={self.actual}"


class AssertionEngine:
    """
    Reusable deterministic QA assertion engine.
    Supports explicit `inconclusive` outcomes whenever expected behavior cannot
    be verified with certainty — preventing false-positive bug fabrication.
    """

    @staticmethod
    def assert_equals(
        name: str,
        expected: Any,
        actual: Any,
        *,
        test_input: Any = None,
    ) -> AssertionOutcome:
        if actual is None and expected is not None:
            return AssertionOutcome(
                name=name,
                status="failed",
                expected=repr(expected),
                actual="None",
                test_input=test_input,
                reason="Actual value was missing/None.",
            )
        ok = actual == expected
        return AssertionOutcome(
            name=name,
            status="passed" if ok else "failed",
            expected=repr(expected),
            actual=repr(actual),
            test_input=test_input,
        )

    @staticmethod
    def assert_numeric_invariant(
        name: str,
        expected: float,
        actual: float,
        *,
        tolerance: float = 0.02,
        test_input: Any = None,
    ) -> AssertionOutcome:
        diff = abs(float(expected) - float(actual))
        ok = diff <= tolerance
        return AssertionOutcome(
            name=name,
            status="passed" if ok else "failed",
            expected=f"{expected:.2f} (±{tolerance})",
            actual=f"{actual:.2f} (diff={diff:.2f})",
            test_input=test_input,
        )

    @staticmethod
    def assert_status_in(
        name: str,
        actual_status: int,
        allowed: tuple[int, ...],
        *,
        test_input: Any = None,
    ) -> AssertionOutcome:
        ok = actual_status in allowed
        return AssertionOutcome(
            name=name,
            status="passed" if ok else "failed",
            expected=f"HTTP status in {list(allowed)}",
            actual=f"HTTP {actual_status}",
            test_input=test_input,
        )

    @staticmethod
    def inconclusive(
        name: str,
        reason: str,
        *,
        test_input: Any = None,
    ) -> AssertionOutcome:
        return AssertionOutcome(
            name=name,
            status="inconclusive",
            expected="Verifiable application oracle",
            actual="Inconclusive",
            test_input=test_input,
            reason=reason,
        )
