# IndicAction-Guard — Capstone Progress

## Completed Milestones
- **Milestone 1 — Core Guardrail Backend (100% Complete)**
  - PostgreSQL-compatible SQLite schema (`backend/db/schema.sql`) and seeded dataset of 5 Indian customers + 12 UPI transactions (`backend/db/seed.sql`).
  - Parameterized SQLite helpers (`backend/db/database.py`).
  - 6 NPCI/UPI dispute rules (`backend/rag/policies.json`) with TF-IDF cosine retriever (`backend/rag/retriever.py`).
  - Hybrid Tenglish/Hinglish/English NLU parser with prompt-injection detection and `ModelHook` (`backend/nlu/code_mixed_parser.py`).
  - Deterministic SQL + RAG guardrail gates and Pydantic v2 `ActionResponse` (`backend/verifier/guardrail.py`).
  - Automated 6-scenario end-to-end verification (`tests/verify_pipeline.py` — `6/6 PASS`).

- **Milestone 2 — Dedicated `frontend/` Portfolio Workbench & Red-Team Stress Lab (100% Complete)**
  - Refactored the UI cleanly out of `backend/api/main.py` into `frontend/index.html`, `frontend/styles.css`, and `frontend/app.js`, mounted via FastAPI `StaticFiles` (`/static`) and `FileResponse` (`/`).
  - Upgraded the 5-tab Fintech Command Center with live Web Speech API waveform + confidence telemetry (`en-IN`/`te-IN`), `Ctrl+Enter` shortcut, 4-stage animated Pipeline X-Ray trace with stage latency badges, live Red-Team Stress Lab running all 6 adversarial edge cases in-browser, 3-way Chart.js ablations (`Zero-Shot` vs `QLoRA` vs `IndicAction-Guard`), searchable NPCI Policy Explorer, and one-click JSON Audit Report export.
  - Added Track A Google Colab T4 notebook (`notebooks/track_a_colab_qlora.ipynb`) for `indic-conformer-600m-multilingual` ASR + `Llama-3.2-3B-Instruct` QLoRA fine-tuning.

- **Milestone 3 — Pluggable LoRA Adapter, Live Batch Evaluation & Production Docker (100% Complete)**
  - Upgraded `backend/nlu/code_mixed_parser.py` with `LoRAModelAdapter` supporting local PEFT weights (`adapters/indic_action_lora/`), `HF_API_TOKEN`, or local Ollama (`http://localhost:11434`) with automatic zero-crash fallback to `rule-hybrid`, wired to `POST /api/v1/nlu-mode` and the header mode pill.
  - Added `data/tenglish_eval_set.json` (20 Romanized Tenglish/Hinglish test cases) and `POST /api/v1/evaluate-batch` computing live **Intent Accuracy %**, **Entity F1 %**, **Verdict Match %**, **Hallucinated Refund Rate %**, and **P95 Latency (ms)**, integrated into the **Benchmarks** tab with custom JSON/CSV upload.
  - Packaged production `Dockerfile` (Python 3.11-slim, non-root `appuser`, `/api/v1/system-overview` healthcheck), `docker-compose.yml`, `.dockerignore`, and `.gitignore`.

- **Milestone 4 — Visual Polish, Audio Upload ASR & Live SQLite Transaction Creator (100% Complete)**
  - Eliminated top-nav overflow scrollbars (`overflow: visible`) with global dark custom scrollbars, converted Test Scenarios to a balanced `2×3` CSS grid, fixed `Dispute Tickets` table column collisions (`table-layout: fixed` + ellipsis), and upgraded the 3-tier zinc surface hierarchy (`#09090B` / `#0E0E11` / `#151519`) with a `64px` Executive Summary Hero Strip, structured Key-Value trace chips, and a UPI banking alert preview card.
  - Added `IndicConformerASRHook` + `POST /api/v1/transcribe-audio` and an **Upload Voice Note (.wav/.mp3)** button beside live mic input.
  - Added `create_transaction` + `POST /api/v1/transactions` and the **`+ Add Test TXN`** modal in Sandbox for instant custom SQLite transaction insertion and live Tenglish disputing.

- **Milestone 5 — Synthetic Dataset, Multi-Turn Memory, Colab SFT Pipeline & Capstone Docs (100% Complete)**
  - Added `scripts/generate_synthetic_data.py` generating `data/synthetic_tenglish_train.jsonl` with 250 ChatML instruction-tuning examples covering Tenglish/Hinglish spelling drift, multi-entity extraction, and prompt-injection cases.
  - Created `backend/nlu/session_memory.py` (`SessionMemoryStore`) for multi-turn per-customer context carryover (`resolved_from_memory: true` + UI `Memory: TXN...` badge) while preserving explicit missing-ID checks.
  - Upgraded `notebooks/track_a_colab_qlora.ipynb` into a complete 6-cell T4 GPU pipeline (`Indic-Conformer` + WER, 250-sample loading, Zero-Shot baseline, 4-bit NF4 QLoRA `SFTTrainer`, and `benchmark_results.json` export).
  - Authored `docs/CAPSTONE_REPORT.md` (6-chapter B.Tech CSE Data Science report) and `docs/VIVA_AND_INTERVIEW_GUIDE.md` (12 technical Q&As + quantified resume bullets for Track A & Track B).

