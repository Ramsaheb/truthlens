from app.core.config import settings
from app.utils.text_processing import extract_numbers, tokenize


def rank_evidence(
    claim: str,
    evidence: list[dict],
    top_k: int | None = None,
) -> list[dict]:
    """Rank evidence by length-normalized lexical + numeric overlap in O(E * T) time."""
    if not evidence:
        return []

    limit = top_k if top_k is not None else settings.TOP_K_EVIDENCE
    claim_tokens = set(tokenize(claim, stem=True))
    if not claim_tokens:
        return evidence[:limit]

    claim_nums = extract_numbers(claim)
    scored: list[tuple[float, dict]] = []

    for item in evidence:
        text = item.get("text", "")
        if not text:
            continue
        ev_tokens = tokenize(text, stem=True)
        if not ev_tokens:
            continue

        overlap = len(claim_tokens & set(ev_tokens))
        if overlap == 0:
            continue

        coverage = overlap / len(claim_tokens)
        density = overlap / (len(ev_tokens) + 5)
        num_bonus = 0.2 if (claim_nums and (claim_nums & extract_numbers(text))) else 0.0
        score = round(min(1.0, 0.7 * coverage + 0.3 * density + num_bonus), 4)
        scored.append((score, {**item, "score": score}))

    scored.sort(key=lambda pair: pair[0], reverse=True)
    return [item for _, item in scored[:limit]]
