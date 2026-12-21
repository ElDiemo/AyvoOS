"""Generate the expanded AYVO website (approved brief, docs/website-handoff, 2026-12-21).

DESIGN PROPOSAL for the owner's review: every page in English from the central texts
(pages_en.py); the other languages keep their current homepage until the design is approved and
the final implementation translates the same keys. Usage:

    python3 -I -B pages.py <apps/marketing/site>

Writes: index.html (home) and <slug>/index.html for the seven sectors, How it works, Technology,
For Groups, Innovation & Partnerships and Contact; the sitemap. Collections and European
deliveries come from sections.py (the approved blocks, the verified delivery list).
"""

import html
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import importlib  # noqa: E402
import re  # noqa: E402

from pages_en import SECTORS  # noqa: E402
from pages_en import T as T_EN  # noqa: E402
from sections import sections as hotel_sections  # noqa: E402
from sections_texts import T as SECTION_T  # noqa: E402
from translations import CODES, NAMES, OG_LOCALE, PATHS  # noqa: E402

ORIGIN = "https://ayvo.co"
import json as _json

VISUALS = {v["id"]: v for v in _json.load(open(os.path.join(os.path.dirname(__file__), "visuals.json"), encoding="utf-8"))["images"]}
SITE_DIR = os.path.join(os.path.dirname(__file__), "..", "site")
ORDER = ["en", "cs", "de", "fr", "es", "it", "pl", "nl", "sv", "da", "nb", "pt", "fi"]
# Approved, already translated chrome of the live site (consent banner, skip link, footer legal line).
CHROME = _json.load(open(os.path.join(os.path.dirname(__file__), "chrome_legacy.json"), encoding="utf-8"))
# One module of texts per language with the keys of pages_en.py (a missing one fails the build).
TEXTS = {"en": T_EN}
for _l in ORDER[1:]:
    TEXTS[_l] = importlib.import_module(f"pages_{_l}").T
LANG = "en"
T = T_EN


def set_lang(lang: str) -> None:
    global LANG, T
    LANG, T = lang, TEXTS[lang]
e = lambda s: html.escape(s, quote=False)  # noqa: E731
a = lambda s: html.escape(s, quote=True)  # noqa: E731
t = lambda k: e(T[k])  # noqa: E731

SECTOR_KEY = {
    "hospitality": "hospitality",
    "care": "care",
    "workplace": "workplace",
    "active": "active",
    "education": "education",
    "health": "health",
}
PAGES = SECTORS + ["how-it-works", "technology", "for-groups", "innovation", "contact"]


def url(slug: str, lang: str = "") -> str:
    """The page's address in a language: EN at the root, the others under their prefix (/cz/ …)."""
    base = PATHS[lang or LANG]
    return base if slug == "home" else f"{base}{slug}/"


LOCAL = re.compile(r'href="/(hospitality|care|workplace|active|education|health|how-it-works|technology|for-groups|innovation|contact)/')


def localise_links(body: str) -> str:
    """Root links of the page body → the same pages in the current language."""
    return LOCAL.sub(lambda m: f'href="{PATHS[LANG]}{m.group(1)}/', body) if LANG != "en" else body


def arrow() -> str:
    return '<span class="ayvo-arrow" aria-hidden="true">→</span>'


# ------------------------------------------------------------------ chrome
def consent() -> str:
    return CHROME[LANG]["consent"]


def solutions_menu(current: str) -> str:
    items = []
    for s in SECTORS:
        k = SECTOR_KEY[s]
        cur = ' aria-current="page"' if s == current else ""
        cls = "ayvo-sol-item ayvo-sol-lead" if s == "hospitality" else "ayvo-sol-item"
        tag = f'<span class="ayvo-tag ayvo-tag-gold">{t("priority")}</span>' if s == "hospitality" else ""
        items.append(
            f'<a class="{cls}" href="{url(s)}"{cur}><strong>{t("s_" + k)}</strong>'
            f'<small>{t("s_" + k + "_sub")}</small>{tag}</a>'
        )
    return "".join(items)


def nav_links(current: str) -> str:
    links = [("how-it-works", "how"), ("technology", "technology"), ("for-groups", "groups"),
             ("innovation", "innovation")]
    out = []
    for slug, key in links:
        cur = ' aria-current="page"' if slug == current else ""
        out.append(f'<a class="ayvo-nav-link" href="{url(slug)}"{cur}>{t(key)}</a>')
    return "".join(out)


def lang_menu(slug: str) -> str:
    """The language menu: every language links the SAME page."""
    items = "".join(
        f'<a href="{url(slug, l)}" hreflang="{l}" lang="{l}" class="ayvo-lang" data-lang'
        f'{" aria-current=\"page\"" if l == LANG else ""}>{CODES[l]} · {NAMES[l]}</a>'
        for l in ORDER
    )
    aria = a(CHROME[LANG]["lang_aria"])
    return f"""<details class="ayvo-langmenu" data-langmenu>
          <summary class="ayvo-langmenu-btn" aria-label="{aria}: {a(NAMES[LANG])}">{CODES[LANG]}<svg class="ayvo-langmenu-chevron" aria-hidden="true" viewBox="0 0 10 6"><path d="M0 0h10L5 6z" /></svg></summary>
          <nav class="ayvo-langmenu-list" aria-label="{aria}">{items}</nav>
        </details>"""


