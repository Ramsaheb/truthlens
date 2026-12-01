from app.utils.text_processing import extract_numbers, has_negation, tokenize


def verify_claim(claim: str, evidence: list[dict]) -> dict:
    """Verify a claim against ranked evidence in O(E * T) time with zero model overhead."""
    if not evidence:
        return {
            "verdict": "insufficient_evidence",
            "confidence": 0.0,
            "explanation": "No independent evidence retrieved.",
        }

    claim_tokens = set(tokenize(claim))
    if not claim_tokens:
        return {
            "verdict": "unverifiable",
            "confidence": 0.0,
            "explanation": "Claim contains no verifiable content tokens.",
        }

    claim_nums = extract_numbers(claim)
    claim_neg = has_negation(claim)

    best_support = 0.0
    best_contradiction = 0.0
    contradiction_reason = ""

    for item in evidence:
        ev_text = item.get("text", "")
        ev_tokens = set(tokenize(ev_text))
        overlap = len(claim_tokens & ev_tokens) / len(claim_tokens)
        ev_nums = extract_numbers(ev_text)
        ev_neg = has_negation(ev_text)

        if overlap >= 0.35 and claim_nums and ev_nums and claim_nums.isdisjoint(ev_nums):
            score = min(0.95, 0.55 + 0.4 * overlap)
            if score > best_contradiction:
                best_contradiction = score
                contradiction_reason = (
                    f"Numeric mismatch: claim has {sorted(claim_nums)}, "
                    f"evidence has {sorted(ev_nums)}."
                )
        elif overlap >= 0.45 and claim_neg != ev_neg:
            score = min(0.9, 0.5 + 0.4 * overlap)
            if score > best_contradiction:
                best_contradiction = score
                contradiction_reason = "Polarity mismatch between claim and evidence."
        elif overlap >= 0.5:
            score = min(0.95, 0.4 + 0.55 * overlap)
            if score > best_support:
                best_support = score

    if best_contradiction >= best_support and best_contradiction > 0.0:
        return {
            "verdict": "contradicted",
            "confidence": round(best_contradiction, 4),
            "explanation": contradiction_reason,
        }

    if best_support > 0.0:
        return {
            "verdict": "supported",
            "confidence": round(best_support, 4),
            "explanation": "Claim aligns with retrieved evidence.",
        }

    return {
        "verdict": "insufficient_evidence",
        "confidence": 0.0,
        "explanation": "Retrieved evidence does not sufficiently cover the claim.",
    }
