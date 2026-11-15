"""Clean diff (approve with nits): `paginate` takes keyword-only `page` and `size`.

The tests check every boundary of the new version: the first page, the last short page, a page
past the end, the size cap, refused values, and that a positional call written for the old
`start, count` signature raises instead of being reinterpreted. Over a grid of valid inputs the new
version returns exactly what the pre-PR version (`base.py`, extracted beside `original.py`) returns
for the equivalent offset, so only the calling convention changed.
"""

import importlib.util
from pathlib import Path

import pytest

from crg import load_target

mod = load_target()

HITS = [f"doc-{i:03d}" for i in range(1, 248)]  # 247 ranked hits


def load_base():
    path = Path(__file__).with_name("base.py")
    spec = importlib.util.spec_from_file_location("crg_base_py_junior_007", path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_first_page_starts_at_the_first_hit():
    assert mod.paginate(HITS) == {"hits": HITS[:20], "total": 247}
    assert mod.paginate(HITS, page=1, size=5) == {"hits": HITS[:5], "total": 247}


def test_last_page_is_short_and_the_one_after_it_is_empty():
    assert mod.paginate(HITS, page=13, size=20)["hits"] == HITS[240:]
    assert len(mod.paginate(HITS, page=13, size=20)["hits"]) == 7
    assert mod.paginate(HITS, page=14, size=20) == {"hits": [], "total": 247}
    assert mod.paginate([], page=1) == {"hits": [], "total": 0}


def test_size_is_capped_and_pages_still_tile_the_list():
    assert mod.paginate(HITS, page=1, size=500)["hits"] == HITS[:100]
    assert mod.paginate(HITS, page=2, size=500)["hits"] == HITS[100:200]
    assert mod.paginate(HITS, page=3, size=500)["hits"] == HITS[200:]


@pytest.mark.parametrize(
    ("kwargs", "message"),
    [
        ({"page": 0}, "page must be 1 or more, got 0"),
        ({"page": -2}, "page must be 1 or more, got -2"),
        ({"size": 0}, "size must be 1 or more, got 0"),
        ({"size": -20}, "size must be 1 or more, got -20"),
    ],
)
def test_out_of_range_values_are_refused(kwargs, message):
    with pytest.raises(ValueError) as info:
        mod.paginate(HITS, **kwargs)
    assert str(info.value) == message


def test_a_positional_call_for_the_old_signature_fails_at_once():
    with pytest.raises(TypeError):
        mod.paginate(HITS, 40)
    with pytest.raises(TypeError):
        mod.paginate(HITS, 40, 20)
    with pytest.raises(TypeError):
        list(mod.iter_hits(HITS, 20))


def test_every_valid_page_matches_the_old_offset_call():
    base = load_base()
    for size in (1, 3, 20, 99, 100, 101, 250):
        capped = min(size, 100)
        for page in range(1, 250 // capped + 3):
            expected = base.paginate(HITS, (page - 1) * capped, size)
            assert mod.paginate(HITS, page=page, size=size) == expected, (page, size)


def test_iterating_yields_every_hit_once_in_order():
    base = load_base()
    for size in (1, 7, 20, 100, 150):
        assert list(mod.iter_hits(HITS, size=size)) == HITS, size
        assert list(mod.iter_hits(HITS, size=size)) == list(base.iter_hits(HITS, size))
    assert list(mod.iter_hits([])) == []


def test_iterating_with_a_bad_size_raises_on_the_first_step():
    hits = mod.iter_hits(HITS, size=0)
    with pytest.raises(ValueError, match="size must be 1 or more"):
        next(hits)
