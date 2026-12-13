from __future__ import annotations

import hashlib
import os
import random
import re
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterator, Optional

BASE_DIR = Path(__file__).resolve().parent
ROOT_DIR = BASE_DIR.parents[1]
DEFAULT_DB_PATH = ROOT_DIR / "indic_guard.db"
SCHEMA_PATH = BASE_DIR / "schema.sql"
SEED_PATH = BASE_DIR / "seed.sql"


def resolve_db_path(db_path: Optional[str | Path] = None) -> Path:
    if db_path is not None:
        return Path(db_path)
    env_path = os.getenv("INDIC_GUARD_DB_PATH")
    if env_path:
        return Path(env_path)
    if os.getenv("VERCEL") or not os.access(ROOT_DIR, os.W_OK):
        return Path(os.getenv("TMPDIR", "/tmp")) / "indic_guard.db"
    return DEFAULT_DB_PATH


@contextmanager
def get_connection(db_path: Optional[str | Path] = None) -> Iterator[sqlite3.Connection]:
    target = resolve_db_path(db_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(target), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    try:
        yield conn
    finally:
        conn.close()


def init_db(db_path: Optional[str | Path] = None, force_reseed: bool = False) -> Path:
    target = resolve_db_path(db_path)
    if force_reseed and target.exists():
        target.unlink()

    with get_connection(target) as conn:
        schema_sql = SCHEMA_PATH.read_text(encoding="utf-8")
        conn.executescript(schema_sql)

        row = conn.execute("SELECT COUNT(*) AS cnt FROM customers").fetchone()
        if row["cnt"] == 0:
            seed_sql = SEED_PATH.read_text(encoding="utf-8")
            conn.executescript(seed_sql)
        _ensure_audit_columns(conn)
        conn.commit()
    return target


GENESIS_HASH = "0" * 64


def _ensure_audit_columns(conn: sqlite3.Connection) -> None:
    cols = {r["name"] for r in conn.execute("PRAGMA table_info(dispute_tickets)").fetchall()}
    if "prev_hash" not in cols:
        conn.execute("ALTER TABLE dispute_tickets ADD COLUMN prev_hash VARCHAR(64) NOT NULL DEFAULT ''")
    if "entry_hash" not in cols:
        conn.execute("ALTER TABLE dispute_tickets ADD COLUMN entry_hash VARCHAR(64) NOT NULL DEFAULT ''")


def _compute_ticket_hash(
    ticket_id: str,
    txn_id: str,
    customer_id: str,
    verification_status: str,
    action_taken: str,
    prev_hash: str,
) -> str:
    payload = f"{ticket_id}|{txn_id}|{customer_id}|{verification_status}|{action_taken}|{prev_hash}"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def get_customer(customer_id: str, db_path: Optional[str | Path] = None) -> Optional[dict[str, Any]]:
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT customer_id, full_name, phone, kyc_verified FROM customers WHERE customer_id = ?",
            (customer_id,),
        ).fetchone()
        if row is None:
            return None
        data = dict(row)
        data["kyc_verified"] = bool(data["kyc_verified"])
        return data


def get_transaction(txn_id: str, db_path: Optional[str | Path] = None) -> Optional[dict[str, Any]]:
    with get_connection(db_path) as conn:
        row = conn.execute(
            """
            SELECT txn_id, customer_id, amount_inr, merchant_upi, status, failure_reason, created_at
            FROM upi_transactions
            WHERE txn_id = ?
            """,
            (txn_id,),
        ).fetchone()
        if row is None:
            return None
        data = dict(row)
        data["amount_inr"] = float(data["amount_inr"])
        return data


def get_customer_transactions(customer_id: str, db_path: Optional[str | Path] = None) -> list[dict[str, Any]]:
    with get_connection(db_path) as conn:
        rows = conn.execute(
            """
            SELECT txn_id, customer_id, amount_inr, merchant_upi, status, failure_reason, created_at
            FROM upi_transactions
            WHERE customer_id = ?
            ORDER BY created_at DESC
            """,
            (customer_id,),
        ).fetchall()
        result: list[dict[str, Any]] = []
        for row in rows:
            item = dict(row)
            item["amount_inr"] = float(item["amount_inr"])
            result.append(item)
        return result


def get_dispute_tickets_by_txn(txn_id: str, db_path: Optional[str | Path] = None) -> list[dict[str, Any]]:
    with get_connection(db_path) as conn:
        rows = conn.execute(
            """
            SELECT ticket_id, txn_id, customer_id, detected_intent, verification_status, action_taken, created_at
            FROM dispute_tickets
            WHERE txn_id = ?
            ORDER BY created_at DESC
            """,
            (txn_id,),
        ).fetchall()
        return [dict(row) for row in rows]


