"""Shared loader for Python harnesses. See docs/authoring.md.

Sabotage mode: with CRG_SABOTAGE=1 the loader hands the test a "blackhole" instead of the snippet.
A harness that really exercises the extracted file must then FAIL; one that still passes never
depended on the published code (pasted copy, label cheat, zero assertions). The runner does one
sabotage run per harness and rejects harnesses that stay green. Never read CRG_SABOTAGE in a test.
"""
from __future__ import annotations

import importlib.util
import os
import sys
from pathlib import Path
from types import ModuleType

TARGET = os.environ.get("CRG_TARGET", "original")
if TARGET not in ("original", "improved"):
    raise RuntimeError(f"CRG_TARGET must be 'original' or 'improved', got {TARGET!r}")

SABOTAGE = os.environ.get("CRG_SABOTAGE") == "1"


class _Blackhole:
    """Every attribute exists, every call returns another blackhole, nothing compares equal."""

    def __getattr__(self, name: str) -> "_Blackhole":
        if name.startswith("__") and name.endswith("__"):
            raise AttributeError(name)
        return _Blackhole()

    def __call__(self, *args: object, **kwargs: object) -> "_Blackhole":
        return _Blackhole()

    def __eq__(self, other: object) -> bool:
        return False

    def __ne__(self, other: object) -> bool:
        return True

    def __bool__(self) -> bool:
        return False

    def __repr__(self) -> str:
        return "<crg sabotage blackhole>"

    __hash__ = object.__hash__


def load_target(harness_dir: str | os.PathLike[str] | None = None, name: str | None = None) -> ModuleType:
    """Import original.py or improved.py from the harness directory (default: cwd).

    `name="original"` always loads the original, whatever CRG_TARGET says: characterization tests use
    it to take their expected values from the original implementation.
    """
    if SABOTAGE:
        return _Blackhole()  # type: ignore[return-value]
    base = Path(harness_dir) if harness_dir else Path.cwd()
    target = name or TARGET
    if target not in ("original", "improved"):
        raise ValueError(f"load_target(name=...) must be 'original' or 'improved', got {target!r}")
    path = base / f"{target}.py"
    if not path.exists():
        raise FileNotFoundError(f"{path} not found. Run the extract step (npm run verify) first.")
    if str(base) not in sys.path:
        sys.path.insert(0, str(base))
    mod_name = f"crg_{target}_{base.name.replace('-', '_')}"
    spec = importlib.util.spec_from_file_location(mod_name, path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules[mod_name] = module
    spec.loader.exec_module(module)
    return module