def header(current: str) -> str:
    sol_cur = " ayvo-nav-current" if current in SECTORS else ""
    contact_cur = ' aria-current="page"' if current == "contact" else ""
    return f"""<header class="ayvo-header">
      <div class="ayvo-wrap ayvo-header-row">
        <a class="ayvo-brand" href="{url('home')}"><img class="ayvo-wordmark" src="/assets/img/ayvo-wordmark.svg" alt="AYVO" width="3386" height="985" /></a>
        <nav class="ayvo-nav" aria-label="{t('nav_aria')}">
          <details class="ayvo-nav-sol{sol_cur}" data-navmenu>
            <summary class="ayvo-nav-link">{t('solutions')}<svg class="ayvo-langmenu-chevron" aria-hidden="true" viewBox="0 0 10 6"><path d="M0 0h10L5 6z" /></svg></summary>
            <div class="ayvo-solmenu">{solutions_menu(current)}</div>
          </details>
          {nav_links(current)}
          <a class="ayvo-nav-cta" href="{url('contact')}"{contact_cur}>{t('contact')}</a>
        </nav>
        <div class="ayvo-header-tools">
          {lang_menu(current)}
          <details class="ayvo-mnav" data-navmenu>
            <summary class="ayvo-mnav-btn" aria-label="{t('menu')}"><span class="ayvo-burger" aria-hidden="true"></span><span class="ayvo-mnav-label">{t('menu')}</span></summary>
            <nav class="ayvo-mnav-panel" aria-label="{t('nav_aria')}">
              <p class="ayvo-mnav-k">{t('solutions')}</p>
              <div class="ayvo-mnav-sol">{solutions_menu(current)}</div>
              <div class="ayvo-mnav-links">{nav_links(current)}<a class="ayvo-nav-link" href="{url('contact')}"{contact_cur}>{t('contact')}</a></div>
            </nav>
          </details>
        </div>
      </div>
    </header>
    <p class="ayvo-proto">{t('proto_badge')}</p>"""


def footer(slug: str) -> str:
    sectors = "".join(f'<li><a href="{url(s)}">{t("s_" + SECTOR_KEY[s])}</a></li>' for s in SECTORS)
    company = "".join(
        f'<li><a href="{url(s)}">{t(k)}</a></li>'
        for s, k in [("how-it-works", "how"), ("technology", "technology"), ("for-groups", "groups"),
                     ("innovation", "innovation"), ("contact", "contact")]
    )
    sep = '<span class="ayvo-lang-sep" aria-hidden="true">|</span>'
    langs = sep.join(
        f'<a href="{url(slug, l)}" hreflang="{l}" lang="{l}" class="ayvo-lang" data-lang'
        f'{" aria-current=\"page\"" if l == LANG else ""}>{CODES[l]}</a>'
        for l in ORDER
    )
    return f"""<footer class="ayvo-footer ayvo-footer-x">
      <div class="ayvo-wrap">
        <div class="ayvo-footer-grid">
          <div class="ayvo-footer-brand">
            <img class="ayvo-wordmark ayvo-wordmark-footer" src="/assets/img/ayvo-wordmark.svg" alt="AYVO" width="3386" height="985" />
            <p class="ayvo-footer-slogan">{t('slogan')}</p>
            <p class="ayvo-muted">{t('footer_tagline')}</p>
          </div>
          <nav aria-label="{t('solutions')}"><p class="ayvo-footer-k">{t('solutions')}</p><ul class="ayvo-footer-list">{sectors}</ul></nav>
          <nav aria-label="AYVO"><p class="ayvo-footer-k">AYVO</p><ul class="ayvo-footer-list">{company}</ul></nav>
        </div>
        <div class="ayvo-footer-row">
          <div class="ayvo-muted">© <span data-year>2026</span> AYVO®</div>
          <nav class="ayvo-langs ayvo-langs-all" aria-label="{a(CHROME[LANG]['lang_aria'])}">{langs}</nav>
        </div>
        <div class="ayvo-legal">{CHROME[LANG]['legal']}</div>
        <button type="button" class="ayvo-consent-open" data-consent-open hidden>{e(CHROME[LANG]['settings'])}</button>
      </div>
    </footer>"""


def page(slug: str, title: str, desc: str, body: str, preload_hero: bool = False) -> str:
    canonical = ORIGIN + url(slug)
    alternates = "\n".join(
        f'    <link rel="alternate" hreflang="{l}" href="{ORIGIN}{url(slug, l)}" />' for l in ORDER
    ) + f'\n    <link rel="alternate" hreflang="x-default" href="{ORIGIN}{url(slug, "en")}" />'
    body = localise_links(body)
    preload = (
        """
    <link rel="preload" as="image" href="/assets/img/ayvo-hero-scene.webp" type="image/webp" media="(min-width: 861px)" fetchpriority="high" />
    <link rel="preload" as="image" href="/assets/img/ayvo-hero-scene-mobile.webp" type="image/webp" media="(max-width: 860px)" fetchpriority="high" />"""
        if preload_hero
        else ""
    )
    return f"""<!doctype html>
<html lang="{LANG}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <title>{e(title)}</title>
    <meta name="description" content="{a(desc)}" />
    <link rel="canonical" href="{canonical}" />
{alternates}
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="AYVO" />
    <meta property="og:locale" content="{ {'en': 'en_GB', 'cs': 'cs_CZ', 'de': 'de_DE'}.get(LANG) or OG_LOCALE[LANG]}" />
    <meta property="og:title" content="{a(title)}" />
    <meta property="og:description" content="{a(desc)}" />
    <meta property="og:url" content="{canonical}" />
    <meta property="og:image" content="{ORIGIN}/assets/img/ayvo-bottles.png" />
    <link rel="icon" href="/assets/icons/ayvo-32.png" sizes="32x32" type="image/png" />
    <link rel="icon" href="/assets/icons/ayvo-192.png" sizes="192x192" type="image/png" />
    <link rel="apple-touch-icon" href="/assets/icons/ayvo-180.png" />
    <link rel="stylesheet" href="/assets/site.css" />{preload}
    <script src="/assets/site.js" defer></script>
    <script src="/assets/consent.js" defer></script>
  </head>
  <body class="ayvo-x">
    <a class="ayvo-skip" href="#content">{e(CHROME[LANG]['skip'])}</a>
    {consent()}
    {header(slug)}
    <main id="content">
{body}
    </main>
    {footer(slug)}
  </body>
</html>
"""


