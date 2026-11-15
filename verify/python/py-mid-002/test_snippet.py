"""Clean trap: `-(-total // limit)` is ceiling division.

The tests pin the batch count against an independent integer ceiling over a grid of totals and
limits, check that the slices cover every event exactly once and in order, and that `flush` sends
nothing for an empty buffer, numbers its headers from 1, and keeps events appended while it runs.
"""

import pytest

from crg import load_target

mod = load_target()


def events(n, start=0):
    return [{"id": f"e{i}", "name": "screen_view"} for i in range(start, start + n)]


def ceil_div(a, b):
    q, r = divmod(a, b)
    return q + (1 if r else 0)


def test_batch_count_at_the_edges():
    cases = {0: 0, 1: 1, 499: 1, 500: 1, 501: 2, 999: 2, 1000: 2, 1001: 3, 1500: 3}
    assert {n: mod.batch_count(n) for n in cases} == cases


def test_batch_count_is_the_integer_ceiling_over_a_grid():
    for limit in (1, 2, 3, 7, 500):
        for total in range(0, 1600):
            assert mod.batch_count(total, limit) == ceil_div(total, limit), (total, limit)


def test_large_counts_stay_exact():
    # Float ceiling would round 2**60 + 1 events down to one batch too few.
    assert mod.batch_count(2**60 + 1, 2**60) == 2


@pytest.mark.parametrize("limit", [0, -1, -500])
def test_limits_below_one_are_rejected(limit):
    with pytest.raises(ValueError, match="at least 1"):
        mod.batch_count(10, limit)


def test_1001_events_make_three_batches_headed_from_one():
    buffered = events(1001)
    batches = mod.plan_batches(buffered)
    assert [b.header for b in batches] == ["1/3", "2/3", "3/3"]
    assert [len(b.events) for b in batches] == [500, 500, 1]
    assert batches[2].events[0]["id"] == "e1000"


def test_slices_cover_every_event_once_and_in_order():
    for limit in (1, 3, 7, 500):
        for total in range(0, 60):
            buffered = events(total)
            batches = mod.plan_batches(buffered, limit)
            assert [e for b in batches for e in b.events] == buffered, (total, limit)
            assert all(1 <= len(b.events) <= limit for b in batches), (total, limit)
            assert [b.number for b in batches] == list(range(1, len(batches) + 1))
            assert {b.of for b in batches} <= {len(batches)}


def test_an_empty_buffer_sends_nothing():
    calls = []
    buffer = []
    assert mod.flush(buffer, lambda batch, header: calls.append(header)) == 0
    assert calls == []
    assert buffer == []


def test_an_exact_multiple_sends_no_empty_request():
    calls = []
    buffer = events(1000)
    sent = mod.flush(buffer, lambda batch, header: calls.append((header, len(batch))))
    assert sent == 2
    assert calls == [("1/2", 500), ("2/2", 500)]
    assert buffer == []


def test_events_appended_during_the_flush_stay_buffered():
    buffer = events(3)
    headers = []

    def send(batch, header):
        headers.append(header)
        buffer.append({"id": "late", "name": "upload_progress"})

    assert mod.flush(buffer, send) == 1
    assert headers == ["1/1"]
    assert buffer == [{"id": "late", "name": "upload_progress"}]


def test_a_failed_send_leaves_the_whole_buffer_for_the_next_flush():
    buffer = events(1200)
    headers = []

    def send(batch, header):
        headers.append(header)
        if header == "2/3":
            raise ConnectionError("ingestion unreachable")

    with pytest.raises(ConnectionError):
        mod.flush(buffer, send)
    assert headers == ["1/3", "2/3"]
    assert buffer == events(1200)
