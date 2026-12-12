# IndicAction-Guard

Code-Mixed Tenglish/Hinglish UPI Dispute Desk powered by Pluggable NLU (`Rule-Hybrid` / `LoRAModelAdapter`), TF-IDF RAG Policy Retrieval, and Deterministic SQL + Pydantic v2 Guardrails.

## Architecture

```
+-------------------------------------------------------------------------+
|                    User Utterance (Tenglish / Hinglish)                 |
|             "Sir TXN1001 dabbulu cut ayyayi refund ivvandi"             |
+------------------------------------+------------------------------------+
                                     |
                                     v
+-------------------------------------------------------------------------+
|  1. Pluggable Code-Mixed NLU  (backend/nlu/code_mixed_parser.py)        |
|     - Default zero-GPU Rule-Hybrid parser (<15ms)                       |
|     - LoRAModelAdapter: local PEFT, HF_API_TOKEN, or Ollama + fallback  |
|     - Prompt-injection detector + TXN\d+ / INR entity extraction        |
+-------------------+------------------------------------+----------------+
                    |                                    |
                    v                                    v
+------------------------------------+  +---------------------------------+
|  2. SQL Ledger Ground Truth        |  |  3. Policy RAG Retriever        |
|     (backend/db/database.py)       |  |     (backend/rag/retriever.py)  |
|     - customers, upi_transactions  |  |     - TF-IDF cosine top-2 over  |
|     - dispute_tickets (SQLite/PG)  |  |       6 NPCI dispute policies   |
+-------------------+----------------+  +----------------+----------------+
                    |                                    |
                    +-----------------+------------------+
                                      |
                                      v
+-------------------------------------------------------------------------+
|  4. Deterministic Guardrail  (backend/verifier/guardrail.py)            |
|     - KYC gate, 48h SLA gate, INR 10k cap, duplicate & SUCCESS block    |
|     - Emits strict Pydantic v2 ActionResponse JSON                      |
+-------------------------------------------------------------------------+
```

## Quickstart (Local)

```bash
pip install -r requirements.txt
python tests/verify_pipeline.py
uvicorn backend.api.main:app --reload
```

## Production Docker Launch

```bash
docker compose up --build
```

The container runs as a non-root user on port `8000` with a healthcheck on `/api/v1/system-overview`, mounting `./data` and `./adapters`.

## Colab-to-Local LoRA Adapter Drop-In

1. Train the QLoRA adapter using `notebooks/track_a_colab_qlora.ipynb` on Google Colab T4.
2. Export the adapter artifacts (`adapter_config.json`, `adapter_model.safetensors`, tokenizer files) into `adapters/indic_action_lora/`.
3. Optionally set `HF_API_TOKEN` or run local Ollama (`http://localhost:11434`) as an inference backend.
4. Click the header **Rule-Hybrid / LoRA-Adapter** pill in the UI (or call `POST /api/v1/nlu-mode`) — `LoRAModelAdapter` activates the configured backend and falls back cleanly to `rule-hybrid` if no GPU/adapter is present.

## Live Batch Evaluation Metrics

Open the **Benchmarks** tab and click **Run Live 20-Case Evaluation** (powered by `data/tenglish_eval_set.json` and `POST /api/v1/evaluate-batch`), or upload any custom `.json` / `.csv` dataset to compute live **Intent Accuracy %**, **Entity Extraction F1 %**, **Verdict Match %**, **Hallucinated Refund Rate %**, and **P95 Latency (ms)**.
