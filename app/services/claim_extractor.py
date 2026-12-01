import re
from app.core.config import settings

_SENTENCE_SPLIT_RE = re.compile(
    r"(?<!\bDr\.)(?<!\bMr\.)(?<!\bMrs\.)(?<!\bMs\.)(?<!\bProf\.)"
    r"(?<!\be\.g\.)(?<!\bi\.e\.)(?<!\betc\.)(?<!\bvs\.)"
    r"(?<=[.!?])\s+|\n+"
)
_BULLET_PREFIX_RE = re.compile(r"^[\-\*\u2022]\s+")
_CHATBOT_PREFIX_RE = re.compile(r"^(?:ChatGPT|Gemini|Claude|Copilot|Assistant)\s+said:\s*", re.I)


def extract_claims(text: str, max_claims: int | None = None) -> list[str]:
    """Extract deduplicated factual claim candidates in O(n) time and space."""
    limit = max_claims if max_claims is not None else settings.MAX_CLAIMS
    seen: set[str] = set()
    claims: list[str] = []

    for raw in _SENTENCE_SPLIT_RE.split(text.strip()):
        sentence = _CHATBOT_PREFIX_RE.sub("", _BULLET_PREFIX_RE.sub("", raw.strip())).strip()
        if (
            len(sentence) <= 10
            or not sentence.endswith((".", "!"))
            or len(sentence.split()) < 4
            or sentence in seen
        ):
            continue
        seen.add(sentence)
        claims.append(sentence)
        if len(claims) >= limit:
            break

    return claims
