"""Tests of the kit maker. They draw their own small kit set (made_up.py): no picture of the game is in the repository."""

import unittest

try:
    import PIL  # noqa: F401
except ImportError as error:  # pragma: no cover - only on a machine without Pillow
    raise unittest.SkipTest("the kit maker needs Pillow (python -m pip install Pillow)") from error
