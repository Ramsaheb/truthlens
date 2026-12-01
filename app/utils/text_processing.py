import re

_TOKEN_RE = re.compile(r"[a-z0-9]+(?:[.-][a-z0-9]+)*")
_NUMBER_RE = re.compile(r"\b\d+(?:\.\d+)?\b")

STOPWORDS = frozenset({
    "a", "an", "and", "are", "as", "at", "be", "been", "being", "by",
    "for", "from", "had", "has", "have", "he", "her", "his", "in", "into",
    "is", "it", "its", "of", "on", "or", "she", "that", "the", "their",
    "them", "there", "these", "they", "this", "to", "was", "were", "which",
    "who", "will", "with", "yes", "only", "partially",
})

NEGATION_WORDS = frozenset({
    "not", "no", "never", "neither", "nor", "none", "nothing", "nowhere",
    "false", "incorrect", "untrue", "without", "didnt", "wasnt", "isnt",
    "arent", "werent", "cannot", "cant", "dont", "doesnt",
})


def _stem(word: str) -> str:
    if len(word) <= 4:
        return word
    if word.endswith("ies") and len(word) > 5:
        return word[:-3] + "y"
    for suffix in ("ing", "ed", "es", "s"):
        if word.endswith(suffix) and len(word) - len(suffix) >= 3:
            return word[: -len(suffix)]
    return word


def tokenize(text: str, remove_stopwords: bool = True, stem: bool = False) -> list[str]:
    """Lowercase alphanumeric tokenization in O(n) time."""
    tokens = _TOKEN_RE.findall(text.lower())
    if remove_stopwords:
        tokens = [t for t in tokens if t not in STOPWORDS]
    return [_stem(t) for t in tokens] if stem else tokens


def extract_numbers(text: str) -> set[str]:
    """Extract numeric tokens (years, quantities, decimals) in O(n) time."""
    return set(_NUMBER_RE.findall(text))


def has_negation(text: str) -> bool:
    """Check whether text contains explicit negation markers in O(n) time."""
    normalized = text.lower().replace("'", "")
    return any(tok in NEGATION_WORDS for tok in _TOKEN_RE.findall(normalized))
