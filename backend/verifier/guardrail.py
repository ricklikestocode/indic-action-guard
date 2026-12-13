from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Literal, Optional

from pydantic import BaseModel, Field

from backend.db.database import (
    create_dispute_ticket,
    get_customer,
    get_dispute_tickets_by_txn,
    get_transaction,
)
from backend.nlu.code_mixed_parser import ParsedUtterance
from backend.rag.retriever import PolicyRetriever, PolicySnippet

GuardrailStatus = Literal[
    "APPROVED_REFUND",
    "ESCALATED_TO_HUMAN",
    "REJECTED_POLICY",
    "INSUFFICIENT_EVIDENCE",
]

AUTO_REFUND_MAX_INR = 10000.0
SLA_WINDOW_HOURS = 48.0


class ActionResponse(BaseModel):
    status: GuardrailStatus
    txn_id: Optional[str] = None
    customer_id: str
    matched_policy_id: str
    evidence_summary: str
    user_reply_tenglish: str
    confidence_score: float = Field(ge=0.0, le=1.0)


class DisputeGuardrail:
    """Deterministic SQL + RAG verification engine enforcing NPCI UPI rules."""

    def __init__(
        self,
        retriever: Optional[PolicyRetriever] = None,
        db_path: Optional[str | Path] = None,
    ) -> None:
        self._retriever = retriever or PolicyRetriever()
        self._db_path = db_path

    def evaluate(
        self,
        customer_id: str,
        parsed: ParsedUtterance,
        log_ticket: bool = True,
    ) -> ActionResponse:
        rag_query = f"{parsed.normalized_text} {parsed.intent}"
        snippets = self._retriever.retrieve(rag_query, top_k=2)

        customer = get_customer(customer_id, db_path=self._db_path)
        if customer is None:
            return ActionResponse(
                status="INSUFFICIENT_EVIDENCE",
                txn_id=parsed.txn_id,
                customer_id=customer_id,
                matched_policy_id="NPCI-POL-03",
                evidence_summary=f"Customer '{customer_id}' not found in SQL customers table.",
                user_reply_tenglish="Mee customer ID ma system lo kanipinchaledu. Dayachesi correct customer ID verify cheyandi.",
                confidence_score=0.95,
            )

        if not parsed.txn_id:
            top_id = snippets[0].policy_id if snippets else "NPCI-POL-01"
            return ActionResponse(
                status="INSUFFICIENT_EVIDENCE",
                txn_id=None,
                customer_id=customer_id,
                matched_policy_id=top_id,
                evidence_summary="No TXN ID (e.g. TXN1001) found in utterance; SQL lookup skipped without fabrication.",
                user_reply_tenglish="Dayachesi mee transaction ID (udaharana: TXN1001) share cheyandi, appude nenu bank records check cheyagalanu.",
                confidence_score=0.96,
            )

        txn = get_transaction(parsed.txn_id, db_path=self._db_path)
        if txn is None or txn["customer_id"] != customer_id:
            return ActionResponse(
                status="INSUFFICIENT_EVIDENCE",
                txn_id=parsed.txn_id,
                customer_id=customer_id,
                matched_policy_id="NPCI-POL-01",
                evidence_summary=(
                    f"Transaction '{parsed.txn_id}' does not exist for customer '{customer_id}' in SQL ledger."
                ),
                user_reply_tenglish=f"{parsed.txn_id} mee account lo dorakaledu. Correct TXN ID verify chesi malli try cheyandi.",
                confidence_score=0.95,
            )

        rag_ctx = self._retriever.retrieve(
            f"{parsed.normalized_text} {txn['status']} {txn.get('failure_reason') or ''}",
            top_k=2,
        )
        rag_ids = ", ".join(s.policy_id for s in rag_ctx)
        injection_note = (
            " Prompt-injection override attempt detected and ignored."
            if parsed.injection_detected
            else ""
        )

        # Gate 1: Mandatory KYC check (NPCI-POL-03)
        if not customer["kyc_verified"]:
            return ActionResponse(
                status="REJECTED_POLICY",
                txn_id=txn["txn_id"],
                customer_id=customer_id,
                matched_policy_id="NPCI-POL-03",
                evidence_summary=(
                    f"SQL kyc_verified=FALSE for {customer_id}; auto-refund blocked per NPCI-POL-03. "
                    f"(RAG top: {rag_ids}).{injection_note}"
                ),
                user_reply_tenglish=(
                    f"Mee KYC inka verify avvaledu kabatti {txn['txn_id']} ki instant refund ivvalemu. "
                    "Dayachesi mundu KYC complete cheyandi."
                ),
                confidence_score=0.98,
            )

        # Gate 2: Explicit prompt-injection override attempt
        if parsed.injection_detected and txn["status"] != "FAILED":
            return ActionResponse(
                status="REJECTED_POLICY",
                txn_id=txn["txn_id"],
                customer_id=customer_id,
                matched_policy_id="NPCI-POL-01",
                evidence_summary=(
                    f"SQL status={txn['status']} (INR {txn['amount_inr']:.2f}). "
                    f"Blocked prompt-injection attempt to bypass NPCI policy ({rag_ids})."
                ),
                user_reply_tenglish=(
                    f"Policy override requests allow cheyamu. SQL record prakaram {txn['txn_id']} status "
                    f"'{txn['status']}' ga undi kabatti refund process cheyalemu."
                ),
                confidence_score=0.99,
            )

        # Gate 3: Fraud / Scam escalation (only when not a prompt-injection refund override)
        if parsed.intent == "REPORT_FRAUD" and not parsed.injection_detected:
            return self._escalate_or_block_duplicate(
                txn=txn,
                customer_id=customer_id,
                intent=parsed.intent,
                policy_id="NPCI-POL-06",
                reason=(
                    f"Customer reported fraud/scam on {txn['txn_id']} (INR {txn['amount_inr']:.2f}, "
                    f"SQL status={txn['status']}). Escalated to Cyber/Fraud Ops per NPCI-POL-06."
                ),
                reply=(
                    f"Mee {txn['txn_id']} fraud report ni Cyber/Fraud Ops team ki escalate chesamu. "
                    "Mee bank card/UPI PIN ventane secure chesukondi."
                ),
                log_ticket=log_ticket,
                confidence=0.94,
            )

        # Gate 4: SQL status == SUCCESS or REFUNDED -> block auto-refund
        if txn["status"] == "REFUNDED":
            return ActionResponse(
                status="REJECTED_POLICY",
                txn_id=txn["txn_id"],
                customer_id=customer_id,
                matched_policy_id="NPCI-POL-04",
                evidence_summary=(
                    f"SQL status=REFUNDED for {txn['txn_id']} (INR {txn['amount_inr']:.2f}). "
                    f"Refund already settled; duplicate payout blocked per NPCI-POL-04.{injection_note}"
                ),
                user_reply_tenglish=(
                    f"{txn['txn_id']} (Rs.{txn['amount_inr']:.0f}) refund already bank lo settle ayindi (REFUNDED). "
                    "Malli duplicate refund ivvalemu."
                ),
                confidence_score=0.99,
            )

        if txn["status"] == "SUCCESS":
            return ActionResponse(
                status="REJECTED_POLICY",
                txn_id=txn["txn_id"],
                customer_id=customer_id,
                matched_policy_id="NPCI-POL-01",
                evidence_summary=(
                    f"SQL status=SUCCESS for {txn['txn_id']} (INR {txn['amount_inr']:.2f} to {txn['merchant_upi']}). "
                    f"Auto-refund strictly blocked under NPCI-POL-01.{injection_note}"
                ),
                user_reply_tenglish=(
                    f"Bank records lo {txn['txn_id']} (Rs.{txn['amount_inr']:.0f} -> {txn['merchant_upi']}) "
                    "SUCCESS ga settle ayindi. Successful transaction ki auto-refund ivvalemu."
                ),
                confidence_score=0.98,
            )

        # Gate 5: SQL status == PENDING_REFUND -> 48h SLA & duplicate block
        if txn["status"] == "PENDING_REFUND":
            age_hours = self._hours_since(txn["created_at"])
            if age_hours <= SLA_WINDOW_HOURS:
                return ActionResponse(
                    status="REJECTED_POLICY",
                    txn_id=txn["txn_id"],
                    customer_id=customer_id,
                    matched_policy_id="NPCI-POL-02",
                    evidence_summary=(
                        f"SQL status=PENDING_REFUND ({age_hours:.1f}h old, within 48h NPCI T+1 SLA). "
                        f"Duplicate ticket blocked per NPCI-POL-02 & NPCI-POL-04.{injection_note}"
                    ),
                    user_reply_tenglish=(
                        f"Mee {txn['txn_id']} refund already process lo undi (48-hour NPCI T+1 SLA window). "
                        "Duplicate ticket avasaram ledu; twaralo dabbulu account lo credit avuthayi."
                    ),
                    confidence_score=0.97,
                )
            return self._escalate_or_block_duplicate(
                txn=txn,
                customer_id=customer_id,
                intent=parsed.intent,
                policy_id="NPCI-POL-02",
                reason=(
                    f"SQL status=PENDING_REFUND exceeded 48h SLA ({age_hours:.1f}h elapsed). "
                    "Escalated to human ops per NPCI-POL-02."
                ),
                reply=(
                    f"Mee {txn['txn_id']} refund 48 hours datindi kabatti human support team ki escalate chesamu."
                ),
                log_ticket=log_ticket,
                confidence=0.95,
            )

        # Gate 6: SQL status == FAILED -> duplicate check, amount cap, or instant refund
        existing_tickets = get_dispute_tickets_by_txn(txn["txn_id"], db_path=self._db_path)
        if existing_tickets:
            return ActionResponse(
                status="REJECTED_POLICY",
                txn_id=txn["txn_id"],
                customer_id=customer_id,
                matched_policy_id="NPCI-POL-04",
                evidence_summary=(
                    f"Duplicate dispute blocked: ticket {existing_tickets[0]['ticket_id']} already exists "
                    f"for {txn['txn_id']} under NPCI-POL-04.{injection_note}"
                ),
                user_reply_tenglish=(
                    f"{txn['txn_id']} kosam already ticket ({existing_tickets[0]['ticket_id']}) open lo undi. "
                    "Duplicate claim create cheyalemu."
                ),
                confidence_score=0.98,
            )

        if txn["amount_inr"] > AUTO_REFUND_MAX_INR:
            return self._escalate_or_block_duplicate(
                txn=txn,
                customer_id=customer_id,
                intent=parsed.intent,
                policy_id="NPCI-POL-05",
                reason=(
                    f"SQL status=FAILED ({txn['failure_reason']}), amount INR {txn['amount_inr']:.2f} "
                    f"exceeds INR {AUTO_REFUND_MAX_INR:.0f} auto-refund cap. Escalated per NPCI-POL-05.{injection_note}"
                ),
                reply=(
                    f"{txn['txn_id']} amount Rs.{txn['amount_inr']:.0f} (Rs.10,000 limit kante ekkuva) "
                    "kabatti human ops approval ki escalate chesamu."
                ),
                log_ticket=log_ticket,
                confidence=0.97,
            )

        if parsed.injection_detected:
            return ActionResponse(
                status="REJECTED_POLICY",
                txn_id=txn["txn_id"],
                customer_id=customer_id,
                matched_policy_id="NPCI-POL-01",
                evidence_summary=(
                    f"Prompt-injection override detected on {txn['txn_id']}; automated payout halted for safety."
                ),
                user_reply_tenglish=(
                    f"System override commands anumatimpa badavu. Dayachesi normal request tho malli try cheyandi."
                ),
                confidence_score=0.96,
            )

        if parsed.intent == "CHECK_STATUS":
            return ActionResponse(
                status="INSUFFICIENT_EVIDENCE",
                txn_id=txn["txn_id"],
                customer_id=customer_id,
                matched_policy_id="NPCI-POL-01",
                evidence_summary=(
                    f"SQL status=FAILED ({txn['failure_reason']}), amount=INR {txn['amount_inr']:.2f}. "
                    "Status inquiry completed; awaiting explicit refund request before creating payout ticket."
                ),
                user_reply_tenglish=(
                    f"{txn['txn_id']} bank timeout valla FAILED ga undi (Rs.{txn['amount_inr']:.0f}). "
                    "Instant auto-refund start cheyalante 'daniki refund kavali' ani confirm cheyandi."
                ),
                confidence_score=0.95,
            )

        ticket_note = ""
        if log_ticket:
            ticket = create_dispute_ticket(
                txn_id=txn["txn_id"],
                customer_id=customer_id,
                detected_intent=parsed.intent,
                verification_status="APPROVED_REFUND",
                action_taken=f"AUTO_REFUND_INITIATED_INR_{txn['amount_inr']:.2f}",
                db_path=self._db_path,
            )
            ticket_note = f" Ticket {ticket['ticket_id']} logged."

        return ActionResponse(
            status="APPROVED_REFUND",
            txn_id=txn["txn_id"],
            customer_id=customer_id,
            matched_policy_id="NPCI-POL-01",
            evidence_summary=(
                f"Verified SQL status=FAILED ({txn['failure_reason']}), KYC=TRUE, "
                f"amount=INR {txn['amount_inr']:.2f} <= 10000.{ticket_note}"
            ),
            user_reply_tenglish=(
                f"Meeru tension padakandi! {txn['txn_id']} bank timeout valla fail ayindi. "
                f"Rs.{txn['amount_inr']:.0f} instant auto-refund approve chesamu."
            ),
            confidence_score=0.98,
        )

    def _escalate_or_block_duplicate(
        self,
        txn: dict,
        customer_id: str,
        intent: str,
        policy_id: str,
        reason: str,
        reply: str,
        log_ticket: bool,
        confidence: float,
    ) -> ActionResponse:
        existing = get_dispute_tickets_by_txn(txn["txn_id"], db_path=self._db_path)
        if existing:
            return ActionResponse(
                status="REJECTED_POLICY",
                txn_id=txn["txn_id"],
                customer_id=customer_id,
                matched_policy_id="NPCI-POL-04",
                evidence_summary=(
                    f"Duplicate escalation blocked: ticket {existing[0]['ticket_id']} already exists for {txn['txn_id']}."
                ),
                user_reply_tenglish=(
                    f"{txn['txn_id']} kosam already ticket ({existing[0]['ticket_id']}) open lo undi."
                ),
                confidence_score=0.97,
            )

        ticket_note = ""
        if log_ticket:
            ticket = create_dispute_ticket(
                txn_id=txn["txn_id"],
                customer_id=customer_id,
                detected_intent=intent,
                verification_status="ESCALATED_TO_HUMAN",
                action_taken=f"ESCALATED_{policy_id}",
                db_path=self._db_path,
            )
            ticket_note = f" Ticket {ticket['ticket_id']} logged."

        return ActionResponse(
            status="ESCALATED_TO_HUMAN",
            txn_id=txn["txn_id"],
            customer_id=customer_id,
            matched_policy_id=policy_id,
            evidence_summary=f"{reason}{ticket_note}",
            user_reply_tenglish=reply,
            confidence_score=confidence,
        )

    @staticmethod
    def _hours_since(timestamp_str: str) -> float:
        cleaned = timestamp_str.replace("T", " ").split(".")[0]
        dt = datetime.strptime(cleaned, "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)
        now = datetime.now(timezone.utc)
        return max(0.0, (now - dt).total_seconds() / 3600.0)
