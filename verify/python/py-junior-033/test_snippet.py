"""Week numbers on the report header follow the finance calendar in the snippet's context:
week 1 is 1 to 7 January, week 2 is 8 to 14 January, and the last week stops at 31 December.

On the original, the week-number and header tests fail by assertion (every date gets the number of
the week before). The range tests pin `week_start` / `week_end`, which are right in both versions.
"""

from datetime import date, timedelta

from crg import load_target

mod = load_target()


def days_of(year):
    day = date(year, 1, 1)
    while day.year == year:
        yield day
        day += timedelta(days=1)


def test_first_seven_days_of_january_are_week_one():
    assert [mod.week_number(date(2026, 1, n)) for n in range(1, 8)] == [1] * 7


def test_week_boundaries_through_the_year():
    cases = {
        date(2026, 1, 8): 2,
        date(2026, 1, 14): 2,
        date(2026, 1, 15): 3,
        date(2026, 3, 1): 9,
        date(2026, 12, 30): 52,
        date(2026, 12, 31): 53,
        date(2024, 2, 29): 9,
        date(2024, 12, 29): 52,
        date(2024, 12, 30): 53,
        date(2024, 12, 31): 53,
    }
    assert {day: mod.week_number(day) for day in cases} == cases


def test_every_day_lies_inside_the_range_of_its_own_week():
    for year in (2024, 2025, 2026):
        for day in days_of(year):
            week = mod.week_number(day)
            assert 1 <= week <= 53, day
            assert mod.week_start(year, week) <= day <= mod.week_end(year, week), day


def test_header_in_the_first_week_compares_with_the_last_week_of_the_previous_year():
    assert (
        mod.report_header("Harbour St", date(2026, 1, 3))
        == "Harbour St: week 1, 01 Jan to 07 Jan (compared with week 53 of 2025)"
    )


def test_header_mid_january():
    assert (
        mod.report_header("Harbour St", date(2026, 1, 10))
        == "Harbour St: week 2, 08 Jan to 14 Jan (compared with week 1)"
    )


def test_header_on_the_last_day_of_the_year():
    assert (
        mod.report_header("Harbour St", date(2026, 12, 31))
        == "Harbour St: week 53, 31 Dec to 31 Dec (compared with week 52)"
    )


def test_week_ranges_start_on_1_january_and_stop_at_31_december():
    # Right in both versions: these map a week number to its days.
    assert mod.week_start(2026, 1) == date(2026, 1, 1)
    assert mod.week_end(2026, 1) == date(2026, 1, 7)
    assert mod.week_start(2026, 2) == date(2026, 1, 8)
    assert mod.week_end(2026, 52) == date(2026, 12, 30)
    assert mod.week_start(2026, 53) == date(2026, 12, 31)
    assert mod.week_end(2026, 53) == date(2026, 12, 31)
    assert mod.week_start(2024, 53) == date(2024, 12, 30)
    assert mod.week_end(2024, 53) == date(2024, 12, 31)
