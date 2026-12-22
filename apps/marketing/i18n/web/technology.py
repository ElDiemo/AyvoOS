"""The Technology page (owner 2026-12-22): one premium opening with the real bottle-passport demo in a
phone, a demo of today's hotel portal and the ESG overview – all from shared sources, never invented:

- the passport is the live /demo/ page itself (framed same-origin; /demo/ alone allows it), opened in
  the visitor's language; the QR codes (i18n/demo_qr.mjs) open the same demo on a phone;
- the portal demo speaks with the portal's own texts (apps/portal/src/i18n via i18n/portal_texts.mjs →
  portal_texts.json, checked by the tests) over one synthetic dataset; no portal code, API or data;
- what is available today and what is still in development is always named.
"""

from .context import *  # noqa: F401,F403 (shared helpers of the templates)
from .chrome import *  # noqa: F401,F403 (shared helpers of the templates)
from .blocks import *  # noqa: F401,F403 (shared helpers of the templates)
from .context import _load

PORTAL = _load("portal_texts.json")

# What each portal view is today (owner rules: available vs planned is always named).
VIEW_STATUS = {"hotels": "tops_live", "deliveries": "tops_live", "invoices": "tops_prep"}
AVAILABLE = ("tech_a1h", "tech_a2h", "tech_a3h", "tech_a4h")
IN_DEVELOPMENT = ("tech_p1h", "tech_p4h", "tech_p2h", "tech_p3h")


def opening() -> str:
    """The hero and the passport in one composition: the headline and the way to the demo left, the
    live demo in a phone right."""
    lang = cur.lang
    return f"""      <section id="top" class="ayvo-tp-hero">
        <div class="ayvo-wrap ayvo-tp-hero-in">
          <div class="ayvo-tp-copy">
            <p class="ayvo-subhero-k">{t('technology')}</p>
            <h1 class="ayvo-display ayvo-tp-h1 ayvo-wordwrap"><span>{t('tech_h1a')}</span> <span class="ayvo-display-gold">{t('tech_h1b')}</span></h1>
            <p class="ayvo-tp-lead">{t('tech_page_lead')}</p>
            <div id="passport" class="ayvo-tp-pass">
              <p class="ayvo-eyebrow ayvo-eyebrow-light">{t('tpass_k')}</p>
              <p class="ayvo-tp-pass-p">{t('tpass_p')}</p>
              <div class="ayvo-tp-pass-act">
                <img class="ayvo-tp-qr" src="/assets/img/qr/ayvo-demo-{lang}.svg" width="200" height="200" decoding="async" alt="{a(T['tpass_qr_alt'])}" />
                <div><p class="ayvo-tp-scan">{t('tpass_scan')}</p><a class="ayvo-btn ayvo-tp-open" href="{demo_url()}">{t('tpass_open')}{arrow()}</a></div>
              </div>
            </div>
          </div>
          <div class="ayvo-phone">
            <div class="ayvo-phone-screen">
              <iframe src="{demo_url()}" title="{a(T['tpass_frame'])}" loading="lazy" referrerpolicy="same-origin"></iframe>
            </div>
          </div>
        </div>
      </section>"""


def _status(view: str) -> str:
    key = VIEW_STATUS[view]
    return f'<span class="ayvo-pd-status ayvo-pd-status-{key[5:]}">{t(key)}</span>'


def _badge(text: str, key: str) -> str:
    return f'<span class="ayvo-pd-badge ayvo-pd-badge-{key.lower()}">{e(text)}</span>'


