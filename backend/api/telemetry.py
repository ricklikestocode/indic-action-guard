from __future__ import annotations

import threading
import uuid
from collections import Counter, deque
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from typing import Any

import numpy as np


@dataclass
class TelemetryRecord:
    request_id: str
    timestamp: str
    customer_id: str
    intent: str
    verdict: str
    nlu_mode: str
    total_ms: float
    stage_breakdown: dict[str, float]
    hallucination_prevented: bool


class TelemetryStore:
    """Thread-safe in-memory ring buffer tracking the last 200 live dispute requests."""

    def __init__(self, maxlen: int = 200) -> None:
        self._lock = threading.Lock()
        self._records: deque[TelemetryRecord] = deque(maxlen=maxlen)

    @staticmethod
    def generate_request_id() -> str:
        return f"REQ-{uuid.uuid4().hex[:4].upper()}"

    def record(
        self,
        *,
        request_id: str,
        customer_id: str,
        intent: str,
        verdict: str,
        nlu_mode: str,
        total_ms: float,
        stage_breakdown: dict[str, float],
        hallucination_prevented: bool,
    ) -> TelemetryRecord:
        entry = TelemetryRecord(
            request_id=request_id,
            timestamp=datetime.now(timezone.utc).isoformat(),
            customer_id=customer_id,
            intent=intent,
            verdict=verdict,
            nlu_mode=nlu_mode,
            total_ms=round(float(total_ms), 2),
            stage_breakdown={k: round(float(v), 2) for k, v in stage_breakdown.items()},
            hallucination_prevented=bool(hallucination_prevented),
        )
        with self._lock:
            self._records.append(entry)
        return entry

    def summary(self) -> dict[str, Any]:
        with self._lock:
            items = list(self._records)

        if not items:
            return {
                "p50_ms": 0.0,
                "p95_ms": 0.0,
                "p99_ms": 0.0,
                "total_requests": 0,
                "blocked_hallucinations": 0,
                "verdict_breakdown": {
                    "APPROVED_REFUND": 0,
                    "REJECTED_POLICY": 0,
                    "ESCALATED_TO_HUMAN": 0,
                    "INSUFFICIENT_EVIDENCE": 0,
                },
                "recent_traces": [],
            }

        latencies = [item.total_ms for item in items]
        verdict_counts = Counter(item.verdict for item in items)
        for key in ("APPROVED_REFUND", "REJECTED_POLICY", "ESCALATED_TO_HUMAN", "INSUFFICIENT_EVIDENCE"):
            verdict_counts.setdefault(key, 0)

        recent = [asdict(item) for item in reversed(items[-20:])]
        return {
            "p50_ms": round(float(np.percentile(latencies, 50)), 2),
            "p95_ms": round(float(np.percentile(latencies, 95)), 2),
            "p99_ms": round(float(np.percentile(latencies, 99)), 2),
            "total_requests": len(items),
            "blocked_hallucinations": sum(1 for item in items if item.hallucination_prevented),
            "verdict_breakdown": dict(verdict_counts),
            "recent_traces": recent,
        }

    def clear(self) -> None:
        with self._lock:
            self._records.clear()
