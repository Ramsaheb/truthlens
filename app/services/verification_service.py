import asyncio
import time
import httpx
from app.core.config import settings
from app.schemas.verification import ClaimResult, VerificationResponse
from app.services.claim_extractor import extract_claims
from app.services.evidence_ranker import rank_evidence
from app.services.evidence_retriever import retrieve_evidence
from app.services.nli_verifier import verify_claim
from app.services.seas_evaluator import calculate_seas


async def _verify_single_claim(
    claim: str,
    semaphore: asyncio.Semaphore,
    client: httpx.AsyncClient | None,
    prebuilt_evidence: list[dict] | None,
) -> ClaimResult:
    if prebuilt_evidence is not None:
        raw_evidence = prebuilt_evidence
    else:
        async with semaphore:
            raw_evidence = await retrieve_evidence(claim, client=client)

    ranked = rank_evidence(claim, raw_evidence)
    verification = verify_claim(claim, ranked)

    return ClaimResult(
        claim=claim,
        verdict=verification["verdict"],
        confidence=verification.get("confidence", 0.0),
        evidence=[item.get("text", "") for item in ranked],
        explanation=verification["explanation"],
    )


def _summarize_overall(results: list[ClaimResult]) -> tuple[str, float | None]:
    total = len(results)
    if total == 0:
        return "no_claims_found", None

    supported = sum(1 for r in results if r.verdict == "supported")
    contradicted = sum(1 for r in results if r.verdict == "contradicted")
    with_evidence = sum(1 for r in results if r.evidence)

    seas = calculate_seas(
        alignment=supported / total,
        contradiction=contradicted / total,
        reliability=with_evidence / total,
        coverage=with_evidence / total,
        consistency=1.0 - (min(supported, contradicted) / total),
    )

    if supported == total:
        status = "verified"
    elif contradicted > 0 and supported == 0:
        status = "contradicted"
    elif contradicted > 0 and supported > 0:
        status = "mixed"
    elif supported > 0:
        status = "partially_verified"
    else:
        status = "insufficient_evidence"

    return status, seas["overall_score"]


async def analyze_answer(
    answer: str,
    client: httpx.AsyncClient | None = None,
    custom_evidence: list[str] | None = None,
) -> VerificationResponse:
    """Extract claims and verify them concurrently in O(N * E * T) CPU time."""
    start = time.perf_counter()
    claims = extract_claims(answer)

    if not claims:
        elapsed_ms = round((time.perf_counter() - start) * 1000, 2)
        return VerificationResponse(
            total_claims=0,
            results=[],
            overall_status="no_claims_found",
            seas_score=None,
            processing_time_ms=elapsed_ms,
        )

    prebuilt = (
        [{"source": "custom", "text": text} for text in custom_evidence if text.strip()]
        if custom_evidence is not None
        else None
    )
    semaphore = asyncio.Semaphore(settings.MAX_CONCURRENT_REQUESTS)

    results = list(
        await asyncio.gather(
            *[
                _verify_single_claim(claim, semaphore, client, prebuilt)
                for claim in claims
            ]
        )
    )

    overall_status, seas_score = _summarize_overall(results)
    elapsed_ms = round((time.perf_counter() - start) * 1000, 2)

    return VerificationResponse(
        total_claims=len(results),
        results=results,
        overall_status=overall_status,
        seas_score=seas_score,
        processing_time_ms=elapsed_ms,
    )
