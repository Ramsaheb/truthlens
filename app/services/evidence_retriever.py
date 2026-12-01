from collections import OrderedDict
import html
import logging
import re
import httpx
from app.core.config import settings
from app.utils.text_processing import tokenize

logger = logging.getLogger(__name__)

_WIKIPEDIA_API = "https://en.wikipedia.org/w/api.php"
_HTML_TAG_RE = re.compile(r"<[^>]+>")
_CACHE: OrderedDict[str, list[dict]] = OrderedDict()
_GENERIC_TERMS = frozenset({
    "understand", "understands", "know", "knows", "think", "about", "approximately",
    "essential", "involved", "helps", "including", "several", "many", "various",
    "really", "actually", "quite", "well", "complete", "system", "separate",
    "contains", "produces", "explain", "explaining", "remarkable", "genuinely",
})


def _build_query_variants(claim: str) -> list[str]:
    tokens = [t for t in tokenize(claim) if t not in _GENERIC_TERMS] or tokenize(claim)
    if not tokens:
        return [claim[:120]]
    return [" ".join(tokens[:2])]


def clear_evidence_cache() -> None:
    """Clear the bounded in-memory evidence cache."""
    _CACHE.clear()


def _cache_get(key: str) -> list[dict] | None:
    if key not in _CACHE:
        return None
    _CACHE.move_to_end(key)
    return _CACHE[key]


def _cache_put(key: str, value: list[dict]) -> None:
    max_size = max(1, settings.EVIDENCE_CACHE_SIZE)
    _CACHE[key] = value
    _CACHE.move_to_end(key)
    if len(_CACHE) > max_size:
        _CACHE.popitem(last=False)


async def retrieve_evidence(
    claim: str,
    client: httpx.AsyncClient | None = None,
) -> list[dict]:
    """Retrieve independent evidence passages asynchronously with O(1) bounded LRU cache."""
    if not settings.ENABLE_EXTERNAL_RETRIEVAL:
        return []

    query = _build_query_variants(claim)[0]
    cached = _cache_get(query)
    if cached is not None:
        return cached

    owns_client = client is None
    if owns_client:
        client = httpx.AsyncClient(timeout=settings.RETRIEVAL_TIMEOUT_S)

    try:
        resp = await client.get(
            _WIKIPEDIA_API,
            params={
                "action": "query",
                "generator": "search",
                "gsrsearch": query,
                "gsrlimit": settings.TOP_K_EVIDENCE,
                "prop": "extracts",
                "exintro": 1,
                "explaintext": 1,
                "exsentences": 4,
                "format": "json",
                "utf8": 1,
            },
            headers={
                "User-Agent": f"{settings.APP_NAME}/{settings.VERSION} (https://github.com/Ramsaheb/truthlens)"
            },
        )
        resp.raise_for_status()
        pages = resp.json().get("query", {}).get("pages", {})
        ordered = sorted(pages.values(), key=lambda p: p.get("index", 999))
        results = [
            {
                "source": "wikipedia",
                "title": page.get("title", ""),
                "url": f"https://en.wikipedia.org/wiki/{page.get('title', '').replace(' ', '_')}",
                "text": html.unescape(_HTML_TAG_RE.sub("", page.get("extract", ""))).strip(),
            }
            for page in ordered
            if page.get("extract")
        ]
        _cache_put(query, results)
        return results
    except Exception as exc:
        logger.warning("Evidence retrieval failed for claim %r: %s", claim[:60], exc)
        return []
    finally:
        if owns_client:
            await client.aclose()
