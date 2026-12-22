"""Generate the AYVO website: every page type in all 13 languages from shared templates.

    python3 -I -B pages.py <apps/marketing/site>

Templates live in `web/` (context, chrome, blocks, one module per page type, build); texts in
`pages_<lang>.py` with the keys of `pages_en.py`; approved existing blocks (collections, deliveries,
consent) come from `sections.py`, `sections_texts.py` and `chrome_legacy.json`. A design change is made
once in a template and reaches every language. The build stops on a missing or untranslated text.
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from web.build import build  # noqa: E402

if __name__ == "__main__":
    build(sys.argv[1])