# ------------------------------------------------------------------ building blocks
def subhero(kicker: str, h1a: str, h1b: str, lead: str, cta: str = "", tag: str = "") -> str:
    tag_html = f'<span class="ayvo-tag ayvo-tag-onDark">{tag}</span>' if tag else ""
    return f"""      <section id="top" class="ayvo-subhero">
        <div class="ayvo-wrap ayvo-subhero-in">
          <p class="ayvo-subhero-k">{kicker}{tag_html}</p>
          <h1 class="ayvo-display ayvo-subhero-h1 ayvo-wordwrap"><span>{h1a}</span> <span class="ayvo-display-gold">{h1b}</span></h1>
          <p class="ayvo-subhero-lead">{lead}</p>
          {cta}
        </div>
      </section>"""


def head2(kicker: str, h2: str, lead: str = "", dark: bool = False) -> str:
    lead_html = f'<p class="ayvo-lead ayvo-p ayvo-muted">{lead}</p>' if lead else ""
    return f"""<p class="ayvo-eyebrow">{kicker}</p>
          <h2 class="ayvo-display ayvo-display-sm ayvo-wordwrap">{h2}</h2>
          {lead_html}"""


def cards(items: list[tuple[str, str]], cols: int = 2, numbered: bool = False) -> str:
    out = []
    for i, (h, p) in enumerate(items, 1):
        num = f'<span class="ayvo-num">{i:02d}</span>' if numbered else ""
        out.append(f'<div class="ayvo-xcard">{num}<h3 class="ayvo-xcard-h">{h}</h3><p class="ayvo-p ayvo-muted">{p}</p></div>')
    return f'<div class="ayvo-xgrid ayvo-xgrid-{cols}">{"".join(out)}</div>'


def checklist(items: list[str]) -> str:
    return '<ul class="ayvo-check">' + "".join(f"<li>{x}</li>" for x in items) + "</ul>"


def loop(steps: list[tuple[str, str]]) -> str:
    lis = "".join(
        f'<li class="ayvo-loop-step"><span class="ayvo-loop-n">{i:02d}</span><h3 class="ayvo-loop-h">{h}</h3><p class="ayvo-p ayvo-muted">{p}</p></li>'
        for i, (h, p) in enumerate(steps, 1)
    )
    return f'<ol class="ayvo-loop ayvo-loop-{len(steps)}">{lis}</ol>'


def cta_btns(primary: tuple[str, str], secondary: tuple[str, str] | None = None, dark: bool = False) -> str:
    sec = ""
    if secondary:
        cls = "ayvo-btn ayvo-btn-ghost" if dark else "ayvo-btn secondary"
        sec = f'<a class="{cls}" href="{secondary[1]}">{secondary[0]}</a>'
    cls = "ayvo-btn ayvo-btn-gold" if dark else "ayvo-btn primary"
    return f'<div class="ayvo-cta"><a class="{cls}" href="{primary[1]}">{primary[0]}{arrow()}</a>{sec}</div>'


def sector_cards(exclude: str = "") -> str:
    out = []
    n = 0
    for s in SECTORS[1:]:
        k = SECTOR_KEY[s]
        if s == exclude:
            continue
        n += 1
        out.append(
            f'<a class="ayvo-sector" href="{url(s)}"><span class="ayvo-sector-k">{t("s_" + k + "_sub")}</span>'
            f'<h3 class="ayvo-sector-h">{t("s_" + k)}</h3><p class="ayvo-sector-p">{t("c_" + k)}</p>'
            f'<span class="ayvo-sector-go">{t("explore")}{arrow()}</span></a>'
        )
    four = " ayvo-sectors-4" if len(out) == 4 else ""
    return f'<div class="ayvo-sectors{four}">{"".join(out)}</div>'


def section(id_: str, inner: str, cls: str = "") -> str:
    return f"""      <section id="{id_}" class="ayvo-section {cls}">
        <div class="ayvo-wrap">
          {inner}
        </div>
      </section>"""


def pilot_block(h: str, p: str, mail_subject: str, dark: bool = True, cta: str = "") -> str:
    return f"""      <section id="pilot" class="ayvo-section ayvo-pilotband">
        <div class="ayvo-wrap ayvo-pilot-in">
          <div>
            <p class="ayvo-eyebrow ayvo-eyebrow-light">{t('sec_pilot')}</p>
            <h2 class="ayvo-display ayvo-display-sm ayvo-wordwrap">{h}</h2>
            <p class="ayvo-p">{p}</p>
          </div>
          <div class="ayvo-pilot-actions">
            {cta_btns((cta or t('cta_segment'), '/contact/?area=' + mail_subject), None, dark=True)}
          </div>
        </div>
      </section>"""



# The one circular process (owner 2026-12-21: the same presentation on every page).
PROCESS = [("proc_1h", "proc_1p"), ("proc_2h", "proc_2p"), ("proc_3h", "proc_3p"), ("proc_4h", "proc_4p"), ("proc_5h", "proc_5p")]


def unified_loop(name: str = "", lines: list[str] | None = None) -> str:
    steps = loop([(t(h), t(p)) for h, p in PROCESS])
    extra = ""
    if lines:
        lis = "".join(f"<li>{x}</li>" for x in lines)
        extra = f'<div class="ayvo-loop-in"><p class="ayvo-eyebrow">{e(T["loop_in"].format(name=name))}</p><ul class="ayvo-check">{lis}</ul></div>'
    return f'{steps}{extra}<p><a class="ayvo-textlink ayvo-textlink-dark" href="/how-it-works/">{t("loop_more")}{arrow()}</a></p>'


# Thin-line motifs, one per segment (the same gold, no own colours).
ICONS = {
    "hospitality": '<path d="M6 30V14h28v16M6 22h28M12 14v-4h8v4"/><path d="M4 30h32"/>',
    "care": '<path d="M20 31s-11-6.5-11-14a6 6 0 0 1 11-3.3A6 6 0 0 1 31 17c0 7.5-11 14-11 14z"/>',
    "workplace": '<path d="M8 33V7h16v26M24 15h8v18M12 12h3M17 12h3M12 18h3M17 18h3M12 24h3M17 24h3M4 33h32"/>',
    "active": '<path d="M6 24c4-4 8-4 12 0s8 4 12 0M6 30c4-4 8-4 12 0s8 4 12 0M20 6c3 4 5 7 5 10a5 5 0 0 1-10 0c0-3 2-6 5-10z"/>',
    "education": '<path d="M4 15l16-7 16 7-16 7-16-7z"/><path d="M10 18v8c3 3 17 3 20 0v-8M34 15v9"/>',
    "health": '<circle cx="20" cy="20" r="13"/><path d="M14 20h12M20 14v12" stroke-dasharray="2 3"/>',
}


