"""The shared context of every page: the current language, its texts, addresses and the data files.

`cur.lang` and `T` always refer to the language being built (`set_lang`); every template module reads
them at call time, so one template serves all 13 languages.
"""

import html
import importlib
import json
import os
import re
import sys
from types import SimpleNamespace

I18N = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, I18N)

from pages_en import SECTORS  # noqa: E402
from pages_en import T as T_EN  # noqa: E402
from sections import sections as hotel_sections  # noqa: E402,F401
with open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "os_visual.json"), encoding="utf-8") as _f:
    OS_VISUAL = json.load(_f)
from sections_texts import T as SECTION_T  # noqa: E402,F401
from translations import CODES, NAMES, OG_LOCALE, PATHS  # noqa: E402,F401

ORIGIN = "https://ayvo.co"
# Where the visuals are checked: a slot without its file is not rendered (no empty areas).
SITE_DIR = os.path.join(os.path.dirname(I18N), "site")
ORDER = ["en", "cs", "de", "fr", "es", "it", "pl", "nl", "sv", "da", "nb", "pt", "fi"]


def _load(name: str):
    with open(os.path.join(I18N, name), encoding="utf-8") as f:
        return json.load(f)


VISUALS = {v["id"]: v for v in _load("visuals.json")["images"]}
# Approved, already translated chrome of the live site (consent banner, skip link, footer legal line).
CHROME = _load("chrome_legacy.json")
# One module of texts per language with the keys of pages_en.py (a missing one fails the build).
TEXTS = {"en": T_EN, **{lang: importlib.import_module(f"pages_{lang}").T for lang in ORDER[1:]}}

cur = SimpleNamespace(lang="en")


class _Texts:
    """The texts of the language being built (a view, never a copy)."""

    def __getitem__(self, key: str) -> str:
        return TEXTS[cur.lang][key]

    def __contains__(self, key: str) -> bool:
        return key in TEXTS[cur.lang]


T = _Texts()


def set_lang(lang: str) -> None:
    cur.lang = lang


e = lambda s: html.escape(s, quote=False)  # noqa: E731
a = lambda s: html.escape(s, quote=True)  # noqa: E731
t = lambda k: e(T[k])  # noqa: E731

SECTOR_KEY = {s: s for s in SECTORS}
PAGES = SECTORS + ["how-it-works", "technology", "for-groups", "innovation", "contact"]


def url(slug: str, lang: str = "") -> str:
    """The page's address in a language: EN at the root, the others under their prefix (/cz/ …)."""
    base = PATHS[lang or cur.lang]
    return base if slug == "home" else f"{base}{slug}/"


LOCAL = re.compile(r'href="/(hospitality|care|workplace|active|education|health|how-it-works|technology|for-groups|innovation|contact)/')


def localise_links(body: str) -> str:
    """Root links of the page body → the same pages in the current language."""
    return LOCAL.sub(lambda m: f'href="{PATHS[cur.lang]}{m.group(1)}/', body) if cur.lang != "en" else body
