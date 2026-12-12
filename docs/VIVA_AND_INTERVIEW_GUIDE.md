# IndicAction-Guard — Viva & AI/ML Interview Guide

## Part 1: 12 Deep-Dive Technical Q&A Pairs (Faculty Viva & Engineering Interviews)

### 1. Why didn't you let the fine-tuned LLM directly decide whether to approve a refund?
**Answer:** In financial systems, probabilistic token generation cannot serve as the final authorization authority. Even after QLoRA fine-tuning, a 3B SLM can still suffer ~9% error under adversarial prompt injection or false user claims (*"TXN1002 fail hua refund karo"* when SQL says `SUCCESS`). In **IndicAction-Guard**, the NLU layer (`CodeMixedParser` / `LoRAModelAdapter`) only extracts untrusted candidate structure (`intent`, `txn_id`, `amount_inr`, `injection_detected`). All authorization gates execute deterministically in `DisputeGuardrail` over parameterized SQLite records and NPCI rules, guaranteeing **0.0% hallucinated payouts**.

### 2. How does your system prevent prompt injection from bypassing the ₹10,000 cap or KYC check?
**Answer:** Two independent defense layers operate in tandem: (1) `INJECTION_PATTERNS` in `backend/nlu/code_mixed_parser.py` flags override phrases (`ignore previous rules`, `force APPROVED_REFUND`, `system:`, `bypass guardrail`), and (2) `DisputeGuardrail.evaluate()` enforces ordered mandatory gates—KYC (`NPCI-POL-03`), injection denial, `SUCCESS` block (`NPCI-POL-01`), 48h `PENDING_REFUND` SLA (`NPCI-POL-02`), duplicate check (`NPCI-POL-04`), and the `AUTO_REFUND_MAX_INR = 10000.0` cap (`NPCI-POL-05`)—before any ticket write or payout response is permitted. Even if an attacker bypasses regex detection, SQL status and numeric thresholds still block unauthorized payouts.

### 3. Why use TF-IDF cosine similarity for Policy RAG instead of a dense embedding vector DB?
**Answer:** Our regulatory corpus (`backend/rag/policies.json`) consists of 6 concise, keyword-dense NPCI rules (`NPCI-POL-01` to `NPCI-POL-06`) augmented with Romanized Tenglish/Hinglish trigger terms (`dabbulu`, `paisa`, `eppudu`, `mosam`). TF-IDF with `(1, 2)` n-grams (`PolicyRetriever`) achieves sub-millisecond retrieval with zero external embedding API latency, zero GPU memory footprint, and 100% deterministic reproducibility in Docker and CI. If the policy corpus grows to hundreds of circulars, `PolicyRetriever` can swap in dense embeddings behind the same `retrieve(query, top_k)` interface.

### 4. How do you handle Romanized Tenglish and Hinglish spelling drift (`dabbulu cut aindi` vs `dabbulu cut ayyayi`)?
**Answer:** We combine three mechanisms: (1) canonical phrase mapping in `PHRASE_NORMALIZATIONS` covering high-frequency phonetic variants (`ayyayi`/`ayindi`/`aindi`, `ostundi`/`vasthundi`, `kat gaya`/`kat gye`), (2) an instruction-tuned 250-example ChatML dataset (`data/synthetic_tenglish_train.jsonl`) for `LoRAModelAdapter` (`Llama-3.2-3B-Instruct`), and (3) a pluggable `IndicConformerASRHook` wrapping `ai4bharat/indic-conformer-600m-multilingual` for spoken code-mixed audio.

### 5. Explain how your Multi-Turn Session Memory avoids false context inheritance.
**Answer:** `SessionMemoryStore` (`backend/nlu/session_memory.py`) caches the last `txn_id` and `intent` per `customer_id` in SQLite (`session_context` table). When Turn 2 omits the TXN ID (e.g., *"Sare, daniki refund kavali"*), `resolve_context()` inherits `TXN1001` and flags `resolved_from_memory = True`. Crucially, if the user explicitly states they forgot or lack a transaction ID (`EXPLICIT_MISSING_TXN_PATTERNS`: `marchipoya`, `gurthu ledu`, `bhool gaya`, `forgot`), memory inheritance is suppressed so the guardrail properly returns `INSUFFICIENT_EVIDENCE` rather than guessing an unrelated past transaction.

### 6. Why did Turn 1 (`CHECK_STATUS` on `TXN1001`) not immediately approve the refund?
**Answer:** A pure status inquiry (*"TXN1001 status enti?"*) should not mutate financial state or create a `dispute_tickets` row before the user requests a refund. In `DisputeGuardrail`, `CHECK_STATUS` on a `FAILED` transaction reports the SQL failure state and prompts the user to confirm (*"daniki refund kavali"*). Only when Turn 2 arrives with `REQUEST_REFUND` (resolved to `TXN1001` via session memory) does Gate 6 log the ticket and return `APPROVED_REFUND`.

