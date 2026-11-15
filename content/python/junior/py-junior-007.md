---
id: py-junior-007
title: Search results paging
headline: Keyword-only page arguments make every old call fail loudly, and the review is two nits
lang: python
level: junior
kind: clean
topic: api-naming
tags: [keyword-only-arguments, pagination, signature-change, input-validation]
smells: []
refactorings: []
bug_class: null
domain: search
context: The search view and the nightly export page through ranked hits with this helper. The hits are already fetched and sorted; the helper only cuts them into pages.
est_minutes: 4
clean_style: nits
format: diff
pr_description: "Search API v3 numbers pages from 1 instead of taking offsets, so `paginate` now takes keyword-only `page` and `size` in place of `start` and `count`. Both callers (the search view and the nightly export) are updated in this PR. Out-of-range values now raise ValueError."
path: api-compatibility
notice_first: L4
---

## Code

```python base
MAX_PAGE_SIZE = 100


def paginate(hits, start=0, count=20):
    """Return the hits from `start` on, at most `count` of them, and the total number of hits."""
    count = min(count, MAX_PAGE_SIZE)
    return {"hits": hits[start : start + count], "total": len(hits)}


def iter_hits(hits, count=20):
    start = 0
    while start < len(hits):
        yield from paginate(hits, start, count)["hits"]
        start += min(count, MAX_PAGE_SIZE)
```

```python
MAX_PAGE_SIZE = 100


def paginate(hits, *, page=1, size=20):
    """Return one page of search hits and the total number of hits.

    `page` counts from 1 and `size` is capped at MAX_PAGE_SIZE. A page past the last one comes
    back with no hits, so a caller can keep asking for the next page until `hits` is empty.
    Both arguments are keyword-only, so an old call such as `paginate(hits, 40)` fails at once
    instead of beeing read as page 40.
    """
    if page < 1:
        raise ValueError(f"page must be 1 or more, got {page}")
    if size < 1:
        raise ValueError(f"size must be 1 or more, got {size}")
    size = min(size, MAX_PAGE_SIZE)
    start = (page - 1) * size
    return {"hits": hits[start : start + size], "total": len(hits)}


def iter_hits(hits, *, size=20):
    page = 1
    while True:
        batch = paginate(hits, page=page, size=size)["hits"]
        if not batch:
            return
        yield from batch
        page += 1
```

## Review

- L4 | praise | The bare `*` makes `page` and `size` keyword-only. A call written for the old signature, such as `paginate(hits, 40, 20)`, now raises `TypeError` at once instead of being read as page 40 and returning the wrong hits without a word.
- L12-15 | praise | Bad input is refused with a message that names the value. The old version accepted `start=-5` and quietly returned hits from the end of the list.
- L16-17 | praise | The offset is computed from the capped size, so pages tile the list with no gap or overlap even when a caller asks for `size=500`. Page 2 then starts at hit 100, exactly where page 1 stopped.
- L10 | nit | Typo in the docstring: "beeing" should be "being". Worth fixing before merge, not worth another round of review.
- L4 | nit | `size` can be read as the number of hits on this page, which is smaller on the last one. `per_page` says what the argument controls, and this PR is the cheap moment to choose the name, since every caller changes anyway.
- L24-26 | question | The loop stops by asking for one page past the last, which costs nothing on an in-memory list. If `hits` ever becomes a lazy database query, stopping once `page * size` reaches `total` would save that last request. Not blocking.

## Write-up

### What to notice
This PR changes what the second argument means: it used to be an offset and is now a page number. That is the dangerous kind of signature change, because `paginate(hits, 40)` would still run and quietly return the wrong page. The bare `*` on line 4 removes that risk: every positional call now raises `TypeError`, so any caller the PR missed fails in its first test instead of in production.

Then check the arithmetic at its edges. Page 1 starts at `(1 - 1) * size`, which is 0. The last page is a shorter slice, and a page past the end is an empty slice, which is how `iter_hits` knows to stop. A `size` over 100 is capped before the offset is computed, so page 2 starts where page 1 ended. Zero or negative values are refused on lines 12 to 15. Every boundary holds.

The return shape is unchanged, so callers only change their arguments.

### Why it matters
A diff invites the reviewer to find something wrong. When the change is correct, the useful review says so, and marks what is left as nits that do not block the merge. Here that is a typo and a naming suggestion. Holding the PR for either costs the author a day and teaches nothing.

### What makes this good
The author made the compiler, or here the interpreter, do the compatibility check. Renaming the arguments alone would have broken keyword callers but not positional ones; the `*` covers both. The docstring states the two rules a caller needs, that pages count from 1 and how the last page looks, and the validation turns every other input into a clear error.

### Takeaways
- When a signature changes meaning but keeps its arity, make the arguments keyword-only, so old positional calls fail loudly instead of being silently reinterpreted.
- Check paging at its edges: the first page, the last short page, one past the end, and sizes of zero and over the cap.
- When every boundary holds, approve, and mark the remaining comments as nits.

### Go deeper
- PEP 3102, "Keyword-Only Arguments".
- Python Tutorial, "More on Defining Functions", the section "Special parameters".
