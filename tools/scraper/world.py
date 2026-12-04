"""Start the scraper tools: `python tools/scraper/world.py --help`.

A plain script, so nothing has to be installed and it works from any folder.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from compforge_scraper.cli import main  # noqa: E402  (the path is set up just above)

if __name__ == "__main__":
    raise SystemExit(main())