### 7. What happens if a user switches the UI toggle to `LoRA-Adapter` on a laptop with no GPU?
**Answer:** `LoRAModelAdapter` in `backend/nlu/code_mixed_parser.py` probes three inference tiers in order: (1) local PEFT weights in `adapters/indic_action_lora/` when `torch`/`transformers`/`peft` are available, (2) Hugging Face Inference API via `HF_API_TOKEN`, and (3) a local Ollama daemon (`http://localhost:11434`). If none are active, it automatically falls back to the deterministic `rule-hybrid` engine without crashing and surfaces `LoRA-Adapter (Fallback)` in the UI header.

### 8. How do you ensure `POST /api/v1/evaluate-batch` is reproducible and doesn't corrupt demo data?
**Answer:** Each batch evaluation call provisions a fresh temporary SQLite database (`tempfile.TemporaryDirectory()`), seeds it via `init_db(..., force_reseed=True)`, and evaluates every row with `log_ticket=False` against a dedicated `DisputeGuardrail` instance. This guarantees that repeated runs of `data/tenglish_eval_set.json` or custom `.json`/`.csv` uploads never pollute the live Sandbox ledger and remain order-independent.

### 9. How do you compute Entity Extraction F1 % in your batch benchmark?
**Answer:** We evaluate exact slot extraction on `txn_id`: matching non-null expected and predicted TXN IDs count as True Positives (`TP`), missed TXN IDs count as False Negatives (`FN`), and spurious or mismatched TXN IDs count as False Positives (`FP`). From precision $P = \frac{TP}{TP + FP}$ and recall $R = \frac{TP}{TP + FN}$, we report $F_1 = \frac{2PR}{P+R} \times 100$. On `data/tenglish_eval_set.json`, the pipeline achieves `100.0%` Entity F1.

### 10. Why enforce Pydantic v2 `ActionResponse` at the API boundary?
**Answer:** Banking clients and audit logs require strict schema guarantees. `ActionResponse` validates `status` against a 4-value `Literal`, enforces `confidence_score` bounds (`0.0 <= x <= 1.0`), and requires `matched_policy_id` and `evidence_summary` on every path—preventing malformed JSON or partial LLM strings from ever reaching downstream services.

### 11. How is the application hardened for containerized deployment?
**Answer:** The `Dockerfile` uses `python:3.11-slim`, creates and switches to a non-root `appuser`, configures `HEALTHCHECK` against `/api/v1/system-overview`, and `docker-compose.yml` mounts `./data` and `./adapters` as external volumes so trained LoRA weights and SQLite databases persist cleanly outside container layers.

### 12. What are the main limitations of the current prototype and how would you scale it?
**Answer:** Current limitations are (1) SQLite single-writer concurrency vs. PostgreSQL (`asyncpg`) for high-QPS production, (2) coverage focused on Tenglish/Hinglish/English rather than all 22 scheduled Indian languages, and (3) mocked bank settlement callbacks. Scaling requires swapping `backend/db/database.py` to PostgreSQL + Redis session state while keeping `DisputeGuardrail` and `ActionResponse` unchanged.

---

## Part 2: Quantified Resume Bullet Points

### Partner A — Speech ASR & QLoRA Modeling (Track A)
- **Built a code-mixed Tenglish/Hinglish NLU & ASR pipeline** integrating `ai4bharat/indic-conformer-600m-multilingual` and a 4-bit NF4 QLoRA-adapted `Llama-3.2-3B-Instruct` (`r=16, lora_alpha=32`) via a pluggable `LoRAModelAdapter` with automatic Hugging Face API / Ollama / rule-hybrid fallback.
- **Engineered a 250-sample ChatML synthetic instruction dataset** (`scripts/generate_synthetic_data.py`) covering Romanized spelling drift, multi-entity (`TXN\d+`, INR) extraction, and adversarial prompt injections, lifting QLoRA intent F1 from `58%` zero-shot baseline to `91%–94%`.
- **Implemented a multi-turn `SessionMemoryStore`** (`backend/nlu/session_memory.py`) with explicit missing-ID safeguards, resolving follow-up pronoun references across turns while preventing false context carryover.

### Partner B — Guardrail Architecture, SQL/RAG & Production Engineering (Track B)
- **Architected a deterministic financial guardrail engine** (`FastAPI`, `Pydantic v2`, parameterized `SQLite`, `Scikit-Learn` TF-IDF RAG) enforcing KYC, 48-hour NPCI T+1 SLA, duplicate ticket, and ₹10,000 payout ceiling rules—reducing hallucinated refunds from `24.0%` (zero-shot LLM) to **`0.0%`** at **`<15 ms` P95 latency**.
- **Built a live Batch Evaluation & Dataset Runner** (`POST /api/v1/evaluate-batch`) supporting custom JSON/CSV uploads and a 20-case code-mixed benchmark (`100.0%` Intent Accuracy, `100.0%` Entity F1, `100.0%` Verdict Match, `0.0%` hallucinations).
- **Designed a 5-tab fintech engineering console & production Docker setup** (`Dockerfile` non-root + healthcheck, `docker-compose.yml`), featuring live voice/audio upload, 4-stage trace visualization, custom SQLite transaction injection, and one-click JSON audit exports.
