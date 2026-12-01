import asyncio
import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.claim_extractor import extract_claims
from app.services.evidence_ranker import rank_evidence
from app.services.evidence_retriever import clear_evidence_cache, retrieve_evidence
from app.services.nli_verifier import verify_claim
from app.services.seas_evaluator import calculate_seas


def test_claim_extraction_handles_abbreviations_and_dedup():
    text = (
        "ChatGPT said: "
        "What do we know today? "
        "Short heading. "
        "Dr. Smith created the tool in 2020. "
        "Python was created in 1991. "
        "Python was created in 1991. "
        "- It is widely used for e.g. data science."
    )
    claims = extract_claims(text)

    assert len(claims) == 3
    assert "Dr. Smith created the tool in 2020." in claims
    assert "Python was created in 1991." in claims
    assert "It is widely used for e.g. data science." in claims


def test_claim_extraction_respects_max_claims():
    text = "First claim is here. Second claim is here. Third claim is here."
    assert len(extract_claims(text, max_claims=2)) == 2


def test_evidence_ranker_orders_by_relevance():
    claim = "Python was created in 1991 by Guido van Rossum."
    evidence = [
        {"text": "Python is a popular language for scripting."},
        {"text": "Python is a high-level language created in 1991 by Guido van Rossum."},
        {"text": "Bananas are a good source of potassium."},
    ]
    ranked = rank_evidence(claim, evidence, top_k=2)

    assert len(ranked) == 2
    assert "Guido van Rossum" in ranked[0]["text"]
    assert ranked[0]["score"] > ranked[1]["score"]


def test_nli_verifier_supported_and_contradicted():
    claim = "Python was created in 1991 by Guido van Rossum."

    supported = verify_claim(
        claim,
        [{"text": "Python was created in 1991 by Guido van Rossum."}],
    )
    assert supported["verdict"] == "supported"
    assert supported["confidence"] > 0.5

    contradicted_year = verify_claim(
        claim,
        [{"text": "Python was created in 2005 by Guido van Rossum."}],
    )
    assert contradicted_year["verdict"] == "contradicted"

    contradicted_neg = verify_claim(
        "Python is a compiled language.",
        [{"text": "Python is not a compiled language."}],
    )
    assert contradicted_neg["verdict"] == "contradicted"

    no_ev = verify_claim(claim, [])
    assert no_ev["verdict"] == "insufficient_evidence"

    rounded = verify_claim(
        "The human brain contains approximately 86 billion neurons.",
        [{"text": "The human brain contains 86.1 billion neurons on average."}],
    )
    assert rounded["verdict"] == "supported"


def test_seas_evaluator():
    perfect = calculate_seas(1.0, 0.0, 1.0, 1.0, 1.0)
    assert perfect["overall_score"] == 1.0

    worst = calculate_seas(0.0, 1.0, 0.0, 0.0, 0.0)
    assert worst["overall_score"] == 0.0

    with pytest.raises(ValueError):
        calculate_seas(1.2, 0.0, 1.0, 1.0, 1.0)


def test_retrieve_evidence_caches_and_handles_errors():
    clear_evidence_cache()
    calls = 0

    async def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(
            200,
            json={
                "query": {
                    "pages": {
                        "23862": {
                            "index": 1,
                            "title": "Python (programming language)",
                            "extract": "Python was created in 1991.",
                        }
                    }
                }
            },
        )

    async def run():
        transport = httpx.MockTransport(handler)
        async with httpx.AsyncClient(transport=transport) as client:
            first = await retrieve_evidence("Python was created in 1991.", client=client)
            second = await retrieve_evidence("Python was created in 1991.", client=client)
            assert first == second
            assert len(first) == 1
            assert first[0]["text"] == "Python was created in 1991."
            assert calls == 1

    asyncio.run(run())


def test_retrieve_evidence_graceful_on_http_failure():
    clear_evidence_cache()

    async def failing_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(503)

    async def run():
        transport = httpx.MockTransport(failing_handler)
        async with httpx.AsyncClient(transport=transport) as client:
            res = await retrieve_evidence("Some claim that fails.", client=client)
            assert res == []

    asyncio.run(run())


def test_api_endpoints_with_custom_evidence():
    with TestClient(app) as client:
        health = client.get("/health")
        assert health.status_code == 200
        assert health.json()["status"] == "healthy"
        assert "X-Process-Time-Ms" in health.headers

        resp = client.post(
            "/api/v1/verify",
            json={
                "answer": "Python was created in 1991. Mars has 5 moons.",
                "evidence": [
                    "Python was created in 1991 by Guido van Rossum.",
                    "Mars has 2 small moons, Phobos and Deimos.",
                ],
            },
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["total_claims"] == 2
        assert data["overall_status"] == "mixed"
        assert data["seas_score"] is not None
        assert data["processing_time_ms"] is not None
        assert data["results"][0]["verdict"] == "supported"
        assert data["results"][1]["verdict"] == "contradicted"

        blank = client.post("/api/v1/verify", json={"answer": "   "})
        assert blank.status_code == 422

        too_short = client.post("/api/v1/verify", json={"answer": "Hi."})
        assert too_short.status_code == 200
        assert too_short.json()["overall_status"] == "no_claims_found"
