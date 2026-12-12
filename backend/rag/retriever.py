from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

POLICIES_PATH = Path(__file__).resolve().parent / "policies.json"


@dataclass(frozen=True)
class PolicySnippet:
    policy_id: str
    title: str
    rule: str
    score: float


class PolicyRetriever:
    """Lightweight TF-IDF cosine retriever over NPCI/UPI dispute policies."""

    def __init__(self, policies_path: Optional[Path] = None) -> None:
        path = policies_path or POLICIES_PATH
        self._policies: list[dict[str, str]] = json.loads(path.read_text(encoding="utf-8"))
        corpus = [
            f"{p['policy_id']} {p['title']} {p['keywords']} {p['rule']}"
            for p in self._policies
        ]
        self._vectorizer = TfidfVectorizer(ngram_range=(1, 2), stop_words="english")
        self._matrix = self._vectorizer.fit_transform(corpus)

    def retrieve(self, query: str, top_k: int = 2) -> list[PolicySnippet]:
        if not query.strip():
            return [
                PolicySnippet(
                    policy_id=p["policy_id"],
                    title=p["title"],
                    rule=p["rule"],
                    score=0.0,
                )
                for p in self._policies[:top_k]
            ]

        q_vec = self._vectorizer.transform([query])
        scores = cosine_similarity(q_vec, self._matrix).flatten()
        top_indices = np.argsort(scores)[::-1][:top_k]
        return [
            PolicySnippet(
                policy_id=self._policies[idx]["policy_id"],
                title=self._policies[idx]["title"],
                rule=self._policies[idx]["rule"],
                score=round(float(scores[idx]), 4),
            )
            for idx in top_indices
        ]

    def get_by_id(self, policy_id: str) -> Optional[PolicySnippet]:
        for p in self._policies:
            if p["policy_id"] == policy_id:
                return PolicySnippet(
                    policy_id=p["policy_id"],
                    title=p["title"],
                    rule=p["rule"],
                    score=1.0,
                )
        return None