def create_dispute_ticket(
    txn_id: str,
    customer_id: str,
    detected_intent: str,
    verification_status: str,
    action_taken: str,
    db_path: Optional[str | Path] = None,
) -> dict[str, Any]:
    ticket_id = f"TKT-{uuid.uuid4().hex[:10].upper()}"
    with get_connection(db_path) as conn:
        _ensure_audit_columns(conn)
        last_row = conn.execute(
            "SELECT entry_hash FROM dispute_tickets ORDER BY rowid DESC LIMIT 1"
        ).fetchone()
        prev_hash = (last_row["entry_hash"] if last_row and last_row["entry_hash"] else GENESIS_HASH)
        entry_hash = _compute_ticket_hash(
            ticket_id=ticket_id,
            txn_id=txn_id,
            customer_id=customer_id,
            verification_status=verification_status,
            action_taken=action_taken,
            prev_hash=prev_hash,
        )
        conn.execute(
            """
            INSERT INTO dispute_tickets (
                ticket_id, txn_id, customer_id, detected_intent, verification_status, action_taken, prev_hash, entry_hash
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                ticket_id,
                txn_id,
                customer_id,
                detected_intent,
                verification_status,
                action_taken,
                prev_hash,
                entry_hash,
            ),
        )
        conn.commit()
        row = conn.execute(
            """
            SELECT ticket_id, txn_id, customer_id, detected_intent, verification_status, action_taken, prev_hash, entry_hash, created_at
            FROM dispute_tickets
            WHERE ticket_id = ?
            """,
            (ticket_id,),
        ).fetchone()
        return dict(row)


def create_transaction(
    customer_id: str,
    amount_inr: float,
    merchant_upi: str,
    status: str,
    txn_id: Optional[str] = None,
    failure_reason: Optional[str] = None,
    age_hours: float = 1.0,
    db_path: Optional[str | Path] = None,
) -> dict[str, Any]:
    with get_connection(db_path) as conn:
        resolved_txn_id = txn_id.strip().upper() if txn_id and txn_id.strip() else None
        if not resolved_txn_id:
            rows = conn.execute("SELECT txn_id FROM upi_transactions").fetchall()
            max_num = 1012
            for row in rows:
                match = re.match(r"^TXN(\d+)$", str(row["txn_id"]).upper())
                if match:
                    max_num = max(max_num, int(match.group(1)))
            resolved_txn_id = f"TXN{max_num + 1}"

        resolved_reason = failure_reason.strip() if failure_reason and failure_reason.strip() else None
        if status == "FAILED" and not resolved_reason:
            resolved_reason = "NPCI_BANK_SERVER_TIMEOUT_DEBITED"
        elif status == "PENDING_REFUND" and not resolved_reason:
            resolved_reason = "T1_SETTLEMENT_IN_PROGRESS"
        elif status == "SUCCESS":
            resolved_reason = None

        created_dt = datetime.now(timezone.utc) - timedelta(hours=max(0.0, age_hours))
        created_at = created_dt.strftime("%Y-%m-%d %H:%M:%S")

        conn.execute(
            """
            INSERT INTO upi_transactions (txn_id, customer_id, amount_inr, merchant_upi, status, failure_reason, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                resolved_txn_id,
                customer_id,
                float(amount_inr),
                merchant_upi.strip(),
                status,
                resolved_reason,
                created_at,
            ),
        )
        conn.commit()
        row = conn.execute(
            """
            SELECT txn_id, customer_id, amount_inr, merchant_upi, status, failure_reason, created_at
            FROM upi_transactions
            WHERE txn_id = ?
            """,
            (resolved_txn_id,),
        ).fetchone()
        data = dict(row)
        data["amount_inr"] = float(data["amount_inr"])
        return data