def icon(slug: str, cls: str = "ayvo-icon") -> str:
    return f'<svg class="{cls}" viewBox="0 0 40 40" aria-hidden="true">{ICONS[slug]}</svg>'


def img_slot(key: str, ref: str, ratio: str = "wide", slug: str = "") -> str:
    """A reserved photo area (design proposal): what the photo shows and its asset ID."""
    mark = icon(slug, "ayvo-imgslot-icon") if slug else ""
    return f"""<figure class="ayvo-imgslot ayvo-imgslot-{ratio}" role="img" aria-label="{a(T['img_slot'] + ': ' + T[key])}">
            {mark}<figcaption><span class="ayvo-imgslot-ref">{e(T['img_slot'])} · {ref}</span><span>{t(key)}</span></figcaption>
          </figure>"""

def visual(vid: str, fallback: str = "", cls: str = "") -> str:
    """A delivered visualisation (labelled), else the fallback (a real photo or the reserved area)."""
    v = VISUALS[vid]
    if not os.path.exists(os.path.join(SITE_DIR, v["file"])):
        return fallback
    mobile = os.path.exists(os.path.join(SITE_DIR, v["mobile"]))
    srcset = f' srcset="/{v["mobile"]} {v["width"] // 2}w, /{v["file"]} {v["width"]}w" sizes="(max-width: 860px) 100vw, 50vw"' if mobile else ""
    return f"""<figure class="ayvo-visual {cls}">
            <img src="/{v['file']}"{srcset} width="{v['width']}" height="{v['height']}" loading="lazy" decoding="async" alt="{a(T['vis_alt_' + vid.replace('-', '_')])}" />
            <figcaption class="ayvo-visual-label">{t('vis_label')}</figcaption>
          </figure>"""


