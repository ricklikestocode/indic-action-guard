# IndicAction-Guard Project Rules

- **Stack**: Python 3.11+, FastAPI, Pydantic v2, SQLite (with PostgreSQL-compatible SQL syntax).
- **Strict JSON Output Contract**: Every dispute endpoint response must validate against `ActionResponse` (`status`, `txn_id`, `customer_id`, `matched_policy_id`, `evidence_summary`, `user_reply_tenglish`, `confidence_score`).
- **Zero Fabrication Rule**: Never invent, guess, or override database records, transaction statuses, amounts, KYC flags, or policy IDs. All state decisions must come strictly from parameterized SQL lookups and grounded RAG policy snippets.
- **Deterministic Guardrails**: Prompt-injected or hallucinated intents must never bypass SQL status checks, KYC requirements, 48-hour SLA windows, or the ₹10,000 auto-refund ceiling.
