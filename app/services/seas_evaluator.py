def calculate_seas(
    alignment: float,
    contradiction: float,
    reliability: float,
    coverage: float,
    consistency: float,
) -> dict:
    """Compute bounded SEAS score in O(1) time and space."""
    scores = (alignment, contradiction, reliability, coverage, consistency)
    if any(not 0.0 <= s <= 1.0 for s in scores):
        raise ValueError("All scores must be between 0 and 1.")

    overall = (
        0.30 * alignment
        + 0.20 * reliability
        + 0.20 * coverage
        + 0.15 * consistency
        + 0.15 * (1.0 - contradiction)
    )
    return {
        "alignment": alignment,
        "contradiction": contradiction,
        "reliability": reliability,
        "coverage": coverage,
        "consistency": consistency,
        "overall_score": round(max(0.0, min(1.0, overall)), 4),
    }
