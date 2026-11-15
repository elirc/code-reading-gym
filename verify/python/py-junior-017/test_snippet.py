"""Clean trap: the importer catches `KeyError` only around the column lookup and raises
`JobImportError` (a `ValueError`) from it.

The tests pin what a reviewer might fear is lost: the original exception is the `__cause__` and is
printed as the direct cause, other exceptions raised by the lookup are not translated, every known
failure carries its row number, and short rows give a clear error instead of an `AttributeError`.
"""

import traceback
from collections.abc import Iterator, Mapping

import pytest

from crg import load_target

mod = load_target()

HEADER = "name,queue,schedule,max_attempts"


def rows(*lines):
    return [HEADER, *lines]


def import_error(lines):
    with pytest.raises(mod.JobImportError) as info:
        mod.import_jobs(lines)
    return info.value


def test_rows_become_job_specs():
    specs = mod.import_jobs(rows("nightly-report,reports,0 2 * * *,3", "digest,emails,*/15 * * * *, 4 "))
    assert specs == [
        mod.JobSpec(name="nightly-report", queue="reports", schedule="0 2 * * *", max_attempts=3),
        mod.JobSpec(name="digest", queue="emails", schedule="*/15 * * * *", max_attempts=4),
    ]


def test_an_empty_file_imports_nothing():
    assert mod.import_jobs([]) == []
    assert mod.import_jobs([HEADER]) == []


def test_a_missing_column_is_a_value_error_with_the_key_error_as_its_cause():
    err = import_error(["name,queue,schedule,attempts", "nightly-report,reports,0 2 * * *,3"])
    assert isinstance(err, ValueError)
    assert str(err) == "line 2: missing column 'max_attempts'"
    assert err.line == 2
    assert type(err.__cause__) is KeyError
    assert err.__cause__.args == ("max_attempts",)
    assert err.__suppress_context__ is True


def test_the_log_prints_the_key_error_as_the_direct_cause():
    err = import_error(["name,schedule,max_attempts", "nightly-report,0 2 * * *,3"])
    printed = "".join(traceback.format_exception(err))
    assert "KeyError: 'queue'" in printed
    assert "The above exception was the direct cause of the following exception" in printed
    assert "During handling of the above exception" not in printed
    assert printed.rstrip().endswith("line 2: missing column 'queue'")
    # The KeyError's own frame, the lookup, is in the printed traceback.
    assert "value = row[name]" in printed


def test_a_non_integer_attempt_count_keeps_the_value_error_as_its_cause():
    err = import_error(rows("nightly-report,reports,0 2 * * *,3", "digest,emails,* * * * *,3.0"))
    assert str(err) == "line 3: max_attempts must be a whole number, got '3.0'"
    assert err.line == 3
    assert type(err.__cause__) is ValueError
    assert "3.0" in str(err.__cause__)


@pytest.mark.parametrize(
    ("line", "message"),
    [
        ("nightly-report,Reports,0 2 * * *,3", "line 2: unknown queue 'Reports'"),
        ("nightly-report,reports,0 2 * * *,0", "line 2: max_attempts must be between 1 and 10, got 0"),
        ("nightly-report,reports,0 2 * * *,11", "line 2: max_attempts must be between 1 and 10, got 11"),
        (" ,reports,0 2 * * *,3", "line 2: empty value for 'name'"),
        ("nightly-report,reports", "line 2: empty value for 'schedule'"),
    ],
)
def test_every_known_failure_names_its_row(line, message):
    err = import_error(rows(line))
    assert str(err) == message
    assert err.line == 2


def test_a_short_row_is_a_clear_error_not_an_attribute_error():
    err = import_error(rows("nightly-report"))
    assert isinstance(err, mod.JobImportError)
    assert err.__cause__ is None


def test_an_extra_cell_and_an_unchecked_schedule_are_accepted():
    specs = mod.import_jobs(rows("nightly-report,reports,0 2 * *,10,extra"))
    assert specs == [
        mod.JobSpec(name="nightly-report", queue="reports", schedule="0 2 * *", max_attempts=10)
    ]


class ExplodingRow(Mapping[str, str]):
    """A row whose lookup fails for a reason other than a missing key."""

    def __getitem__(self, key: str) -> str:
        raise RuntimeError(f"row storage unavailable while reading {key!r}")

    def __iter__(self) -> Iterator[str]:
        return iter(())

    def __len__(self) -> int:
        return 0


def test_only_a_missing_key_is_translated():
    with pytest.raises(RuntimeError, match="row storage unavailable"):
        mod.parse_job(ExplodingRow(), 7)
