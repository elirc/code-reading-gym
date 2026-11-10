import sys
from pathlib import Path

# Make `from crg import load_target, TARGET` work from any harness directory.
sys.path.insert(0, str(Path(__file__).parent))
