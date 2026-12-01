# TruthLens

A fast, lightweight, evidence-based AI hallucination detection API and browser extension.

## Features

- **Claim Extraction**: Single-pass $O(n)$ sentence splitting with abbreviation handling, bullet normalization, and deduplication.
- **Concurrent Evidence Retrieval**: Async Wikipedia search with a shared HTTP connection pool (`httpx.AsyncClient`), bounded concurrency (`asyncio.Semaphore`), and an $O(1)$ bounded LRU cache.
- **Lightweight Ranking & Verification**: Sub-millisecond lexical + numeric overlap ranking and deterministic NLI-style verification (support, numeric/year contradiction, negation-polarity contradiction) with zero heavy ML model cold-start.
- **SEAS Scoring**: Evaluates Alignment, Contradiction, Reliability, Coverage, and Consistency into an overall `[0, 1]` score.
- **Browser Extension (Manifest V3)**: Verify highlighted text on any webpage via popup or right-click context menu.
- **Production-Ready**: FastAPI `lifespan` resource management, input bounds, timing headers (`X-Process-Time-Ms`), CORS support, Docker image, and GitHub Actions CI.

## Project Structure

```text
TruthLens/
├── app/
│   ├── api/routes.py               # /api/v1/verify endpoint
│   ├── core/config.py              # Pydantic settings & bounds
│   ├── schemas/verification.py     # Request/response models
│   ├── services/
│   │   ├── claim_extractor.py      # O(n) claim extraction
│   │   ├── evidence_retriever.py   # Async retrieval + O(1) LRU cache
│   │   ├── evidence_ranker.py      # Lexical + numeric relevance ranking
│   │   ├── nli_verifier.py         # Fast deterministic claim verification
│   │   ├── seas_evaluator.py       # SEAS metric computation
│   │   └── verification_service.py # Concurrent orchestration pipeline
│   ├── utils/text_processing.py    # Pre-compiled tokenization & negation helpers
│   └── main.py                     # FastAPI app, lifespan, CORS, middleware
├── extension/                      # Chrome/Edge/Brave Manifest V3 extension
├── tests/test_verification.py      # Unit & API tests
├── .github/workflows/ci.yml        # GitHub Actions CI
├── Dockerfile
├── .dockerignore
├── .gitignore
├── .env.example
└── requirements.txt
```

## Quick Start (Local)

```bash
python -m venv .venv
# Windows:
.venv\Scripts\activate
# macOS/Linux:
# source .venv/bin/activate

pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --reload
```

API docs are available at `http://127.0.0.1:8000/docs`.

### Example Request

```bash
curl -X POST "http://127.0.0.1:8000/api/v1/verify" \
  -H "Content-Type: application/json" \
  -d '{
    "answer": "Python was created in 1991. Mars has 5 moons.",
    "evidence": [
      "Python was created in 1991 by Guido van Rossum.",
      "Mars has 2 small moons, Phobos and Deimos."
    ]
  }'
```

## Docker

```bash
# Build the image
docker build -t truthlens:latest .

# Run the container
docker run -d --name truthlens -p 8000:8000 --env-file .env.example truthlens:latest
```

Verify the container is healthy:

```bash
curl http://127.0.0.1:8000/health
```

## Browser Extension (Chrome / Edge / Brave)

1. Start the TruthLens API locally or via Docker on port `8000`.
2. Open `chrome://extensions` (or `edge://extensions`).
3. Enable **Developer mode**.
4. Click **Load unpacked** and select the `extension/` folder.
5. On supported AI chatbots (**ChatGPT, Claude, Gemini, Perplexity, DeepSeek, Copilot, Poe, Grok**), TruthLens automatically detects new responses, verifies them in the background, updates the extension badge, and shows a floating summary pill in the bottom-right corner — no text selection required.
6. On any other webpage, highlight text and either click the **TruthLens** icon or right-click and choose **Verify selection with TruthLens**.

## Configuration

See [`.env.example`](.env.example) for all supported environment variables:

| Variable | Default | Description |
| --- | --- | --- |
| `DEBUG` | `False` | FastAPI debug mode |
| `MAX_ANSWER_LENGTH` | `10000` | Maximum input characters |
| `MAX_CLAIMS` | `25` | Maximum claims extracted per request |
| `RETRIEVAL_TIMEOUT_S` | `3.0` | External HTTP retrieval timeout (seconds) |
| `MAX_CONCURRENT_REQUESTS` | `8` | Max concurrent claim retrievals |
| `EVIDENCE_CACHE_SIZE` | `512` | Bounded LRU cache capacity |
| `TOP_K_EVIDENCE` | `3` | Top evidence passages returned per claim |
| `ENABLE_EXTERNAL_RETRIEVAL` | `True` | Toggle live Wikipedia retrieval |

## Testing

```bash
pytest -v
```
