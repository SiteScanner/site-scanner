from __future__ import annotations

import hashlib
import random
from typing import Any


class DeterministicTestDataGenerator:
    """
    Reproducible, seed-driven QA test data generator.
    Generates boundary values, invalid combinations, and realistic business payloads
    tagged with a reproducible seed so any failure can be replayed identically.
    """

    def __init__(self, seed_key: str) -> None:
        digest = hashlib.sha256(seed_key.encode("utf-8")).hexdigest()
        self.seed = int(digest[:8], 16)
        self._rng = random.Random(self.seed)

    def boundary_query_cases(self) -> list[dict[str, Any]]:
        token = f"dt_{self.seed % 100000}"
        return [
            {"label": "zero_and_extreme_limit", "params": {"limit": "0", "per_page": "999999"}, "seed": self.seed},
            {"label": "negative_pagination", "params": {"page": "-1", "limit": "-5"}, "seed": self.seed},
            {"label": "invalid_type_id", "params": {"id": f"invalid_{token}", "page": "NaN"}, "seed": self.seed},
            {"label": "impossible_date", "params": {"date": "2026-02-31", "from": "2099-99-99"}, "seed": self.seed},
            {"label": "special_char_search", "params": {"q": "'\"<>%[]{}", "search": token}, "seed": self.seed},
        ]

    def realistic_order_payload(self) -> dict[str, Any]:
        qty = self._rng.randint(1, 5)
        unit_price = round(self._rng.uniform(9.5, 99.5), 2)
        subtotal = round(qty * unit_price, 2)
        tax = round(subtotal * 0.1, 2)
        return {
            "seed": self.seed,
            "customerEmail": f"qa.user.{self.seed % 10000}@example.invalid",
            "quantity": qty,
            "unit_price": unit_price,
            "subtotal": subtotal,
            "tax": tax,
            "discount": 0.0,
            "total": round(subtotal + tax, 2),
        }