- **Milestone 6 — SSE Real-Time Streaming, NPCI UDIR Webhook Lifecycle, Hallucination Diff Inspector & `Ctrl+K` Palette (100% Complete)**
  - Added `POST /api/v1/dispute-stream` (`StreamingResponse` emitting `stage`, `verdict`, and `done` SSE events with per-stage timing and `unguarded_llm_output`) and wired real-time `ReadableStream` consumption in `frontend/app.js` with zero artificial `setTimeout` delays.
  - Added `resolve_dispute_ticket` in `backend/db/database.py` and `POST /api/v1/udir/webhook` in `backend/api/main.py` plus inline **Simulate UDIR Callback** buttons on `ESCALATED_TO_HUMAN` tickets transitioning them to `BANK_SETTLED` with a 12-digit NPCI RRN and updating `upi_transactions` to `REFUNDED`.
  - Built the side-by-side **Hallucination Diff Inspector** (`Unguarded 3B LLM` vs. `IndicAction-Guard Verified`), `Ctrl+K` / `Cmd+K` **Command Palette**, and live Chart.js **Session Latency & Verdict Telemetry** mini-chart.

- **Milestone 7 — Fintech Security, Tamper-Evident Audit Chain & Presentation Mode (100% Complete)**
  - Added `prev_hash` and `entry_hash` SHA-256 hash chaining across `create_dispute_ticket()`, `resolve_dispute_ticket()`, and `verify_audit_chain()` in `backend/db/database.py`, exposed at `GET /api/v1/audit/verify`.
  - Created `backend/verifier/velocity_guard.py` (`VelocityGuard`, 5 attempts per 30s sliding window per `customer_id`) integrated at the entry of `/api/v1/dispute` and `/api/v1/dispute-stream` (bypassed during `/api/v1/evaluate-batch` and cleared on `/api/v1/reset-demo`).
  - Added the **Verify Hash Chain** badge & verifier in `Dispute Tickets`, a 12-bar Web Audio API `AnalyserNode` mic waveform visualizer (with CSS fallback), and **Viva / Projector Mode** (`Alt+P`, `1.15×` typography & high-contrast borders).

- **Milestone 8 — Studio-Grade Full-Stack Detailing, Telemetry Ring Buffer & Interactive Policy Dry-Run (100% Complete)**
  - Added `backend/api/telemetry.py` (`TelemetryStore` 200-request ring buffer), `X-Request-ID` / `X-Process-Time-Ms` correlation middleware, `GET /api/v1/telemetry/live` (`p50_ms`, `p95_ms`, `p99_ms`, `blocked_hallucinations`), and stateless `POST /api/v1/guardrail/dry-run` 6-rule NPCI policy simulator.
  - Created `backend/nlu/phonetic_normalizer.py` (`PhoneticNormalizer`) for deterministic Tenglish/Hinglish token normalization, language detection (`te-Latn`, `hi-Latn`, `en-IN`), and Levenshtein fuzzy `TXN` typo recovery (`txn-1001` → `TXN1001`).
  - Refined the 3-tier `#09090B` / `#0D0D10` / `#131317` / `#19191F` UI with Inter + JetBrains Mono `tabular-nums`, embedded Official UPI Dispute Receipt cards in the phone frame, live request metadata + phonetic token chips + Raw JSON Drawer in Sandbox, Live Server Telemetry KPIs in Benchmarks, Interactive NPCI Rule Dry-Run Playground in Architecture, and a searchable 12-question Viva accordion in Capstone.

- **Milestone 9 — Typography Perfection, 2-Column Sandbox, Native Telugu/Hindi Unicode NLU & About Developer Showcase (100% Complete)**
  - Upgraded UI typography to `15px` Inter body / `14px` cells, inputs & chat / `13px` JetBrains Mono `tabular-nums` / `12px` minimum uppercase labels (eliminating `<12px` text), `40px` accessible button heights, soft translucent status badges, and a spacious 2-column `.sandbox-grid` (`440px` phone frame + `1fr` Guardrail X-Ray & SQLite Audit Console).
  - Extended `PhoneticNormalizer` and `CodeMixedParser` to parse native Telugu Unicode (`te-Telu`, e.g., `"నాకు డబ్బులు కట్ అయ్యాయి. TXN1001"`) and Hindi Devanagari (`hi-Deva`, e.g., `"पैसे कट गए TXN1006 रिफंड चाहिए"`) end-to-end.
  - Added the dedicated **About** developer showcase tab featuring **Vadali Rutwik** (`VR` monogram, GITAM B.Tech CSE, GitHub & LinkedIn links, editable Track A Co-Creator card, 4 engineering philosophy cards, and interactive Tech Stack matrix).
  - Built the multi-section `420vh` scroll-driven **Welcome Story** (`#welcomeGateway` with text-free 100vh orbital core, `IntersectionObserver` + `requestAnimationFrame` Beat 1–3 reveals, and `Dive In` / `Dive In + Start 10-Step Guided Tour`) paired with a **10-Step Interactive Guided Tour** covering every backend and frontend pillar live.

## Launch Commands

```bash
python tests/verify_pipeline.py
uvicorn backend.api.main:app --reload
# Or run via Docker:
docker compose up --build
```

Open `http://127.0.0.1:8000` in Chrome or Edge to use the Live Voice & Tenglish Sandbox, Red-Team Stress Lab, and Live Batch Evaluation Runner.