# ------------------------------------------------------------------ pages
def home() -> str:
    hero = f"""      <section id="top" class="ayvo-section ayvo-hero ayvo-hero-dark">
        <div class="ayvo-hero-stage">
          <div class="ayvo-hero-products">
            <img class="ayvo-hero-visual" src="/assets/img/ayvo-hero-products.webp" width="478" height="612" fetchpriority="high" decoding="async" alt="{a(T['hero_alt'])}" />
          </div>
        </div>
        <div class="ayvo-hero-content">
          <div class="ayvo-hero-copy">
            <p class="ayvo-hero-slogan">{t('slogan')}</p>
            <h1 class="ayvo-h1"><span class="ayvo-h1-part">{t('hero_h1a')}</span> <span class="ayvo-h1-part ayvo-h1-gold">{t('hero_h1b')}</span></h1>
            <p class="ayvo-hero-lead">{t('hero_lead')}</p>
            <div class="ayvo-cta">
              <a href="/hospitality/" class="ayvo-btn primary">{t('hero_cta1')}{arrow()}</a>
              <a href="#system" class="ayvo-btn ayvo-btn-ghost">{t('hero_cta2')}</a>
            </div>
          </div>
        </div>
      </section>"""
    # 2. The AYVO system, including the circular process
    system = section(
        "system",
        f"""<div class="ayvo-split">
            <div>{head2(t('sys_k'), t('sys_h'))}</div>
            <div><p class="ayvo-lead ayvo-p ayvo-muted">{t('sys_lead')}</p><p class="ayvo-model">{t('sys_model')}</p></div>
          </div>
          {cards([(t('sys_1k'), t('sys_1p')), (t('sys_2k'), t('sys_2p')), (t('sys_3k'), t('sys_3p'))], cols=3, numbered=True)}
          <p class="ayvo-eyebrow ayvo-mt48">{t('loop_k')}</p>
          {unified_loop()}""",
    )
    # 3. Hospitality, dominant, with the three collections
    st = SECTION_T[LANG]
    soap, gel, sh, co, lo = (e(st[k]) for k in ("soap", "gel", "shampoo", "cond", "lotion"))
    coll = "".join(
        f'<li><strong>{n}</strong><span>{items}</span></li>'
        for n, items in [
            ("Essential", f"{soap} · Hair &amp; Body Wash"),
            ("Premium", f"{soap} · {gel} · {sh} · {co}"),
            ("Signature", f"Premium + {lo} ({e(st['avail'])})"),
        ]
    )
    hosp = f"""      <section id="hospitality" class="ayvo-section ayvo-feature">
        <div class="ayvo-wrap ayvo-feature-in">
          {visual('hospitality-home', f"""<figure class="ayvo-feature-photo">
            <img src="/assets/img/ayvo-hotel-detail.webp" width="900" height="948" loading="lazy" decoding="async" alt="{a(T['hosp_photo_alt'])}" />
          </figure>""", 'ayvo-feature-photo')}
          <div class="ayvo-feature-text">
            <p class="ayvo-eyebrow ayvo-eyebrow-light">{t('hosp_k')}</p>
            <h2 class="ayvo-display ayvo-wordwrap">{t('hosp_h')}</h2>
            <p class="ayvo-p">{t('hosp_lead')}</p>
            {checklist([t('hosp_b2'), t('hosp_b3'), t('hosp_b4')])}
            <p class="ayvo-eyebrow ayvo-eyebrow-light ayvo-mt24">{t('hosp_coll_k')}</p>
            <ul class="ayvo-colls">{coll}</ul>
            {cta_btns((t('hero_cta1'), '/hospitality/'), (t('cta_hosp'), '/contact/?area=hospitality'), dark=True)}
          </div>
        </div>
      </section>"""
    # 4. Solutions: the five other segments
    solutions = section(
        "solutions",
        f"""<div class="ayvo-split">
            <div>{head2(t('sol_k'), t('sol_h'))}</div>
            <div><p class="ayvo-lead ayvo-p ayvo-muted">{t('sol_lead')}</p><span class="ayvo-tag">{t('pilot_badge')}</span></div>
          </div>
          {sector_cards()}""",
        "ayvo-bg-soft",
    )
    # 5. Product & design (an image area instead of repeating the hero bottles)
    product = section(
        "product",
        f"""<div class="ayvo-split">
            <div>{head2(t('prod_k'), t('prod_h'))}<p class="ayvo-note ayvo-muted">{t('prod_note')}</p>{visual('translucent', '', 'ayvo-visual-small')}</div>
            <div>{visual('exchange', img_slot('img_exchange', 'V5', 'wide'))}</div>
          </div>
          {cards([(t('prod_1k'), t('prod_1p')), (t('prod_2k'), t('prod_2p')), (t('prod_3k'), t('prod_3p')), (t('prod_4k'), t('prod_4p')), (t('prod_5k'), t('prod_5p'))], cols=5)}""",
        "ayvo-editorial",
    )
    # 6. Technology & impact
    ti = f"""      <section id="technology" class="ayvo-section ayvo-techband">
        <div class="ayvo-wrap">
          <div class="ayvo-split">
            <div>
              <p class="ayvo-eyebrow ayvo-eyebrow-light">{t('ti_k')}</p>
              <h2 class="ayvo-display ayvo-display-sm ayvo-wordwrap">{t('ti_h')}</h2>
              <p class="ayvo-p">{t('ti_lead')}</p>
              {cta_btns((t('tech_cta'), '/technology/'), None, dark=True)}
            </div>
            {qr_visual()}
          </div>
          <div class="ayvo-xgrid ayvo-xgrid-3 ayvo-ondark">{''.join(f'<div class="ayvo-xcard"><h3 class="ayvo-xcard-h">{t(k)}</h3><p class="ayvo-p">{t(v)}</p></div>' for k, v in [('ti_1k', 'ti_1p'), ('ti_2k', 'ti_2p'), ('ti_3k', 'ti_3p')])}</div>
        </div>
      </section>"""
    # 7. European operations, with For Groups and Innovation & Partnerships
    deliveries = hotel_sections(LANG).split('<section id="deliveries"', 1)[1]
    deliveries = deliveries.replace(' class="ayvo-section ayvo-darkband">', ' class="ayvo-section ayvo-darkband ayvo-europe">', 1)
    links = f"""<div class="ayvo-europe-links">
            <a class="ayvo-europe-link" href="/for-groups/"><strong>{t('eu_groups_h')}</strong><span>{t('eu_groups_p')}</span><span class="ayvo-sector-go">{t('groups')}{arrow()}</span></a>
            <a class="ayvo-europe-link" href="/innovation/"><strong>{t('eu_innov_h')}</strong><span>{t('eu_innov_p')}</span><span class="ayvo-sector-go">{t('innovation')}{arrow()}</span></a>
          </div>"""
    head_eu = f"""<div class="ayvo-wrap ayvo-europe-head"><p class="ayvo-eyebrow ayvo-eyebrow-light">{t('eu_k')}</p><h2 class="ayvo-display ayvo-display-sm ayvo-wordwrap">{t('eu_h')}</h2><p class="ayvo-p">{t('eu_lead')}</p></div>"""
    europe = '      <section id="europe"' + deliveries
    europe = europe.replace('<div class="ayvo-wrap ayvo-deliveries">', head_eu + '<div class="ayvo-wrap ayvo-deliveries">', 1)
    europe = europe.rstrip()
    assert europe.endswith("</section>")
    europe = europe[: -len("</section>")] + f'<div class="ayvo-wrap">{links}</div>\n      </section>'
    # 8. Contact
    contact = f"""      <section id="contact" class="ayvo-section ayvo-closing">
        <div class="ayvo-wrap ayvo-center ayvo-max760">
          <p class="ayvo-eyebrow ayvo-eyebrow-light">{t('contact_k')}</p>
          <h2 class="ayvo-display ayvo-display-sm ayvo-wordwrap">{t('contact_h')}</h2>
          <p class="ayvo-p">{t('contact_lead')}</p>
          {cta_btns((t('cta_hosp'), '/contact/?area=hospitality'), (t('cta_segment'), '/contact/'), dark=True)}
        </div>
      </section>"""
    body = "\n".join([hero, system, hosp, solutions, product, ti, europe, contact])
    return page("home", T["home_title"], T["home_desc"], body, preload_hero=True)


def qr_visual() -> str:
    """A schematic of a bottle's record (illustrative, no real data or code)."""
    rows = [(T["rec_bottle"], "AYV-B-······"), (T["rec_status"], T["rec_status_v"]),
            (T["rec_circ"], T["rec_circ_v"]), (T["rec_last"], T["rec_last_v"]), (T["rec_site"], T["rec_site_v"])]
    lis = "".join(f'<li><span>{e(k)}</span><span>{e(v)}</span></li>' for k, v in rows)
    return f"""<figure class="ayvo-record" aria-label="{a(T['rec_aria'])}">
            <div class="ayvo-record-qr" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
            <ul class="ayvo-record-rows">{lis}</ul>
            <figcaption class="ayvo-record-cap">{t('rec_caption')}</figcaption>
          </figure>"""


def seg_hero(slug: str, k: str, p: str, cta: str, tag: str) -> str:
    """A segment's hero: its line motif, the copy and its reserved photo area."""
    ref = {"hospitality": "V2", "care": "V3", "workplace": "V4", "active": "V6", "education": "V7", "health": "V8"}[slug]
    return f"""      <section id="top" class="ayvo-subhero ayvo-subhero-seg">
        <div class="ayvo-wrap ayvo-subhero-grid">
          <div class="ayvo-subhero-in">
            <p class="ayvo-subhero-k">{icon(slug, 'ayvo-icon ayvo-icon-hero')}{t('s_' + k)} · {t('s_' + k + '_sub')}<span class="ayvo-tag ayvo-tag-onDark">{tag}</span></p>
            <h1 class="ayvo-display ayvo-subhero-h1 ayvo-wordwrap"><span>{t(p + '_hero_h1a')}</span> <span class="ayvo-display-gold">{t(p + '_hero_h1b')}</span></h1>
            <p class="ayvo-subhero-lead">{t(p + '_hero_lead')}</p>
            {cta}
          </div>
          {visual(slug + '-hero', img_slot('img_' + slug, ref, 'tall', slug), 'ayvo-visual-hero')}
        </div>
      </section>"""


