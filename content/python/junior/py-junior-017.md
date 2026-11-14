---
id: py-junior-017
title: Scheduled job import
headline: A narrow except that raises `from` the KeyError keeps it in the traceback
lang: python
level: junior
kind: clean
topic: errors
tags: [exception-chaining, narrow-except, custom-exception, csv-import]
smells: []
refactorings: []
bug_class: null
domain: job-queues
context: Operators export their scheduled jobs from the old scheduler as CSV and upload the file to the new job queue. The upload page shows the message of a failed import; the full traceback goes to the service log.
est_minutes: 5
clean_style: trap
resembles: [catching-too-broadly]
path: types-that-lie
notice_first: L23-30
false_alarm: A blocking comment that catching `KeyError` and raising `JobImportError` instead hides the real failure. It is wrong here. `from exc` keeps the `KeyError` as the cause, printed in full in the log, and the `try` holds only the lookup, so no other failure can be caught by mistake.
---

## Code

```python
import csv
from collections.abc import Iterable, Mapping
from dataclasses import dataclass

QUEUES = frozenset({"default", "emails", "reports", "billing"})
MAX_ATTEMPTS_CAP = 10


class JobImportError(ValueError):
    def __init__(self, line: int, message: str) -> None:
        super().__init__(f"line {line}: {message}")
        self.line = line


@dataclass(frozen=True)
class JobSpec:
    name: str
    queue: str
    schedule: str
    max_attempts: int


def _column(row: Mapping[str, str], name: str, line: int) -> str:
    try:
        value = row[name]
    except KeyError as exc:
        raise JobImportError(line, f"missing column {name!r}") from exc
    if not value.strip():
        raise JobImportError(line, f"empty value for {name!r}")
    return value.strip()


def _attempts(raw: str, line: int) -> int:
    try:
        attempts = int(raw)
    except ValueError as exc:
        raise JobImportError(line, f"max_attempts must be a whole number, got {raw!r}") from exc
    if not 1 <= attempts <= MAX_ATTEMPTS_CAP:
        raise JobImportError(
            line, f"max_attempts must be between 1 and {MAX_ATTEMPTS_CAP}, got {attempts}"
        )
    return attempts


def parse_job(row: Mapping[str, str], line: int) -> JobSpec:
    queue = _column(row, "queue", line)
    if queue not in QUEUES:
        raise JobImportError(line, f"unknown queue {queue!r}")
    return JobSpec(
        name=_column(row, "name", line),
        queue=queue,
        schedule=_column(row, "schedule", line),
        max_attempts=_attempts(_column(row, "max_attempts", line), line),
    )


def import_jobs(lines: Iterable[str]) -> list[JobSpec]:
    reader = csv.DictReader(lines, restval="")
    return [parse_job(row, reader.line_num) for row in reader]
```

## Questions

### Q1 mcq
An operator renames the `max_attempts` column to `attempts` before exporting, and the import fails on the first row. What does the traceback in the service log show?
- [x] The `KeyError`, then "The above exception was the direct cause of the following exception", then the `JobImportError`
  why: `raise ... from exc` stores the `KeyError` as `__cause__`, and Python prints the cause first.
- [ ] The `KeyError`, then "During handling of the above exception, another exception occurred", then the `JobImportError`
  why: That is what a `raise` inside an `except` block prints when it has no `from`.
- [ ] The `JobImportError` alone, with no sign of the `KeyError` anywhere
  why: Assumes a new exception replaces the one being handled, which only `from None` does.
- [ ] The `KeyError` alone, with no `JobImportError` anywhere
  why: Reads the `except` clause as if it re-raised the original exception.
> `from exc` sets `__cause__` on the new exception. The traceback then prints the `KeyError: 'max_attempts'` with the line that raised it, the sentence about the direct cause, and `JobImportError: line 2: missing column 'max_attempts'`. Nothing is lost, and the message the upload page shows names the column in the operator's terms.

### Q2 multi
Which of these uploads make `import_jobs` raise `JobImportError`?
- [x] A row whose `max_attempts` is `3.0`
  why: `int()` refuses a decimal string, and that `ValueError` is wrapped with its row number.
- [x] A file whose header has no `queue` column
  why: The lookup on the first data row raises `KeyError`, which becomes a missing-column error.
- [ ] A row whose `max_attempts` is ` 4 ` with spaces around it
  why: Looks unparseable, but the value is stripped first, and `int()` accepts surrounding spaces anyway.
- [ ] A row with one cell more than the header
  why: Looks malformed, but `DictReader` files the extra cell under the key `None`, which nothing reads.
- [ ] A row whose `schedule` is `0 2 * *`, one field short
  why: Looks invalid, but this module only checks that the schedule is not empty.
> Every failure the module knows about is a `JobImportError`, and each one says which row and which value. The extra cell and the short cron expression pass silently: the first is harmless, the second is a question for the review.

## Review

- L24-27 | praise | The `try` holds one statement, the lookup, so the only `KeyError` it can catch is a missing column. `from exc` records that `KeyError` as the cause, and the log shows both: the column the code asked for and the row number the operator needs.
- L9-12 | praise | Subclassing `ValueError` means callers that already catch `ValueError` keep working, and the row number is an attribute, so the upload page can point at the row without parsing the message.
- L34-37 | praise | The same pattern around `int()`: one statement in the `try`, a message that quotes the raw value, and the original `ValueError` kept as the cause.
- L58 | praise | `restval=""` keeps the `Mapping[str, str]` annotation true. By default `DictReader` fills the cells of a short row with `None`, and line 28 would then fail with an `AttributeError` instead of a clear message.
- L52 | question | `schedule` only has to be non-empty here. Is the cron expression checked when the job is registered? If not, a typo such as `0 2 * *` imports cleanly and fails on the first tick, long after the operator has left the upload page.

## Write-up

### What to notice
An `except` clause that raises a different exception looks like it throws the original away. Check two things before saying so.

First, what the `try` holds. On lines 24 to 27 it is one dictionary lookup. A `KeyError` there can only mean the column is missing, so translating it into "missing column" is accurate. If the whole of `parse_job` sat inside that `try`, any other `KeyError` would be reported as a missing column too. That is the broad catch to look for, and it is not here.

Second, how the new exception is raised. `raise JobImportError(...) from exc` makes the `KeyError` the declared cause. The log prints it with its own line number, then "The above exception was the direct cause of the following exception", then the new error.

### Why it matters
The two exceptions serve two readers. The operator gets `line 2: missing column 'max_attempts'`, which they can act on. The engineer reading the log still sees the `KeyError` and where it was raised. Replacing the translation with a bare `KeyError: 'max_attempts'` would serve only the engineer.

### What makes this good
Every failure the importer knows about is one exception type, carries the row number, and keeps the low-level error as its cause. Because that type subclasses `ValueError`, it fits code that already catches `ValueError`. The `restval` argument closes the one gap where `csv` would hand over a value the type annotation says cannot exist.

### Takeaways
- Raising a domain error `from` the caught exception keeps the original in the traceback; judge an except clause by what its try block contains.
- A `try` around one statement can only catch that statement's failures, so its error message can be specific.
- Check library defaults against your annotations: `DictReader` fills short rows with `None` unless told otherwise.

### Go deeper
- Python documentation, "Built-in Exceptions", the section "Exception context".
- PEP 3134, "Exception Chaining and Embedded Tracebacks".
- Python documentation, `csv` module, `DictReader`.
