"""Shared loader for Python harnesses. See docs/authoring.md."""
from __future__ import annotations

import importlib.util
import os
import sys
from pathlib import Path
from types import ModuleType

TARGET = os.environ.get("CRG_TARGET", "original")
if TARGET not in ("original", "improved"):
    raise RuntimeError(f"CRG_TARGET must be 'original' or 'improved', got {TARGET!r}")


def load_target(harness_dir: str | os.PathLike[str] | None = None, name: str | None = None) -> ModuleType:
    """Import original.py or improved.py from the harness directory (default: cwd)."""
    base = Path(harness_dir) if harness_dir else Path.cwd()
    target = name or TARGET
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
