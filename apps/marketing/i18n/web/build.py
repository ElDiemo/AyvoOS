"""Build every page in every language, the sitemap, and the translation check (no silent fallback)."""

import os

from .contact import contact_page, result_page
from .context import ORDER, PATHS, SECTORS, T_EN, TEXTS, _load, re, set_lang
from .context import *  # noqa: F401,F403 (url, ORIGIN, PAGES for the sitemap)
from .cross import groups_page, how_page, innovation_page
from .technology import tech_page
from .privacy import privacy_page
from .home import home
from .segments import sector_page

# Every page type of one language: output path (relative to the language prefix) → template.
TEMPLATES = {
    "index.html": home,
    **{f"{s}/index.html": (lambda s=s: sector_page(s)) for s in SECTORS},
    "how-it-works/index.html": how_page,
    "technology/index.html": tech_page,
    "for-groups/index.html": groups_page,
    "innovation/index.html": innovation_page,
    "contact/index.html": contact_page,
    "privacy/index.html": privacy_page,
    "contact/thanks/index.html": lambda: result_page(True),
    "contact/error/index.html": lambda: result_page(False),
}


def sitemap() -> str:
    """Every page in every language, each with all its alternates and x-default."""
    out = []
    for slug in ["home"] + PAGES:
        alts = "".join(
            f'\n    <xhtml:link rel="alternate" hreflang="{l}" href="{ORIGIN}{url(slug, l)}" />' for l in ORDER
        ) + f'\n    <xhtml:link rel="alternate" hreflang="x-default" href="{ORIGIN}{url(slug, "en")}" />'
        for l in ORDER:
            out.append(f"  <url>\n    <loc>{ORIGIN}{url(slug, l)}</loc>{alts}\n  </url>")
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" '
        'xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' + "\n".join(out) + "\n</urlset>\n"
    )


def check_texts() -> None:
    """No silent fallback: every language has every EN key, nothing empty, the same placeholders,
    and nothing left in English except brand names and identical international words."""
    keep = set(_load("pages_keep.json"))
    problems = []
    for l in ORDER[1:]:
        tl = TEXTS[l]
        for k, v in T_EN.items():
            if k not in tl:
                problems.append(f"{l}: missing {k}")
            elif not str(tl[k]).strip():
                problems.append(f"{l}: empty {k}")
            elif set(re.findall(r"{\w+}", v)) != set(re.findall(r"{\w+}", tl[k])):
                problems.append(f"{l}: placeholders differ in {k}")
            elif tl[k] == v and k not in keep and f"{l}:{k}" not in keep:
                problems.append(f"{l}: untranslated {k}")
            elif k.endswith("_title") and " – " not in tl[k]:
                problems.append(f"{l}: {k} needs ' – ' (title format)")
        for k in tl:
            if k not in T_EN:
                problems.append(f"{l}: extra key {k}")
    if problems:
        raise SystemExit("Translation check failed:\n" + "\n".join(problems[:60]) + f"\n({len(problems)} problems)")


def build(site: str) -> None:
    check_texts()
    for lang in ORDER:
        set_lang(lang)
        prefix = PATHS[lang].strip("/")
        for rel, template in TEMPLATES.items():
            path = os.path.join(site, prefix, rel)
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "w", encoding="utf-8") as f:
                f.write(template())
        print("wrote", lang, len(TEMPLATES), "pages")
    set_lang("en")
    with open(os.path.join(site, "sitemap.xml"), "w", encoding="utf-8") as f:
        f.write(sitemap())
    print("wrote sitemap.xml")