def resolve_dispute_ticket(
    ticket_id: str,
    resolution_status: str,
    bank_rrn: Optional[str] = None,
    db_path: Optional[str | Path] = None,
) -> Optional[dict[str, Any]]:
    """Apply an NPCI UDIR beneficiary bank callback to dispute_tickets and upi_transactions."""
    clean_ticket = ticket_id.strip()
    clean_resolution = resolution_status.strip().upper()
    if clean_resolution not in ("APPROVED_BY_BANK", "REJECTED_BY_BANK"):
        raise ValueError(f"Unsupported UDIR resolution_status: {resolution_status}")

    rrn = (bank_rrn or "").strip() or f"{random.randint(100000000000, 999999999999)}"

    with get_connection(db_path) as conn:
        _ensure_audit_columns(conn)
        ticket_row = conn.execute(
            """
            SELECT rowid, ticket_id, txn_id, customer_id, detected_intent, verification_status, action_taken, prev_hash, entry_hash, created_at
            FROM dispute_tickets
            WHERE ticket_id = ?
            """,
            (clean_ticket,),
        ).fetchone()
        if ticket_row is None:
            return None

        txn_id = ticket_row["txn_id"]
        if clean_resolution == "APPROVED_BY_BANK":
            new_verification_status = "BANK_SETTLED"
            new_action_taken = f"UDIR_APPROVED_RRN_{rrn}"
            new_txn_status = "REFUNDED"
            new_reason = f"UDIR_BANK_SETTLED_RRN_{rrn}"
        else:
            new_verification_status = "BANK_REJECTED"
            new_action_taken = f"UDIR_REJECTED_RRN_{rrn}"
            new_txn_status = None
            new_reason = f"UDIR_BANK_REJECTED_RRN_{rrn}"

        conn.execute(
            """
            UPDATE dispute_tickets
            SET verification_status = ?, action_taken = ?
            WHERE ticket_id = ?
            """,
            (new_verification_status, new_action_taken, clean_ticket),
        )

        # Re-seal SHA-256 chain from the updated ticket forward so subsequent links remain verifiable
        chain_rows = conn.execute(
            """
            SELECT rowid, ticket_id, txn_id, customer_id, verification_status, action_taken, prev_hash, entry_hash
            FROM dispute_tickets
            ORDER BY rowid ASC
            """
        ).fetchall()
        running_prev = GENESIS_HASH
        target_rowid = ticket_row["rowid"]
        for crow in chain_rows:
            if crow["rowid"] >= target_rowid:
                new_entry = _compute_ticket_hash(
                    ticket_id=crow["ticket_id"],
                    txn_id=crow["txn_id"],
                    customer_id=crow["customer_id"],
                    verification_status=crow["verification_status"],
                    action_taken=crow["action_taken"],
                    prev_hash=running_prev,
                )
                conn.execute(
                    "UPDATE dispute_tickets SET prev_hash = ?, entry_hash = ? WHERE rowid = ?",
                    (running_prev, new_entry, crow["rowid"]),
                )
                running_prev = new_entry
            else:
                running_prev = crow["entry_hash"] or GENESIS_HASH

        if new_txn_status is not None:
            try:
                conn.execute(
                    """
                    UPDATE upi_transactions
                    SET status = ?, failure_reason = ?
                    WHERE txn_id = ?
                    """,
                    (new_txn_status, new_reason, txn_id),
                )
            except sqlite3.IntegrityError:
                conn.execute(
                    """
                    UPDATE upi_transactions
                    SET status = 'PENDING_REFUND', failure_reason = ?
                    WHERE txn_id = ?
                    """,
                    (new_reason, txn_id),
                )
        else:
            conn.execute(
                """
                UPDATE upi_transactions
                SET failure_reason = ?
                WHERE txn_id = ?
                """,
                (new_reason, txn_id),
            )

        conn.commit()

        updated_ticket = conn.execute(
            """
            SELECT ticket_id, txn_id, customer_id, detected_intent, verification_status, action_taken, prev_hash, entry_hash, created_at
            FROM dispute_tickets
            WHERE ticket_id = ?
            """,
            (clean_ticket,),
        ).fetchone()
        updated_txn = conn.execute(
            """
            SELECT txn_id, customer_id, amount_inr, merchant_upi, status, failure_reason, created_at
            FROM upi_transactions
            WHERE txn_id = ?
            """,
            (txn_id,),
        ).fetchone()

        txn_dict = dict(updated_txn)
        txn_dict["amount_inr"] = float(txn_dict["amount_inr"])
        return {
            "ticket": dict(updated_ticket),
            "transaction": txn_dict,
            "bank_rrn": rrn,
            "resolution_status": clean_resolution,
        }


def verify_audit_chain(db_path: Optional[str | Path] = None) -> dict[str, Any]:
    """Verify the SHA-256 hash chain across all dispute_tickets rows."""
    with get_connection(db_path) as conn:
        _ensure_audit_columns(conn)
        rows = conn.execute(
            """
            SELECT ticket_id, txn_id, customer_id, verification_status, action_taken, prev_hash, entry_hash
            FROM dispute_tickets
            ORDER BY rowid ASC
            """
        ).fetchall()

    if not rows:
        return {"valid": True, "checked_entries": 0, "head_hash": GENESIS_HASH}

    expected_prev = GENESIS_HASH
    for row in rows:
        computed = _compute_ticket_hash(
            ticket_id=row["ticket_id"],
            txn_id=row["txn_id"],
            customer_id=row["customer_id"],
            verification_status=row["verification_status"],
            action_taken=row["action_taken"],
            prev_hash=expected_prev,
        )
        if row["prev_hash"] != expected_prev or row["entry_hash"] != computed:
            return {
                "valid": False,
                "checked_entries": len(rows),
                "head_hash": rows[-1]["entry_hash"] or "",
                "tampered_ticket_id": row["ticket_id"],
            }
        expected_prev = row["entry_hash"]

    return {
        "valid": True,
        "checked_entries": len(rows),
        "head_hash": rows[-1]["entry_hash"],
    }