def portal_demo() -> str:
    P = PORTAL[cur.lang]
    o, d, inv = P["overview"], P["deliveries"], P["invoices"]
    hotels = "".join(
        f"""<li class="ayvo-pd-row"><div><p class="ayvo-pd-name">{e(h['name'])}</p><p class="ayvo-pd-sub">{e(h['last'])}</p></div>
              <div class="ayvo-pd-right"><p class="ayvo-pd-k">{e(o['nextLabel'])}</p><p class="ayvo-pd-v">{e(h['next'])}</p><p class="ayvo-pd-sub">{e(h['qty'])}</p></div></li>"""
        for h in o["hotels"]
    )
    current = "".join(
        f"""<li class="ayvo-pd-row"><div><p class="ayvo-pd-name">{e(r['order'])}</p><p class="ayvo-pd-sub">{e(r['when'])}{(' · ' + e(r['plan'])) if r['plan'] else ''}</p></div>
              <div class="ayvo-pd-right">{_badge(r['state'], r['key'])}<p class="ayvo-pd-sub">{e(r['qty'])}</p></div></li>"""
        for r in d["rows"]
    )
    plan = "".join(f"<li>{e(x)}</li>" for x in d["plan"])
    past = "".join(
        f"""<li class="ayvo-pd-row ayvo-pd-row-quiet"><p class="ayvo-pd-name">{e(r['order'])}</p><p class="ayvo-pd-sub">{e(r['when'])} · {e(r['qty'])}</p></li>"""
        for r in d["past"]
    )
    c = inv["cols"]
    invoices = "".join(
        f"""<li class="ayvo-pd-inv"><div class="ayvo-pd-inv-head"><p class="ayvo-pd-name">{e(i['number'])}</p>{_badge(i['state'], i['key'])}</div>
              <dl><div><dt>{e(c['month'])}</dt><dd>{e(i['month'])}</dd></div><div><dt>{e(c['issued'])}</dt><dd>{e(i['issued'])}</dd></div><div><dt>{e(c['due'])}</dt><dd>{e(i['due'])}</dd></div></dl></li>"""
        for i in inv["rows"]
    )
    panels = {
        "hotels": f"""<div class="ayvo-pd-head"><div><h3 class="ayvo-pd-h">{e(o['title'])}</h3><p class="ayvo-pd-intro">{e(o['count'])}</p></div>{_status('hotels')}</div><ul class="ayvo-pd-list">{hotels}</ul>""",
        "deliveries": f"""<div class="ayvo-pd-head"><div><p class="ayvo-pd-eyebrow">{e(d['hotel'])}</p><h3 class="ayvo-pd-h">{e(d['current'])}</h3></div>{_status('deliveries')}</div><ul class="ayvo-pd-list">{current}</ul>
            <p class="ayvo-pd-k ayvo-pd-gap">{e(d['planTitle'])} <span class="ayvo-pd-badge ayvo-pd-badge-plan">{e(d['planBadge'])}</span></p><ul class="ayvo-pd-chips">{plan}</ul>
            <p class="ayvo-pd-k ayvo-pd-gap">{e(d['history'])}</p><ul class="ayvo-pd-list">{past}</ul>""",
        "invoices": f"""<div class="ayvo-pd-head"><h3 class="ayvo-pd-h">{e(inv['title'])}</h3>{_status('invoices')}</div><ul class="ayvo-pd-invs">{invoices}</ul>""",
    }
    tabs = "".join(
        f'<button type="button" role="tab" id="pd-tab-{v}" aria-controls="pd-{v}" aria-selected="{str(i == 0).lower()}" tabindex="{0 if i == 0 else -1}">{e(P["nav"][v])}</button>'
        for i, v in enumerate(panels)
    )
    body = "".join(
        f'<div class="ayvo-pd-panel" role="tabpanel" id="pd-{v}" aria-labelledby="pd-tab-{v}" tabindex="0">{html}</div>'
        for v, html in panels.items()
    )
    return f"""      <section id="portal" class="ayvo-section ayvo-tp-portal">
        <div class="ayvo-wrap">
          <div class="ayvo-tp-head ayvo-tp-head-c">
            <p class="ayvo-eyebrow">{t('tops_k')}</p>
            <h2 class="ayvo-tp-h ayvo-wordwrap">{t('tops_h')}</h2>
            <p class="ayvo-tp-p ayvo-muted">{t('tops_p')}</p>
          </div>
          <div class="ayvo-pd" data-portal-demo>
            <div class="ayvo-pd-tabs" role="tablist" aria-label="{a(T['tops_tabs'])}">{tabs}</div>
            <div class="ayvo-pd-window">
              <div class="ayvo-pd-bar">
                <span class="ayvo-pd-dots" aria-hidden="true"><span></span><span></span><span></span></span>
                <img class="ayvo-pd-logo" src="/assets/img/ayvo-wordmark.svg" width="3386" height="985" alt="AYVO" />
                <span class="ayvo-pd-portal">{e(P['portalName'])}</span>
                <span class="ayvo-pd-demo">{t('tops_demo')}</span>
              </div>
              <div class="ayvo-pd-body">{body}</div>
            </div>
          </div>
        </div>
      </section>"""


def reporting_section() -> str:
    g = PORTAL[cur.lang]["esg"]
    figures = "".join(
        f'<li><p class="ayvo-tr-num">{e(m["value"])}</p><p class="ayvo-tr-label">{e(m["label"])}</p></li>'
        for m in g["metrics"]
    )
    notes = "".join(f"<li><strong>{e(m['label'])}</strong> {e(m['note'])}</li>" for m in g["metrics"])
    reasons = "".join(f"<li>{e(r)}</li>" for r in g["reasons"])
    return f"""      <section id="reporting" class="ayvo-section ayvo-tp-report">
        <div class="ayvo-wrap">
          <div class="ayvo-tp-head">
            <p class="ayvo-eyebrow ayvo-eyebrow-light">{t('tesg_k')} <span class="ayvo-pd-status ayvo-pd-status-dev">{t('tops_dev')}</span></p>
            <h2 class="ayvo-tp-h ayvo-wordwrap">{t('tesg_h')}</h2>
            <p class="ayvo-tp-p">{t('tesg_p')}</p>
          </div>
          <p class="ayvo-tr-period">{t('tops_demo')} · {e(g['period'])}</p>
          <ul class="ayvo-tr-figs">{figures}</ul>
          <details class="ayvo-tr-more">
            <summary>{e(g['methodology'])}</summary>
            <ul class="ayvo-tr-notes">{notes}</ul>
            <p class="ayvo-tr-label">{e(g['notShown'])}</p>
            <ul class="ayvo-tr-notes">{reasons}</ul>
          </details>
        </div>
      </section>"""


def status_section() -> str:
    col = lambda title, keys: (  # noqa: E731
        f'<div><p class="ayvo-eyebrow">{title}</p><ul class="ayvo-tstat">'
        + "".join(f"<li>{t(k)}</li>" for k in keys)
        + "</ul></div>"
    )
    return f"""      <section id="available" class="ayvo-section ayvo-bg-soft">
        <div class="ayvo-wrap">
          <h2 class="ayvo-tp-h ayvo-tp-h-sm ayvo-wordwrap">{t('tech_h')}</h2>
          <div id="planned" class="ayvo-tstat-cols">{col(t('tech_avail'), AVAILABLE)}{col(t('tech_planned'), IN_DEVELOPMENT)}</div>
        </div>
      </section>"""


def tech_page() -> str:
    body = "\n".join([
        opening(),
        portal_demo(),
        reporting_section(),
        status_section(),
        pilot_block(t("contact_h"), t("contact_lead"), "technology"),
    ])
    return page("technology", T["tech_title"], T["tech_desc"], body)
