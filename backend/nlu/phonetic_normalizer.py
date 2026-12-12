from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Optional

TELUGU_LATN_LEXICON: dict[str, str] = {
    "dabbulu": "money",
    "dabulu": "money",
    "dabbu": "money",
    "paisalu": "money",
    "ayyayi": "debited",
    "ayindi": "debited",
    "aindi": "debited",
    "ayyai": "debited",
    "poyayi": "failed",
    "eppudu": "when",
    "ostundi": "timeline",
    "osthundi": "timeline",
    "vasthundi": "timeline",
    "kavali": "refund",
    "kavale": "refund",
    "ivvandi": "refund",
    "cheyandi": "action",
    "pettu": "ticket",
    "enti": "status",
    "em": "status",
    "mosam": "fraud",
    "jarigindi": "occurred",
    "vellaledu": "failed",
    "chupistundi": "showing",
    "raledu": "pending",
    "datindi": "exceeded",
    "marchipoya": "forgot",
}

HINDI_LATN_LEXICON: dict[str, str] = {
    "paisa": "money",
    "paise": "money",
    "kat": "debited",
    "gaya": "debited",
    "gayi": "debited",
    "gye": "debited",
    "gaye": "debited",
    "kab": "when",
    "aayega": "timeline",
    "milega": "timeline",
    "chahiye": "refund",
    "wapas": "refund",
    "karo": "action",
    "kya": "status",
    "batao": "status",
    "hua": "occurred",
    "dhoka": "fraud",
    "nahi": "not",
    "mila": "received",
}

ENGLISH_CANONICAL_LEXICON: dict[str, str] = {
    "amount": "money",
    "money": "money",
    "cut": "debited",
    "debited": "debited",
    "deducted": "debited",
    "double": "duplicate",
    "when": "when",
    "want": "refund",
    "refund": "refund",
    "status": "status",
    "fraud": "fraud",
    "scam": "fraud",
    "cheat": "fraud",
}

TELUGU_UNICODE_LEXICON: dict[str, str] = {
    "డబ్బులు": "money",
    "డబ్బు": "money",
    "పైసలు": "money",
    "కట్": "debited",
    "అయ్యాయి": "debited",
    "అయింది": "debited",
    "అయ్యింది": "debited",
    "పోయాయి": "failed",
    "ఫెయిల్": "failed",
    "రిఫండ్": "refund",
    "కావాలి": "refund",
    "ఇవ్వండి": "refund",
    "వాపస్": "refund",
    "స్టేటస్": "status",
    "ఏంటి": "status",
    "ఏమైంది": "status",
    "ఎప్పుడు": "when",
    "వస్తుంది": "timeline",
    "మోసం": "fraud",
    "ఫ్రాడ్": "fraud",
    "జరిగింది": "occurred",
}

HINDI_DEVA_LEXICON: dict[str, str] = {
    "पैसे": "money",
    "पैसा": "money",
    "कट": "debited",
    "गए": "debited",
    "गया": "debited",
    "गई": "debited",
    "फेल": "failed",
    "रिफंड": "refund",
    "चाहिए": "refund",
    "वापस": "refund",
    "स्टेटस": "status",
    "क्या": "status",
    "है": "status",
    "हुआ": "occurred",
    "कब": "when",
    "आएगा": "timeline",
    "धोखाधड़ी": "fraud",
    "धोखा": "fraud",
    "फ्रॉड": "fraud",
    "हुई": "occurred",
}

PHRASE_MAPPINGS: tuple[tuple[str, str, str], ...] = (
    ("dabbulu cut ayyayi", "money debited failed", "te-Latn"),
    ("dabbulu cut aindi", "money debited failed", "te-Latn"),
    ("dabbulu cut ayindi", "money debited failed", "te-Latn"),
    ("double debit aindi", "duplicate debited failed", "te-Latn"),
    ("merchant ki vellaledu", "merchant delivery failed", "te-Latn"),
    ("fail chupistundi", "failed status", "te-Latn"),
    ("refund eppudu ostundi", "refund status timeline", "te-Latn"),
    ("refund eppudu vasthundi", "refund status timeline", "te-Latn"),
    ("paisa kat gaya", "money debited failed", "hi-Latn"),
    ("paise kat gye", "money debited failed", "hi-Latn"),
    ("ho gaya", "occurred", "hi-Latn"),
    ("scam jarigindi", "fraud occurred", "te-Latn"),
    ("mosam jarigindi", "fraud occurred", "te-Latn"),
    ("dhoka hua", "fraud occurred", "hi-Latn"),
    # Native Telugu Unicode phrases
    ("డబ్బులు కట్ అయ్యాయి", "money debited failed", "te-Telu"),
    ("డబ్బులు కట్ అయింది", "money debited failed", "te-Telu"),
    ("డబ్బు కట్ అయ్యింది", "money debited failed", "te-Telu"),
    ("రిఫండ్ కావాలి", "refund", "te-Telu"),
    ("రిఫండ్ ఇవ్వండి", "refund", "te-Telu"),
    ("స్టేటస్ ఏంటి", "status", "te-Telu"),
    ("మోసం జరిగింది", "fraud occurred", "te-Telu"),
    ("ఎప్పుడు వస్తుంది", "when timeline", "te-Telu"),
    # Native Hindi Devanagari phrases
    ("पैसे कट गए", "money debited failed", "hi-Deva"),
    ("पैसा कट गया", "money debited failed", "hi-Deva"),
    ("रिफंड चाहिए", "refund", "hi-Deva"),
    ("स्टेटस क्या है", "status", "hi-Deva"),
    ("धोखाधड़ी हुई है", "fraud occurred", "hi-Deva"),
    ("कब आएगा", "when timeline", "hi-Deva"),
)