def sector_page(slug: str) -> str:
    k = SECTOR_KEY[slug]
    is_h = slug == "hospitality"
    p = "hosp" if is_h else k
    cta_main = (t("cta_hosp"), "/contact/?area=" + slug) if is_h else (t("cta_segment"), "/contact/?area=" + slug)
    hero = seg_hero(slug, k, p, cta_btns(cta_main, (t("loop_k"), "#how"), dark=True), t("priority") if is_h else t("pilot_badge"))
    needs = [e(T[f"{p}_n{i}"]) for i in range(1, 5)]
    side = ""
    if f"{p}_types" in T:
        chips = "".join(f"<li>{e(x.strip())}</li>" for x in T[f"{p}_types"].split("·"))
        side += f'<p class="ayvo-eyebrow ayvo-mt24">{e(T[p + "_types_h"])}</p><ul class="ayvo-chips">{chips}</ul>'
    if slug == "health":
        side += f'<div class="ayvo-scope" role="note"><strong>{t('scope_label')}</strong><p class="ayvo-p">{t("health_scope")}</p></div>'
    intro = section(
        "needs",
        f"""<div class="ayvo-split">
            <div>{head2(t('sec_needs'), e(T[f'{p}_title'].split(' – ')[1]))}{checklist(needs)}</div>
            <div><p class="ayvo-eyebrow">{t('sec_solution')}</p><p class="ayvo-lead ayvo-p">{e(T[f'{p}_sol'])}</p>{side}</div>
          </div>""",
    )
    scenario = ""
    if f"{k}_scn" in T:
        scenario = f"""      <section id="scenario" class="ayvo-section ayvo-scenario">
        <div class="ayvo-wrap ayvo-scenario-in">
          {icon(slug, 'ayvo-icon ayvo-icon-lg')}
          <div><p class="ayvo-eyebrow">{t(k + '_scn_h')}</p><p class="ayvo-scenario-p">{t(k + '_scn')}</p></div>
        </div>
        {f'<div class="ayvo-wrap ayvo-scenario-img">{visual(slug + "-scene")}</div>' if visual(slug + "-scene") else ''}
      </section>"""
    benefits = section(
        "benefits",
        f"""{head2(t('sec_benefits'), t('s_' + k))}
          {cards([(e(T[f'{p}_ben{i}h']), e(T[f'{p}_ben{i}p'])) for i in range(1, 5)], cols=4, numbered=True)}""",
        "ayvo-bg-soft",
    )
    ops = section(
        "how",
        f"""{head2(t('loop_k'), t('loop_h'))}
          {unified_loop(T['s_' + k], [e(T[f'{p}_ops{i}']) for i in range(1, 4)])}""",
    )
    if is_h:
        inc = checklist([t(f"hosp_inc{i}") for i in range(1, 5)])
        fee = section(
            "includes",
            f"""<div class="ayvo-split">
            <div>{head2(t('hosp_fee_k'), t('hosp_fee_h'))}<p class="ayvo-lead ayvo-p ayvo-muted">{t('hosp_fee_p')}</p></div>
            <div class="ayvo-panel"><p class="ayvo-eyebrow">{t('hosp_inc_k')}</p>{inc}<p class="ayvo-panel-strong">{t('hosp_inc_note')}</p></div>
          </div>""",
        )
        config = fee + "\n      " + hotel_sections(LANG)
    else:
        config = section(
            "configuration",
            f"""<div class="ayvo-split">
            <div>{head2(t('sec_config'), t('prod_h'))}</div>
            <div><p class="ayvo-lead ayvo-p ayvo-muted">{e(T[f'{p}_cfg'])}</p><p class="ayvo-note ayvo-muted">{t('prod_note')}</p></div>
          </div>""",
            "ayvo-editorial",
        )
    techb = f"""      <section id="technology" class="ayvo-section ayvo-techband">
        <div class="ayvo-wrap ayvo-split">
          <div>
            <p class="ayvo-eyebrow ayvo-eyebrow-light">{t('sec_tech')}</p>
            <h2 class="ayvo-display ayvo-display-sm ayvo-wordwrap">{t('tech_h')}</h2>
            <p class="ayvo-p">{e(T[f'{p}_tech'])}</p>
            {f'<p class="ayvo-p">{t("hosp_groups")}</p>' if is_h else ''}
            <p><a class="ayvo-textlink" href="/technology/">{t('tech_cta')}{arrow()}</a></p>
          </div>
          {qr_visual()}
        </div>
      </section>"""
    if is_h:
        steps = "".join(f"<li>{t(f'hosp_pilot_s{i}')}</li>" for i in range(1, 4))
        fit = checklist([t(f"hosp_fit{i}") for i in range(1, 5)])
        pilot = f"""      <section id="pilot" class="ayvo-section ayvo-pilotband">
        <div class="ayvo-wrap">
          <p class="ayvo-eyebrow ayvo-eyebrow-light">{t('sec_pilot')}</p>
          <h2 class="ayvo-display ayvo-display-sm ayvo-wordwrap">{t('hosp_pilot_h')}</h2>
          <p class="ayvo-p">{t('hosp_pilot_p')}</p>
          <div class="ayvo-pilot-cols">
            <div class="ayvo-pilot-card"><p class="ayvo-eyebrow ayvo-eyebrow-light">{t('hosp_pilot_steps_h')}</p><ol class="ayvo-steps">{steps}</ol></div>
            <div class="ayvo-pilot-card"><p class="ayvo-eyebrow ayvo-eyebrow-light">{t('hosp_fit_h')}</p>{fit}</div>
          </div>
          {cta_btns((t('cta_hosp'), '/contact/?area=hospitality'), (t('groups'), '/for-groups/'), dark=True)}
          <p class="ayvo-note">{t('hosp_pilot_terms')}</p>
        </div>
      </section>"""
    else:
        pilot = pilot_block(e(T[f"{k}_pilot_h"]), e(T["pilot_note"]), slug)
    others = section(
        "more",
        f"""<p class="ayvo-eyebrow">{t('other_solutions')}</p>
          {sector_cards(exclude=slug)}""",
        "ayvo-bg-soft",
    )
    blocks = [hero, intro, scenario, benefits, ops, config, techb, pilot, others] if not is_h else [hero, intro, ops, config, benefits, techb, pilot, others]
    return page(slug, T[f"{p}_title"], T[f"{p}_desc"], "\n".join(b for b in blocks if b))


