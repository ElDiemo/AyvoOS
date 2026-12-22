"""Header, footer, consent banner and the page skeleton shared by every page."""

from .context import *  # noqa: F401,F403 (shared helpers of the templates)


def arrow() -> str:
    return '<span class="ayvo-arrow" aria-hidden="true">→</span>'


# ------------------------------------------------------------------ chrome
def consent() -> str:
    return CHROME[cur.lang]["consent"]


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
        f'{" aria-current=\"page\"" if l == cur.lang else ""}>{CODES[l]} · {NAMES[l]}</a>'
        for l in ORDER
    )
    aria = a(CHROME[cur.lang]["lang_aria"])
    return f"""<details class="ayvo-langmenu" data-langmenu>
          <summary class="ayvo-langmenu-btn" aria-label="{aria}: {a(NAMES[cur.lang])}">{CODES[cur.lang]}<svg class="ayvo-langmenu-chevron" aria-hidden="true" viewBox="0 0 10 6"><path d="M0 0h10L5 6z" /></svg></summary>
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
    <p class="ayvo-proto" data-dev-only hidden>{t('proto_badge')}</p>"""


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
        f'{" aria-current=\"page\"" if l == cur.lang else ""}>{CODES[l]}</a>'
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
          <nav class="ayvo-langs ayvo-langs-all" aria-label="{a(CHROME[cur.lang]['lang_aria'])}">{langs}</nav>
        </div>
        <div class="ayvo-legal">{CHROME[cur.lang]['legal']} · <a href="{url('privacy')}">{t('pp_link')}</a></div>
        <button type="button" class="ayvo-consent-open" data-consent-open hidden>{e(CHROME[cur.lang]['settings'])}</button>
      </div>
    </footer>"""


def page(slug: str, title: str, desc: str, body: str, preload_hero: bool = False, noindex: bool = False) -> str:
    # Indexing is the environment's decision (X-Robots-Tag of the site's Caddy: DEV noindex, production
    # all) – one artifact for both. Only a page that must stay out of search everywhere says so itself.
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
<html lang="{cur.lang}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
{'    <meta name="robots" content="noindex" />' + chr(10) if noindex else ''}    <title>{e(title)}</title>
    <meta name="description" content="{a(desc)}" />
    <link rel="canonical" href="{canonical}" />
{alternates}
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="AYVO" />
    <meta property="og:locale" content="{OG_LOCALE[cur.lang]}" />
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
    <a class="ayvo-skip" href="#content">{e(CHROME[cur.lang]['skip'])}</a>
    {consent()}
    {header(slug)}
    <main id="content">
{body}
    </main>
    {footer(slug)}
  </body>
</html>
"""
