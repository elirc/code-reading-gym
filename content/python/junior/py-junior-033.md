---
id: py-junior-033
title: Weekly sales report header
headline: Days since 1 January count from 0, so every week number comes out one low
lang: python
level: junior
kind: bug
topic: logic
tags: [off-by-one, zero-based-count, integer-division, date-arithmetic]
smells: []
refactorings: []
bug_class: off-by-one
domain: reporting
context: Builds the first line of the weekly sales PDF that each store manager receives. Weeks follow the finance calendar, where week 1 is 1 to 7 January whatever the weekday and the last week of the year is cut short at 31 December.
est_minutes: 5
path: data-correctness
notice_first: L4-10
questions_in_order: true
---

## Code

```python
from datetime import date, timedelta


def week_number(day):
    year_start = date(day.year, 1, 1)
    return (day - year_start).days // 7


def week_start(year, week):
    return date(year, 1, 1) + timedelta(weeks=week - 1)


def week_end(year, week):
    last_day = week_start(year, week) + timedelta(days=6)
    return min(last_day, date(year, 12, 31))


def report_header(store_name, day):
    week = week_number(day)
    first = week_start(day.year, week)
    last = week_end(day.year, week)
    if week == 1:
        previous = f"week {week_number(date(day.year - 1, 12, 31))} of {day.year - 1}"
    else:
        previous = f"week {week - 1}"
    return f"{store_name}: week {week}, {first:%d %b} to {last:%d %b} (compared with {previous})"
```

## Questions

### Q1 mcq
`report_header("Harbour St", date(2026, 1, 3))` builds the header for 3 January 2026. Which week does it name, and which week is it compared with?
- [x] Week 0, compared with week -1
  why: `.days` is 2 and `2 // 7` is 0, so the `week == 1` branch is skipped and the else branch subtracts one.
- [ ] Week 1, compared with week 53 of 2025
  why: This is what the finance calendar in the context asks for, so it is the answer you get by reading intent, not code.
- [ ] Week 1, compared with week 0
  why: Starts the count at 1, then reads the comparison as one less without checking the branch.
- [ ] Week 0, compared with week 52 of 2025
  why: Gets the week right but takes the previous-year branch, which only runs when the week is exactly 1.
> 3 January is 2 days after 1 January, and `2 // 7` is 0, so the header says week 0. The comparison branch tests `week == 1`, which is false, so the else branch prints `week -1`. The range is wrong too: `week_start(2026, 0)` is 25 December 2025.

### Q2 line
For the date in Q1, which line decides the week number that the header prints?
answer: 6
> Line 19 only calls `week_number`, and line 10 maps the other way, from a week to its first day. Line 6 divides a count of days since 1 January, which starts at 0, and never adds the 1 that the first week's number needs.

### Q3 short
A teammate suggests computing the week as `day.timetuple().tm_yday // 7`, because `tm_yday` counts 1 January as day 1. For which dates would that return a different number from the current `week_number`, and what would 1 January get?
answer: Only every seventh day (7 January, 14 January, and so on) would get one more than they get now. The other six days of each week stay the same, so 1 January is still week 0.
point: Only 7, 14, 21 January and every seventh day after that change, each by one.
point: 1 to 6 January still come out as week 0.
> `tm_yday` is the current day count plus one, and adding one before an integer division only moves the result when it crosses a multiple of 7. Counting from 1 needs the one added after the division: `(tm_yday - 1) // 7 + 1`.

## Review

- L6 | bug | `.days` counts 1 January as day 0, so the integer division puts 1 to 7 January in week 0 and every later date one week low. `week_start` on line 10 counts weeks from 1, so the printed range is the week before the date. Add one after dividing: `(day - year_start).days // 7 + 1`.
- L9-10 | question | `week_number` and `week_start` each encode the calendar on their own. Is there a test that walks every day of a year and checks that the date lies between `week_start` and `week_end` of its own week? It is a few lines and catches any disagreement between the two.
- L15 | praise | Clamping to 31 December keeps the short last week inside its year, so the header never prints a range that runs into the next January.
- L23 | praise | Asking `week_number` for the previous year's last day, instead of hard-coding 52, keeps the comparison in step with the calendar in every year and keeps the rule in one place.

## Write-up

### What to notice
This file encodes one calendar twice. `week_number` turns a date into a week, and `week_start` turns a week back into its first day. When two functions are meant to be inverses, read one against the other on the first day.

`week_start(year, 1)` is `date(year, 1, 1)`, so week 1 starts on 1 January. Line 22 agrees: the author treats `week == 1` as the first week of the year. Now run 1 January through line 6. A date minus itself is zero days, and `0 // 7` is 0. The two functions disagree about the first week.

The clue is the subtraction. `(day - year_start).days` is the number of days since 1 January: a count that starts at 0. Integer division of a 0-based count gives a 0-based index. Every time a calendar, a page or a row number starts at 1, someone has to add that 1, and nothing on line 6 does.

### Why it matters
It is not only the first seven days. Every date gets the number of the week before it, and `week_start` then prints that week's range. The header for 10 January says week 1, 01 Jan to 07 Jan, a range that does not contain the date. Managers compare the wrong weeks all year, and the numbers never match the finance calendar they are checked against.

Nothing fails loudly. Most headers look plausible, and the obvious symptoms, week 0 and a comparison with week -1, appear only in the first week of January, when few people read reports.

### Fixed version
One line changes: line 6 adds one after the division.

```python
from datetime import date, timedelta


def week_number(day):
    year_start = date(day.year, 1, 1)
    return (day - year_start).days // 7 + 1


def week_start(year, week):
    return date(year, 1, 1) + timedelta(weeks=week - 1)


def week_end(year, week):
    last_day = week_start(year, week) + timedelta(days=6)
    return min(last_day, date(year, 12, 31))


def report_header(store_name, day):
    week = week_number(day)
    first = week_start(day.year, week)
    last = week_end(day.year, week)
    if week == 1:
        previous = f"week {week_number(date(day.year - 1, 12, 31))} of {day.year - 1}"
    else:
        previous = f"week {week - 1}"
    return f"{store_name}: week {week}, {first:%d %b} to {last:%d %b} (compared with {previous})"
```

### Takeaways
- A difference between two dates counts from 0. If the first item is numbered 1, add the 1 after dividing, not before.
- When two functions are inverses, check them against each other on the first and last item.
- Test the edges of a numbering: the first day, the seventh, the eighth and the last day of a leap and a common year.

### Go deeper
- Python documentation, `datetime` module, "timedelta Objects".
- Edsger W. Dijkstra, "Why numbering should start at zero" (EWD 831).
