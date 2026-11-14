"""Clean snippet harness: the search client returns a SearchPage for every successful outcome and
raises one of its three exceptions for every failure.

The service is an httpx.MockTransport, so no network is used and each response is chosen by the
test. Each test checks one outcome: what the caller gets back (or what is raised) and, where it
matters, the request that reached the service.
"""

import dataclasses

import httpx
import pytest

from crg import load_target

mod = load_target()

BASE_URL = "https://search.internal"


def client(handler, index=None):
    """A CatalogSearch over a mock transport, plus the list of requests it sent."""
    sent = []

    def record(request):
        sent.append(request)
        return handler(request)

    http = httpx.Client(base_url=BASE_URL, transport=httpx.MockTransport(record))
    search = mod.CatalogSearch(http) if index is None else mod.CatalogSearch(http, index)
    return search, sent


def answer(status, body=None, *, text=None):
    def handler(request):
        if text is not None:
            return httpx.Response(status, text=text, headers={"content-type": "text/html"})
        return httpx.Response(status, json=body)

    return handler


TWO_HITS = {
    "hits": [
        {"id": "p_812", "title": "Trail running shoe", "score": 12.5},
        {"id": "p_114", "title": "Trail sock, 3 pack", "score": "7.25"},
    ],
    "total": 41,
    "next_cursor": "c_20",
}


def test_hits_become_a_page_with_a_cursor_for_the_rest():
    search, sent = client(answer(200, TWO_HITS))
    page = search.search("trail")
    assert page == mod.SearchPage(
        hits=(
            mod.SearchHit(product_id="p_812", title="Trail running shoe", score=12.5),
            mod.SearchHit(product_id="p_114", title="Trail sock, 3 pack", score=7.25),
        ),
        total=41,
        next_cursor="c_20",
    )
    assert page.has_more is True
    assert len(sent) == 1
    assert sent[0].url.path == "/v2/indexes/products/search"
    assert dict(sent[0].url.params) == {"q": "trail", "limit": "20"}


def test_no_matches_is_an_empty_page_not_none():
    search, _ = client(answer(200, {"hits": [], "total": 0}))
    page = search.search("zzzz")
    assert page == mod.SearchPage(hits=(), total=0, next_cursor=None)
    assert page.has_more is False
    assert page.hits == ()
    # A dataclass with no __bool__ or __len__ is truthy even when it holds no hits.
    assert bool(page) is True


def test_limit_cursor_and_index_are_sent_to_the_service():
    search, sent = client(answer(200, {"hits": [], "total": 41, "next_cursor": None}), "archive")
    page = search.search("boots", limit=5, cursor="c_20")
    assert page.has_more is False
    assert sent[0].url.path == "/v2/indexes/archive/search"
    assert dict(sent[0].url.params) == {"q": "boots", "limit": "5", "cursor": "c_20"}


def test_a_blank_query_returns_the_empty_page_without_a_request():
    search, sent = client(answer(200, TWO_HITS))
    for query in ["", "   ", "\t\n"]:
        page = search.search(query)
        assert page is mod.EMPTY_PAGE
        assert page.hits == ()
        assert page.total == 0
    assert sent == []


def test_pages_cannot_be_modified():
    with pytest.raises(dataclasses.FrozenInstanceError):
        mod.EMPTY_PAGE.total = 3
    assert mod.EMPTY_PAGE.total == 0


def test_a_rejected_query_raises_invalid_query_with_the_service_message():
    search, _ = client(answer(400, {"message": "unbalanced quote in query", "field": "q"}))
    with pytest.raises(mod.InvalidQueryError) as caught:
        search.search('"trail')
    assert str(caught.value) == "unbalanced quote in query"
    assert isinstance(caught.value, mod.SearchError)
    assert not isinstance(caught.value, mod.SearchUnavailableError)


@pytest.mark.parametrize(
    "response",
    [
        answer(400, text="<html><body>Bad Request</body></html>"),
        answer(400, {"error": "bad query"}),
        answer(400, ["bad query"]),
    ],
    ids=["html body", "no message key", "list body"],
)
def test_a_rejection_without_a_readable_message_still_raises_invalid_query(response):
    search, _ = client(response)
    with pytest.raises(mod.InvalidQueryError) as caught:
        search.search("trail")
    assert str(caught.value) == "search service rejected the query (HTTP 400)"


@pytest.mark.parametrize("status", [429, 500, 502, 503, 504])
def test_a_server_failure_or_rate_limit_raises_unavailable(status):
    search, _ = client(answer(status, {"message": "overloaded"}))
    with pytest.raises(mod.SearchUnavailableError) as caught:
        search.search("trail")
    assert str(caught.value) == f"search service returned {status}"
    assert isinstance(caught.value, mod.SearchError)


@pytest.mark.parametrize("error", [httpx.ConnectError, httpx.ReadTimeout, httpx.ConnectTimeout])
def test_a_transport_failure_raises_unavailable_and_keeps_the_cause(error):
    def handler(request):
        raise error("no answer", request=request)

    search, _ = client(handler)
    with pytest.raises(mod.SearchUnavailableError) as caught:
        search.search("trail")
    assert str(caught.value) == "search service unreachable: no answer"
    assert isinstance(caught.value.__cause__, error)


@pytest.mark.parametrize("status", [301, 401, 403, 404, 409])
def test_any_other_status_raises_the_base_search_error(status):
    search, _ = client(answer(status, {"message": "nope"}))
    with pytest.raises(mod.SearchError) as caught:
        search.search("trail")
    assert type(caught.value) is mod.SearchError
    assert str(caught.value) == f"unexpected status {status} from search service"


def test_search_takes_limit_not_page_size():
    search, sent = client(answer(200, TWO_HITS))
    with pytest.raises(TypeError, match="page_size"):
        search.search("trail", page_size=50)
    assert sent == []
