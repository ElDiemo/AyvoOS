"""Generate the 10 new language pages of the AYVO marketing site and wire 13 languages everywhere.

Usage: python3 generate.py <apps/marketing/site>
- <lang>/index.html for fr es it pl nl sv da nb(/no/) pt fi, from the English page;
- on all 13 pages: the hreflang block, the header language menu (<details>, no JavaScript needed),
  the footer language list;
- sitemap.xml with all 13 pages and their alternates.
"""

import html
import os
import re
import sys

sys.path.insert(0, os.path.dirname(__file__))
from translations import CODES, EN, NAMES, OG_LOCALE, PATHS, T  # noqa: E402

SITE = sys.argv[1]
ORIGIN = "https://ayvo.co"
ORDER = ["en", "cs", "de", "fr", "es", "it", "pl", "nl", "sv", "da", "nb", "pt", "fi"]
FILE = {l: ("index.html" if PATHS[l] == "/" else PATHS[l].strip("/") + "/index.html") for l in ORDER}


def flex(s: str) -> str:
    """A regex for a source string as it may appear in the formatted HTML."""
    parts = [re.escape(html.escape(w, quote=False)) for w in s.split()]
    return r"\s+".join(parts)


def translate(page: str, lang: str) -> str:
    pairs = sorted(zip(EN, T[lang]), key=lambda p: -len(p[0]))
    for en, tr in pairs:
        text = html.escape(tr, quote=False)
        attr = html.escape(tr, quote=True)
        # A whole text node, or a whole attribute value.
        page = re.sub(r"(>\s*)" + flex(en) + r"(\s*<)", lambda m: m.group(1) + text + m.group(2), page)
        page = re.sub(r'(="\s*)' + flex(en) + r'(\s*")', lambda m: m.group(1) + attr + m.group(2), page)
    return page


def hreflang_block() -> str:
    lines = [f'    <link rel="alternate" hreflang="{l}" href="{ORIGIN}{PATHS[l]}" />' for l in ORDER]
    lines.append(f'    <link rel="alternate" hreflang="x-default" href="{ORIGIN}/" />')
    return "\n".join(lines) + "\n"


def link(l: str, current: str, label: str) -> str:
    cur = ' aria-current="page"' if l == current else ""
    return (
        f'<a href="{PATHS[l]}" hreflang="{l}" lang="{l}" class="ayvo-lang" data-lang{cur}>{label}</a>'
    )


def header_menu(current: str, aria: str) -> str:
    items = "\n".join(
        f"            {link(l, current, f'{CODES[l]} · {NAMES[l]}')}" for l in ORDER
    )
    return f"""<details class="ayvo-langmenu" data-langmenu>
          <summary class="ayvo-langmenu-btn" aria-label="{html.escape(aria)}: {NAMES[current]}">
            {CODES[current]}<svg class="ayvo-langmenu-chevron" aria-hidden="true" viewBox="0 0 10 6"><path d="M0 0h10L5 6z" /></svg>
          </summary>
          <nav class="ayvo-langmenu-list" aria-label="{html.escape(aria)}">
{items}
          </nav>
        </details>"""


def footer_list(current: str, aria: str) -> str:
    sep = '<span class="ayvo-lang-sep" aria-hidden="true">|</span>'
    items = sep.join(link(l, current, CODES[l]) for l in ORDER)
    return f'<nav class="ayvo-langs ayvo-langs-all" aria-label="{html.escape(aria)}">{items}</nav>'


def wire(page: str, lang: str) -> str:
    # hreflang alternates
    page = re.sub(
        r'(    <link rel="alternate" hreflang="[^"]+" href="[^"]+" />\n)+', hreflang_block(), page, count=1
    )
    aria = re.search(r'<nav class="ayvo-langs(?: ayvo-langs-all)?" aria-label="([^"]+)">', page)
    aria = html.unescape(aria.group(1)) if aria else "Language"
    navs = list(re.finditer(r'<nav class="ayvo-langs" aria-label="[^"]+">.*?</nav>', page, flags=re.S))
    if len(navs) != 2:
        # Already wired (a later run): the header menu and the footer list are rebuilt in place.
        menus = list(re.finditer(r'<details class="ayvo-langmenu" data-langmenu>.*?</details>', page, flags=re.S))
        footers = list(re.finditer(r'<nav class="ayvo-langs ayvo-langs-all" aria-label="[^"]+">.*?</nav>', page, flags=re.S))
        assert len(menus) == 1 and len(footers) == 1, (lang, len(navs), len(menus), len(footers))
        navs = [menus[0], footers[0]]
    header, footer = navs
    page = page[: footer.start()] + footer_list(lang, aria) + page[footer.end() :]
    page = page[: header.start()] + header_menu(lang, aria) + page[header.end() :]
    return page


def new_page(en_page: str, lang: str) -> str:
    page = translate(en_page, lang)
    page = page.replace('<html lang="en">', f'<html lang="{lang}">', 1)
    page = page.replace(
        f'<link rel="canonical" href="{ORIGIN}/" />',
        f'<link rel="canonical" href="{ORIGIN}{PATHS[lang]}" />',
        1,
    )
    page = page.replace('content="en_GB"', f'content="{OG_LOCALE[lang]}"', 1)
    page = page.replace('<a class="ayvo-brand" href="/">', f'<a class="ayvo-brand" href="{PATHS[lang]}">')
    page = page.replace(
        f'<meta property="og:url" content="{ORIGIN}/" />',
        f'<meta property="og:url" content="{ORIGIN}{PATHS[lang]}" />',
        1,
    )
    return page


def sitemap() -> str:
    alts = "\n".join(
        f'    <xhtml:link rel="alternate" hreflang="{l}" href="{ORIGIN}{PATHS[l]}" />' for l in ORDER
    )
    alts += f'\n    <xhtml:link rel="alternate" hreflang="x-default" href="{ORIGIN}/" />'
    urls = "\n".join(f"  <url>\n    <loc>{ORIGIN}{PATHS[l]}</loc>\n{alts}\n  </url>" for l in ORDER)
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" '
        'xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' + urls + "\n</urlset>\n"
    )


en_source = open(os.path.join(SITE, "index.html"), encoding="utf-8").read()
for lang in ORDER:
    path = os.path.join(SITE, FILE[lang])
    if lang in T:
        page = new_page(en_source, lang)
        os.makedirs(os.path.dirname(path), exist_ok=True)
    else:
        page = open(path, encoding="utf-8").read()
    page = wire(page, lang)
    open(path, "w", encoding="utf-8").write(page)
    print("wrote", FILE[lang])

# Untranslated English left in a new page is an error (except names and the legal entity).
KEEP = {"AYVO", "EN", "CZ", "DE", "website", "REvolaris, s.r.o."}
for lang in T:
    page = open(os.path.join(SITE, FILE[lang]), encoding="utf-8").read()
    left = [en for en in EN if en not in KEEP and re.search(r">\s*" + flex(en) + r"\s*<", page)]
    # Strings identical in both languages (e.g. "Details", "Pilot", "Illustration") are fine.
    left = [en for en in left if en not in T[lang]]
    assert not left, (lang, left)

open(os.path.join(SITE, "sitemap.xml"), "w", encoding="utf-8").write(sitemap())
print("wrote sitemap.xml")
