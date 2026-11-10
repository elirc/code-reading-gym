"""Run mypy over many harness directories in one Python process (used by scripts/verify.ts).

Usage: python mypy_batch.py <jobs.json> <config-file> <cache-dir>
jobs.json: [{"id": "...", "cwd": "<harness dir>", "files": ["original.py", "improved.py"]}, ...]
Prints one JSON object per line: {"id", "code", "out"}.

Each job runs with the harness directory as the working directory, so local stub packages resolve
exactly as they do for pytest. Every snippet is a module called `original` / `improved`, which is
why they cannot all go into a single mypy invocation; one process still saves the interpreter and
mypy start-up for each of them.
"""
from __future__ import annotations

import json
import os
import sys

from mypy import api


def main() -> int:
    jobs_file, config, cache_dir = sys.argv[1], sys.argv[2], sys.argv[3]
    with open(jobs_file, encoding="utf-8") as fh:
        jobs = json.load(fh)
    for job in jobs:
        os.chdir(job["cwd"])
        try:
            out, err, code = api.run(
                ["--config-file", config, "--cache-dir", cache_dir, "--no-error-summary", *job["files"]]
            )
        except SystemExit as exc:  # mypy can exit on usage errors
            out, err, code = "", f"mypy exited: {exc}", 2
        except Exception as exc:  # noqa: BLE001 - report, never take the batch down
            out, err, code = "", f"mypy crashed: {exc!r}", 2
        sys.stdout.write(json.dumps({"id": job["id"], "code": code, "out": (out + err).strip()}) + "\n")
        sys.stdout.flush()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