def how_page() -> str:
    hero = subhero(t("how"), t("how_h1a"), t("how_h1b"), t("how_lead"), "")
    # The same five steps as everywhere, each explained in full.
    detail = [
        ("proc_1h", ["how_s1p"]),
        ("proc_2h", ["how_s2p"]),
        ("proc_3h", ["how_s3p"]),
        ("proc_4h", ["how_s4p", "how_s5p"]),
        ("proc_5h", ["how_s6p", "how_s7p"]),
    ]
    lis = "".join(
        f'<li class="ayvo-flow-step"><span class="ayvo-flow-n">{i:02d}</span><div><h2 class="ayvo-flow-h">{t(h)}</h2>'
        + "".join(f'<p class="ayvo-p ayvo-muted">{t(x)}</p>' for x in ps)
        + "</div></li>"
        for i, (h, ps) in enumerate(detail, 1)
    )
    flow = section(
        "steps",
        f"""<div class="ayvo-flow-wrap">{ring()}<ol class="ayvo-flow">{lis}</ol></div>
          <div class="ayvo-scope" role="note"><p class="ayvo-p">{t('how_not')}</p></div>""",
    )
    visuals = section(
        "visuals",
        (lambda vs: f"""<div class="ayvo-xgrid ayvo-xgrid-{max(1, len(vs))}">{''.join(vs)}</div>""")([x for x in (visual('exchange'), visual('processing')) if x]),
        "ayvo-editorial",
    )
    cta = pilot_block(t("contact_h"), t("contact_lead"), "")
    return page("how-it-works", T["how_title"], T["how_desc"], "\n".join([hero, flow, visuals, cta]))


def ring() -> str:
    """The closed loop as an SVG (no inline styles: classes only)."""
    labels = [T["proc_1h"], T["proc_2h"], T["proc_3h"], T["proc_4h"], T["proc_5h"]]
    import math
    nodes = []
    for i, lab in enumerate(labels):
        ang = -math.pi / 2 + i * 2 * math.pi / len(labels)
        x, y = 160 + 118 * math.cos(ang), 160 + 118 * math.sin(ang)
        tx, ty = 160 + 150 * math.cos(ang), 160 + 150 * math.sin(ang) + 4
        anchor = "middle" if abs(math.cos(ang)) < 0.3 else ("start" if math.cos(ang) > 0 else "end")
        nodes.append(
            f'<circle class="ayvo-ring-node" cx="{x:.1f}" cy="{y:.1f}" r="7" />'
            f'<text class="ayvo-ring-label" x="{tx:.1f}" y="{ty:.1f}" text-anchor="{anchor}">{e(lab)}</text>'
        )
    return f"""<svg class="ayvo-ring" viewBox="-40 0 400 320" role="img" aria-label="{a(T['ring_aria'] + ': ' + ', '.join(labels))}">
            <circle class="ayvo-ring-track" cx="160" cy="160" r="118" />
            <text class="ayvo-ring-center" x="160" y="156" text-anchor="middle">AYVO</text>
            <text class="ayvo-ring-sub" x="160" y="178" text-anchor="middle">{e(T['slogan'])}</text>
            {''.join(nodes)}
          </svg>"""


def tech_page() -> str:
    hero = subhero(t("technology"), t("tech_h1a"), t("tech_h1b"), t("tech_page_lead"), "")
    avail = cards([(t(f"tech_a{i}h"), t(f"tech_a{i}p")) for i in range(1, 5)], cols=2)
    planned = cards([(t(f"tech_p{i}h"), t(f"tech_p{i}p")) for i in range(1, 4)], cols=3)
    body = "\n".join([
        hero,
        section("available", f"""<div class="ayvo-split"><div>{head2(t('tech_avail'), t('tech_h'))}<span class="ayvo-tag ayvo-tag-ok">{t('tech_avail')}</span></div><div>{visual('qr-macro', qr_visual())}</div></div>
          {avail}"""),
        section("planned", f"""{head2(t('tech_planned'), t('groups'))}<span class="ayvo-tag">{t('tech_planned')}</span>
          {planned}
          <p class="ayvo-note ayvo-muted">{t('tech_privacy')}</p>""", "ayvo-bg-soft"),
        pilot_block(t("contact_h"), t("contact_lead"), "technology"),
    ])
    return page("technology", T["tech_title"], T["tech_desc"], body)


def groups_page() -> str:
    hero = subhero(t("groups"), t("groups_h1a"), t("groups_h1b"), t("groups_lead"),
                   cta_btns((t("cta_groups"), "/contact/?area=groups"), (t("hero_cta1"), "/hospitality/"), dark=True))
    items = cards([(t(f"groups_{i}h"), t(f"groups_{i}p")) for i in range(1, 9)], cols=4, numbered=True)
    band = visual("groups")
    body = "\n".join([
        hero,
        *([section("visual", band, "ayvo-tight")] if band else []),
        section("capabilities", f"""{head2(t('groups'), t('groups_h1b'))}
          {items}
          <div class="ayvo-scope" role="note"><p class="ayvo-p">{t('groups_note')}</p></div>"""),
        pilot_block(t("contact_h"), t("contact_lead"), "groups", cta=t("cta_groups")),
    ])
    return page("for-groups", T["groups_title"], T["groups_desc"], body)


