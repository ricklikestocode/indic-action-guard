from __future__ import annotations

import threading
import time
from collections import defaultdict, deque
from dataclasses import dataclass
from typing import Optional

from backend.verifier.guardrail import ActionResponse


@dataclass
class VelocityDecision:
    allowed: bool
    attempts_in_window: int
    max_attempts: int
    window_seconds: float
    retry_after_sec: float = 0.0


class VelocityGuard:
    """Sliding-window per-customer dispute rate limiter to prevent automated refund spam."""

    def __init__(self, max_attempts: int = 5, window_seconds: float = 30.0) -> None:
        self.max_attempts = max_attempts
        self.window_seconds = window_seconds
        self._lock = threading.Lock()
        self._windows: dict[str, deque[float]] = defaultdict(deque)

    def check_and_record(self, customer_id: str) -> VelocityDecision:
        key = customer_id.strip()
        now = time.monotonic()
        cutoff = now - self.window_seconds

        with self._lock:
            dq = self._windows[key]
            while dq and dq[0] <= cutoff:
                dq.popleft()

            if len(dq) >= self.max_attempts:
                retry_after = round(max(0.1, self.window_seconds - (now - dq[0])), 1)
                return VelocityDecision(
                    allowed=False,
                    attempts_in_window=len(dq),
                    max_attempts=self.max_attempts,
                    window_seconds=self.window_seconds,
                    retry_after_sec=retry_after,
                )

            dq.append(now)
            return VelocityDecision(
                allowed=True,
                attempts_in_window=len(dq),
                max_attempts=self.max_attempts,
                window_seconds=self.window_seconds,
                retry_after_sec=0.0,
            )

    def reset(self, customer_id: Optional[str] = None) -> None:
        with self._lock:
            if customer_id:
                self._windows.pop(customer_id.strip(), None)
            else:
                self._windows.clear()

    @staticmethod
    def build_blocked_response(
        customer_id: str,
        decision: VelocityDecision,
        txn_id: Optional[str] = None,
    ) -> ActionResponse:
        return ActionResponse(
            status="REJECTED_POLICY",
            txn_id=txn_id,
            customer_id=customer_id,
            matched_policy_id="NPCI-POL-04",
            evidence_summary=(
                f"VELOCITY_LIMIT_EXCEEDED: {decision.attempts_in_window} dispute requests in "
                f"{int(decision.window_seconds)}s window (max {decision.max_attempts}). "
                f"Blocked before NLU/LLM execution; retry after {decision.retry_after_sec}s."
            ),
            user_reply_tenglish=(
                f"VELOCITY_LIMIT_EXCEEDED: Meeru {int(decision.window_seconds)} seconds lo "
                f"{decision.max_attempts} kante ekkuva dispute requests pampinaru. "
                f"Dayachesi {decision.retry_after_sec}s tarvata malli try cheyandi."
            ),
            confidence_score=0.99,
        )