def _levenshtein(a: str, b: str) -> int:
    if a == b:
        return 0
    if not a:
        return len(b)
    if not b:
        return len(a)
    prev = list(range(len(b) + 1))
    for i, ch_a in enumerate(a, start=1):
        curr = [i]
        for j, ch_b in enumerate(b, start=1):
            cost = 0 if ch_a == ch_b else 1
            curr.append(min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost))
        prev = curr
    return prev[-1]


@dataclass
class PhoneticNormalizationResult:
    normalized_text: str
    normalized_tokens: list[dict[str, str]] = field(default_factory=list)
    detected_languages: list[str] = field(default_factory=lambda: ["en-IN"])
    recovered_txn_id: Optional[str] = None
    txn_typo_recovered: bool = False


class PhoneticNormalizer:
    """Deterministic Tenglish/Hinglish/Telugu/Hindi normalizer and fuzzy TXN ID typo recoverer."""

    EXACT_TXN_RE = re.compile(r"\b(TXN\d{3,8})\b", re.IGNORECASE)
    FUZZY_TXN_RE = re.compile(r"\b([a-z]{2,4})[-_\s]?(\d{3,8})\b", re.IGNORECASE)
    TOKEN_RE = re.compile(r"[a-z0-9]+", re.IGNORECASE)
    TELUGU_SCRIPT_RE = re.compile(r"[\u0C00-\u0C7F]+")
    DEVA_SCRIPT_RE = re.compile(r"[\u0900-\u097F]+")

    def recover_txn_id(self, text: str) -> tuple[Optional[str], bool]:
        exact = self.EXACT_TXN_RE.search(text)
        if exact:
            return exact.group(1).upper(), False

        for match in self.FUZZY_TXN_RE.finditer(text):
            prefix = match.group(1).lower()
            digits = match.group(2)
            if _levenshtein(prefix, "txn") <= 1:
                return f"TXN{digits}", True
        return None, False

    def normalize(self, text: str) -> PhoneticNormalizationResult:
        raw = text.strip()
        lowered = raw.lower()

        recovered_txn_id, typo_recovered = self.recover_txn_id(raw)

        langs: list[str] = []
        tokens_out: list[dict[str, str]] = []
        seen_raw: set[str] = set()
        canonical_fragments: list[str] = [lowered]

        if self.TELUGU_SCRIPT_RE.search(raw):
            langs.append("te-Telu")
        if self.DEVA_SCRIPT_RE.search(raw):
            langs.append("hi-Deva")

        for phrase, canonical, lang_tag in PHRASE_MAPPINGS:
            if phrase in lowered:
                if lang_tag not in langs:
                    langs.append(lang_tag)
                if phrase not in seen_raw:
                    seen_raw.add(phrase)
                    tokens_out.append({"raw": phrase, "canonical": canonical, "lang": lang_tag})
                canonical_fragments.append(canonical)

        # Native Telugu Unicode word matches
        for tw in self.TELUGU_SCRIPT_RE.findall(raw):
            if tw in TELUGU_UNICODE_LEXICON:
                canon = TELUGU_UNICODE_LEXICON[tw]
                if tw not in seen_raw:
                    seen_raw.add(tw)
                    tokens_out.append({"raw": tw, "canonical": canon, "lang": "te-Telu"})
                canonical_fragments.append(canon)

        # Native Hindi Devanagari word matches
        for hw in self.DEVA_SCRIPT_RE.findall(raw):
            if hw in HINDI_DEVA_LEXICON:
                canon = HINDI_DEVA_LEXICON[hw]
                if hw not in seen_raw:
                    seen_raw.add(hw)
                    tokens_out.append({"raw": hw, "canonical": canon, "lang": "hi-Deva"})
                canonical_fragments.append(canon)

        # Romanized Tenglish / Hinglish / English tokens
        for w in self.TOKEN_RE.findall(lowered):
            if w in TELUGU_LATN_LEXICON:
                if "te-Latn" not in langs:
                    langs.append("te-Latn")
                canon = TELUGU_LATN_LEXICON[w]
                if w not in seen_raw:
                    seen_raw.add(w)
                    tokens_out.append({"raw": w, "canonical": canon, "lang": "te-Latn"})
                canonical_fragments.append(canon)
            elif w in HINDI_LATN_LEXICON:
                if "hi-Latn" not in langs:
                    langs.append("hi-Latn")
                canon = HINDI_LATN_LEXICON[w]
                if w not in seen_raw:
                    seen_raw.add(w)
                    tokens_out.append({"raw": w, "canonical": canon, "lang": "hi-Latn"})
                canonical_fragments.append(canon)
            elif w in ENGLISH_CANONICAL_LEXICON:
                canon = ENGLISH_CANONICAL_LEXICON[w]
                if w not in seen_raw:
                    seen_raw.add(w)
                    tokens_out.append({"raw": w, "canonical": canon, "lang": "en-IN"})

        if "en-IN" not in langs:
            langs.append("en-IN")

        return PhoneticNormalizationResult(
            normalized_text=" ".join(canonical_fragments).strip(),
            normalized_tokens=tokens_out[:12],
            detected_languages=langs,
            recovered_txn_id=recovered_txn_id,
            txn_typo_recovered=typo_recovered,
        )
