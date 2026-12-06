"""Start the kit maker: `python tools/kits/kits.py --help`.

A plain script, so nothing of CompForge has to be installed and it works from any folder.
It needs Pillow (`python -m pip install Pillow`).
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

try:
    import PIL  # noqa: F401  (only to say so in a sentence when it is missing)
except ImportError:
    print("kits: the kit maker needs Pillow, the Python image library. Install it with: python -m pip install Pillow", file=sys.stderr)
    raise SystemExit(1) from None

from compforge_kits.cli import main  # noqa: E402  (the path is set up just above)

if __name__ == "__main__":
    raise SystemExit(main())
