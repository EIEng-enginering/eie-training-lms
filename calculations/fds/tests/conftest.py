import sys
from pathlib import Path

# Make the eie_fds package importable regardless of the pytest invocation cwd.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