def innovation_page() -> str:
    hero = subhero(t("innovation"), t("innov_h1a"), t("innov_h1b"), t("innov_page_lead"),
                   cta_btns((t("cta_innov"), "/contact/?area=other"), None, dark=True))
    items = cards([(t(f"innov_{i}h"), t(f"innov_{i}p")) for i in range(1, 9)], cols=4, numbered=True)
    band = visual("innovation")
    body = "\n".join([
        hero,
        *([section("visual", band, "ayvo-tight")] if band else []),
        section("areas", f"""{head2(t('innovation'), t('innov_h'))}
          {items}
          <div class="ayvo-scope" role="note"><p class="ayvo-p">{t('innov_note')}</p></div>"""),
        pilot_block(t("innov_h"), t("innov_lead"), "other", cta=t("cta_innov")),
    ])
    return page("innovation", T["innov_title"], T["innov_desc"], body)


def contact_page() -> str:
    hero = subhero(t("contact"), t("contact_h1a"), t("contact_h1b"), t("contact_page_lead"), "")
    opts = "".join(f'<option value="{s}">{t("s_" + SECTOR_KEY[s])}</option>' for s in SECTORS)
    opts += f'<option value="groups">{t("groups")}</option><option value="other">{t("f_other")}</option>'

    def fld(id_: str, label: str, inp: str, req: bool = False, hint: str = "", cls: str = "") -> str:
        star = f' <span class="ayvo-req" aria-hidden="true">*</span>' if req else ""
        h = f'<span class="ayvo-hint" id="{id_}-hint">{hint}</span>' if hint else ""
        return f'<div class="ayvo-field {cls}" data-field="{id_}"><label for="{id_}">{label}{star}</label>{inp}{h}<span class="ayvo-err" id="{id_}-err" hidden></span></div>'

    form = f"""<form class="ayvo-form" data-enquiry novalidate data-mail="hello@ayvo.co" data-subject="{a(T['f_mail_subject'])}" data-err-required="{a(T['f_err_required'])}" data-err-email="{a(T['f_err_email'])}" data-err-privacy="{a(T['f_err_privacy'])}">
            <div class="ayvo-form-grid">
              {fld('f-segment', t('f_segment'), f'<select id="f-segment" name="segment" required><option value="">{t("f_choose")}</option>{opts}</select>', True)}
              {fld('f-country', t('f_country'), '<input id="f-country" name="country" autocomplete="country-name" required />', True)}
              {fld('f-org', t('f_org'), '<input id="f-org" name="organisation" autocomplete="organization" required />', True)}
              {fld('f-sites', t('f_sites'), '<input id="f-sites" name="sites" inputmode="numeric" />')}
              {fld('f-rooms', t('f_rooms'), '<input id="f-rooms" name="rooms" inputmode="numeric" />', cls='ayvo-only-hosp')}
              {fld('f-size', t('f_size'), '<input id="f-size" name="size" aria-describedby="f-size-hint" />', hint=t('f_size_hint'), cls='ayvo-only-other')}
              {fld('f-name', t('f_name'), '<input id="f-name" name="name" autocomplete="name" required />', True)}
              {fld('f-email', t('f_email'), '<input id="f-email" name="email" type="email" autocomplete="email" required />', True)}
              {fld('f-phone', t('f_phone'), '<input id="f-phone" name="phone" type="tel" autocomplete="tel" />')}
              {fld('f-message', t('f_message'), '<textarea id="f-message" name="message" rows="5"></textarea>', cls='ayvo-field-wide')}
            </div>
            <div class="ayvo-field ayvo-field-check" data-field="f-privacy"><input id="f-privacy" name="privacy" type="checkbox" required /><label for="f-privacy">{t('f_privacy')}</label><span class="ayvo-err" id="f-privacy-err" hidden></span></div>
            <p class="ayvo-form-status" role="alert" data-form-status hidden></p>
            <div class="ayvo-cta"><button type="submit" class="ayvo-btn primary">{t('f_submit')}{arrow()}</button></div>
            <p class="ayvo-note ayvo-muted">{t('f_proto_note')}</p>
          </form>"""
    body = "\n".join([
        hero,
        section("enquiry", f"""<div class="ayvo-contact">
            <div>{form}</div>
            <aside class="ayvo-contact-aside">
              <p class="ayvo-eyebrow">{t('contact')}</p>
              <p class="ayvo-p">{t('f_direct')} <a href="mailto:hello@ayvo.co">hello@ayvo.co</a></p>
              <p class="ayvo-p ayvo-muted">{CHROME[LANG]['legal']}</p>
              <div class="ayvo-scope" role="note"><p class="ayvo-p">{t('pilot_note')}</p></div>
            </aside>
          </div>"""),
    ])
    return page("contact", T["contact_title"], T["contact_desc"], body)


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
    keep = set(_json.load(open(os.path.join(os.path.dirname(__file__), "pages_keep.json"), encoding="utf-8")))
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


if __name__ == "__main__":
    SITE = sys.argv[1]
    check_texts()
    for lang in ORDER:
        set_lang(lang)
        prefix = PATHS[lang].strip("/")
        out = {"index.html": home()}
        for s_ in SECTORS:
            out[f"{s_}/index.html"] = sector_page(s_)
        out["how-it-works/index.html"] = how_page()
        out["technology/index.html"] = tech_page()
        out["for-groups/index.html"] = groups_page()
        out["innovation/index.html"] = innovation_page()
        out["contact/index.html"] = contact_page()
        for rel, html_ in out.items():
            path = os.path.join(SITE, prefix, rel)
            os.makedirs(os.path.dirname(path), exist_ok=True)
            open(path, "w", encoding="utf-8").write(html_)
        print("wrote", lang, len(out), "pages")
    set_lang("en")
    open(os.path.join(SITE, "sitemap.xml"), "w", encoding="utf-8").write(sitemap())
    print("wrote sitemap.xml")
