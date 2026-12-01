from app.utils.text_processing import extract_numbers, has_negation, tokenize


def _numbers_match(claim_nums: set[str], ev_nums: set[str]) -> bool:
    """Return True if a claim number matches evidence exactly or within decimal rounding (<=0.5)."""
    for c_str in claim_nums:
        c_val = float(c_str)
        for e_str in ev_nums:
            e_val = float(e_str)
            if c_val == e_val:
                return True
            if (not c_val.is_integer() or not e_val.is_integer()) and abs(c_val - e_val) <= 0.5:
                return True
    return False


def verify_claim(claim: str, evidence: list[dict]) -> dict:
    """Verify a claim against ranked evidence in O(E * T) time with zero model overhead."""
    if not evidence:
        return {
            "verdict": "insufficient_evidence",
            "confidence": 0.0,
            "explanation": "No independent evidence retrieved.",
        }

    claim_tokens = set(tokenize(claim, stem=True))
    if len(claim_tokens) < 3:
        return {
            "verdict": "unverifiable",
            "confidence": 0.0,
            "explanation": "Claim contains too few verifiable content tokens.",
        }

    claim_nums = extract_numbers(claim)
    claim_neg = has_negation(claim)
    support_threshold = 0.40 if len(claim_tokens) >= 6 else 0.50

    best_support = 0.0
    best_contradiction = 0.0
    contradiction_reason = ""

    for item in evidence:
        ev_text = item.get("text", "")
        ev_tokens = set(tokenize(ev_text, stem=True))
        overlap = len(claim_tokens & ev_tokens) / len(claim_tokens)
        ev_nums = extract_numbers(ev_text)
        ev_neg = has_negation(ev_text)

        if overlap >= 0.35 and claim_nums and ev_nums and not _numbers_match(claim_nums, ev_nums):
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
        elif overlap >= support_threshold:
            score = min(0.95, 0.45 + 0.5 * overlap)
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
