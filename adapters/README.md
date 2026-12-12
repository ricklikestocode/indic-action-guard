# LoRA Adapter Drop-In Directory

Export your fine-tuned QLoRA weights from `notebooks/track_a_colab_qlora.ipynb` into:

```text
adapters/indic_action_lora/
  ├── adapter_config.json
  ├── adapter_model.safetensors
  └── tokenizer.json
```

When present (and `transformers`, `peft`, `torch` are installed), switching the UI header pill to **LoRA-Adapter** (or calling `POST /api/v1/nlu-mode` with `{"mode": "lora_adapter"}`) automatically activates local PEFT inference. Otherwise `LoRAModelAdapter` tries `HF_API_TOKEN` or local Ollama (`http://localhost:11434`) and falls back safely to `rule-hybrid`.
