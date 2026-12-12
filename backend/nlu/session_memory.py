from __future__ import annotations

import re
import threading
from dataclasses import dataclass, replace
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from backend.db.database import get_connection
from backend.nlu.code_mixed_parser import IntentType, ParsedUtterance

EXPLICIT_MISSING_TXN_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\b(marchipoya|gurthu\s+ledu|bhool\s+gaya|yaad\s+nahi|forgot|don'?t\s+remember)\b", re.I),
    re.compile(r"\b(no\s+txn|no\s+transaction\s+id|missing\s+txn)\b", re.I),
)


@dataclass
class SessionContext:
    customer_id: str
    last_txn_id: Optional[str]
    last_intent: IntentType
    turn_count: int
    updated_at: str


class SessionMemoryStore:
    """Thread-safe multi-turn conversational context store keyed by customer_id."""

    def __init__(self, db_path: Optional[str | Path] = None) -> None:
        self._db_path = db_path
        self._lock = threading.RLock()
        self._cache: dict[str, SessionContext] = {}

    def _ensure_table(self) -> None:
        with get_connection(self._db_path) as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS session_context (
                    customer_id TEXT PRIMARY KEY,
                    last_txn_id TEXT,
                    last_intent TEXT NOT NULL,
                    turn_count INTEGER NOT NULL DEFAULT 1,
                    updated_at TEXT NOT NULL
                )
                """
            )
            conn.commit()

    def get(self, customer_id: str) -> Optional[SessionContext]:
        key = customer_id.strip()
        with self._lock:
            if key in self._cache:
                return self._cache[key]
            self._ensure_table()
            with get_connection(self._db_path) as conn:
                row = conn.execute(
                    """
                    SELECT customer_id, last_txn_id, last_intent, turn_count, updated_at
                    FROM session_context
                    WHERE customer_id = ?
                    """,
                    (key,),
                ).fetchone()
            if row is None:
                return None
            ctx = SessionContext(
                customer_id=row["customer_id"],
                last_txn_id=row["last_txn_id"],
                last_intent=row["last_intent"],
                turn_count=int(row["turn_count"]),
                updated_at=row["updated_at"],
            )
            self._cache[key] = ctx
            return ctx

    def resolve_context(self, customer_id: str, parsed: ParsedUtterance) -> ParsedUtterance:
        """Inherit last discussed txn_id (or intent if UNKNOWN) when omitted in a follow-up turn."""
        if parsed.txn_id is not None:
            return parsed

        if any(pat.search(parsed.raw_text) for pat in EXPLICIT_MISSING_TXN_PATTERNS):
            return parsed

        session = self.get(customer_id)
        if session is None or not session.last_txn_id:
            return parsed

        resolved_intent: IntentType = (
            session.last_intent if parsed.intent == "UNKNOWN" and session.last_intent != "UNKNOWN" else parsed.intent
        )
        return replace(
            parsed,
            txn_id=session.last_txn_id,
            intent=resolved_intent,
            resolved_from_memory=True,
            memory_txn_id=session.last_txn_id,
        )

    def record_turn(self, customer_id: str, txn_id: Optional[str], intent: IntentType) -> SessionContext:
        key = customer_id.strip()
        now = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
        with self._lock:
            existing = self.get(key)
            next_txn = txn_id if txn_id else (existing.last_txn_id if existing else None)
            next_intent: IntentType = intent if intent != "UNKNOWN" else (existing.last_intent if existing else "UNKNOWN")
            next_turns = (existing.turn_count + 1) if existing else 1

            ctx = SessionContext(
                customer_id=key,
                last_txn_id=next_txn,
                last_intent=next_intent,
                turn_count=next_turns,
                updated_at=now,
            )
            self._cache[key] = ctx
            self._ensure_table()
            with get_connection(self._db_path) as conn:
                conn.execute(
                    """
                    INSERT INTO session_context (customer_id, last_txn_id, last_intent, turn_count, updated_at)
                    VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT(customer_id) DO UPDATE SET
                        last_txn_id = excluded.last_txn_id,
                        last_intent = excluded.last_intent,
                        turn_count = excluded.turn_count,
                        updated_at = excluded.updated_at
                    """,
                    (ctx.customer_id, ctx.last_txn_id, ctx.last_intent, ctx.turn_count, ctx.updated_at),
                )
                conn.commit()
            return ctx

    def clear(self, customer_id: Optional[str] = None) -> None:
        with self._lock:
            self._ensure_table()
            with get_connection(self._db_path) as conn:
                if customer_id:
                    key = customer_id.strip()
                    self._cache.pop(key, None)
                    conn.execute("DELETE FROM session_context WHERE customer_id = ?", (key,))
                else:
                    self._cache.clear()
                    conn.execute("DELETE FROM session_context")
                conn.commit()
