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
    variants = [" ".join(tokens[:3])]
    if len(tokens) > 2:
        variants.append(" ".join(tokens[:2]))
    return variants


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

    cache_key = claim.strip().lower()
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    owns_client = client is None
    if owns_client:
        client = httpx.AsyncClient(timeout=settings.RETRIEVAL_TIMEOUT_S)

    try:
        items = []
        for query in _build_query_variants(claim):
            resp = await client.get(
                _WIKIPEDIA_API,
                params={
                    "action": "query",
                    "list": "search",
                    "srsearch": query,
                    "srlimit": settings.TOP_K_EVIDENCE,
                    "srprop": "snippet",
                    "format": "json",
                    "utf8": 1,
                },
                headers={"User-Agent": f"{settings.APP_NAME}/{settings.VERSION}"},
            )
            resp.raise_for_status()
            items = resp.json().get("query", {}).get("search", [])
            if items:
                break
        results = [
            {
                "source": "wikipedia",
                "title": item.get("title", ""),
                "url": f"https://en.wikipedia.org/wiki/{item.get('title', '').replace(' ', '_')}",
                "text": html.unescape(_HTML_TAG_RE.sub("", item.get("snippet", ""))).strip(),
            }
            for item in items
            if item.get("snippet")
        ]
        _cache_put(cache_key, results)
        return results
    except Exception as exc:
        logger.warning("Evidence retrieval failed for claim %r: %s", claim[:60], exc)
        return []
    finally:
        if owns_client:
            await client.aclose()
