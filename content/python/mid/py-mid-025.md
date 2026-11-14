---
id: py-mid-025
title: Catalog search client
headline: One page type for every answer and three exceptions named for what the caller can do
lang: python
level: mid
kind: clean
topic: api-naming
tags: [return-shape, exception-hierarchy, frozen-dataclass, http-client]
smells: []
refactorings: []
bug_class: null
domain: search
context: The storefront and the admin tools query the product search service through this wrapper. `http` is a shared `httpx.Client` already configured with the service's base URL and credentials.
est_minutes: 6
clean_style: nits
path: api-compatibility
notice_first: L44-51
---

## Code

```python
from dataclasses import dataclass

import httpx


class SearchError(Exception):
    """The search could not be completed."""


class InvalidQueryError(SearchError):
    """The service rejected the query; sending it again fails the same way."""


class SearchUnavailableError(SearchError):
    """The service could not be reached or failed; the same query may succeed later."""


@dataclass(frozen=True)
class SearchHit:
    product_id: str
    title: str
    score: float


@dataclass(frozen=True)
class SearchPage:
    hits: tuple[SearchHit, ...]
    total: int
    next_cursor: str | None

    @property
    def has_more(self) -> bool:
        return self.next_cursor is not None


EMPTY_PAGE = SearchPage(hits=(), total=0, next_cursor=None)


class CatalogSearch:
    def __init__(self, http: httpx.Client, index: str = "products") -> None:
        self._http = http
        self._index = index

    def search(self, query: str, *, limit: int = 20, cursor: str | None = None) -> SearchPage:
        """Return one page of products matching `query`.

        A query that matches nothing returns an empty page, never None. `page_size` is sent to
        the service as `limit`; pass the previous page's `next_cursor` to fetch the next page.
        """
        if not query.strip():
            return EMPTY_PAGE
        params: dict[str, str | int] = {"q": query, "limit": limit}
        if cursor is not None:
            params["cursor"] = cursor
        try:
            response = self._http.get(f"/v2/indexes/{self._index}/search", params=params)
        except httpx.TransportError as exc:
            raise SearchUnavailableError(f"search service unreachable: {exc}") from exc
        if response.status_code == 400:
            raise InvalidQueryError(_rejection_message(response))
        if response.status_code == 429 or response.status_code >= 500:
            raise SearchUnavailableError(f"search service returned {response.status_code}")
        if not response.is_success:
            raise SearchError(f"unexpected status {response.status_code} from search service")
        body = response.json()
        return SearchPage(
            hits=tuple(
                SearchHit(product_id=hit["id"], title=hit["title"], score=float(hit["score"]))
                for hit in body["hits"]
            ),
            total=int(body["total"]),
            next_cursor=body.get("next_cursor", None),
        )


def _rejection_message(response: httpx.Response) -> str:
    try:
        return str(response.json()["message"])
    except (ValueError, KeyError, TypeError):
        return f"search service rejected the query (HTTP {response.status_code})"
```

## Questions

### Q1 multi
Which of these make `search` raise `SearchUnavailableError`?
- [x] The service does not answer before the client's timeout
  why: httpx timeouts are subclasses of `TransportError`, which is mapped to this exception.
- [x] The service answers `503 Service Unavailable`
  why: Every 5xx is a failure on the service's side, which may pass.
- [ ] The service answers `400` with `{"message": "unbalanced quote"}`
  why: A rejected query raises `InvalidQueryError`, its sibling; both share only the base class.
- [ ] The service answers `404` because the index name is wrong
  why: A status the client has no rule for falls through to the plain `SearchError`.
- [ ] The query is `"   "`
  why: A blank query never reaches the service; it returns the empty page.
> The failures are sorted by what a caller can do next. A timeout, a 5xx or a 429 (too many requests) may succeed on a second try, so all are `SearchUnavailableError`. A 400 means the query itself is wrong, so it is `InvalidQueryError`, and a 404 is neither: it is a configuration problem, raised as the base `SearchError`. A blank query is not a failure at all.

### Q2 mcq
The service answers `200` with `{"hits": [], "total": 0}`. A caller written for an older client that returned `None` when nothing matched does `page = search.search("zzzz")` and then `if not page: show_no_results()`. What happens?
- [ ] `show_no_results()` runs
  why: Expects an empty page to be falsy, as `None` or an empty list would be.
- [x] `show_no_results()` does not run
  why: A dataclass that defines neither `__bool__` nor `__len__` is always truthy.
- [ ] The `if` raises `TypeError`
  why: Truth testing never fails for an ordinary object; it falls back to true.
> `SearchPage` defines neither `__bool__` nor `__len__`, so every instance is truthy, with or without hits. The caller must test `page.hits` or `page.total` instead. Moving from `None` to an empty value is the right change for the client, and exactly the kind that breaks callers silently, so it belongs in the changelog with that line spelled out.

### Q3 mcq
A caller reads the docstring and writes `search.search("boots", page_size=50)`. What happens?
- [ ] The service returns up to 50 hits
  why: Trusts the docstring over the signature.
- [ ] The service returns up to 20 hits, ignoring `page_size`
  why: Python does not drop keyword arguments a function does not accept.
- [x] A `TypeError` is raised before any request is sent
  why: `search` has no `page_size` parameter and no `**kwargs`, so the call fails at once.
- [ ] The service rejects it with `InvalidQueryError`
  why: The call fails before a request is built, so the service never sees it.
> The parameter is called `limit`; the docstring still uses an older name. The mistake is cheap, because the call fails loudly and at once, but the docstring is what an editor shows on hover, so it is worth the one-word fix.

## Review

- L47-48 | nit | The docstring says `page_size`, but the parameter is `limit`, and a caller who follows it gets a `TypeError`. Say "`limit` caps the hits per page" instead.
- L72 | nit | `dict.get` already returns `None` for a missing key, so the second argument adds nothing. `body.get("next_cursor")` says the same thing.
- L6-15 | praise | One base class and two subclasses named for the caller's next move: fix the query, or try again later. A retry loop catches only `SearchUnavailableError`, code that only needs "search failed" catches `SearchError`, and the docstrings say which is which.
- L25-36 | praise | Every successful outcome, including no matches and a blank query, is a `SearchPage`, so callers handle one shape. The page is frozen and holds a tuple, which is what makes one shared `EMPTY_PAGE` safe to return.
- L65-73 | question | A 200 whose body has no `hits` or `total` raises `KeyError` here, outside the three documented exceptions. That is fine if the service's contract is checked elsewhere; if it is not, wrapping it as `SearchError("malformed response")` would keep the promise. Not blocking.

## Write-up

### What to notice
For an API client, read the signature and then list every way a call can end. Here there are six. A blank query returns before any request (line 50). A transport failure, a 400, a 5xx or 429, and any other non-success status each raise. A success returns a page. That is two forms in all, a `SearchPage` or one of the module's own exceptions. No path returns `None`, a bare list or an httpx exception.

Next, check that the failures are sorted the way callers need. The three exception docstrings answer the only question a caller has: can I do anything about this? A rejected query will fail again, a service failure may pass, and anything else is a problem to investigate. Line 58 chains the httpx error with `from exc`, so the cause still reaches the logs.

Last, read the docstring against the signature. It mentions `page_size`, which no longer exists. That, and the redundant `None` on line 72, are the whole review.

### Why it matters
A client is called from many places, and each return shape it allows is code at every call site. A client that returned `None` for no matches would need an `is None` check in each caller and break the one that forgets. One that let httpx exceptions escape would tie every caller to the transport, so a switch of HTTP library or an added cache would break code that never asked for it.

Approving with nits is a skill of its own. Neither comment here blocks the merge: the stale name fails loudly at the first call, and the extra `None` changes nothing. Marking them as nits tells the author what to fix without sending the PR around again.

### What makes this good
The exceptions are modelled on decisions, not on status codes. A caller never has to know that 503 and a read timeout mean the same thing to them; the client decides once, in one place.

The success type is complete. `SearchPage` carries the hits, the total and the cursor, and `has_more` turns "is there a cursor" into the question callers actually ask. Because the class is frozen and its hits are a tuple, a page can be cached or shared without anyone changing it behind your back.

The edges are handled where they arise. `_rejection_message` falls back to a fixed sentence when a 400 body is not the JSON the service promises, such as an HTML error page from a proxy, so a bad gateway cannot turn into a `JSONDecodeError`.

### Takeaways
- Give a client one return type for every success, including "nothing found". An empty result is a value, not `None`.
- Sort failures by what the caller can do next, and say so in each exception's docstring.
- When a function changes from returning `None` to returning an object, search the callers for truth tests: `if not result` changes meaning.
- Read docstrings against the signature. They are what an editor shows, so a stale name misleads every caller.

### Go deeper
- Python docs, "Built-in Types", the section "Truth Value Testing".
- Python docs, `dataclasses`, the section "Frozen instances".
- HTTPX docs, "Exceptions".
