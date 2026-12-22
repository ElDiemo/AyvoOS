"""The Technology page (owner 2026-12-22): the real bottle-passport demo in a phone, an interactive demo
of today's hotel portal and the ESG overview – all from shared sources, never invented:

- the passport is the live /demo/ page itself (framed same-origin; /demo/ alone allows it), opened in
  the visitor's language; the QR codes (i18n/demo_qr.mjs) open the same demo on a phone;
- the portal demo speaks with the portal's own texts (apps/portal/src/i18n via i18n/portal_texts.mjs →
  portal_texts.json, checked by the tests) over one fixed synthetic dataset; no portal code, API or data;
- each view says what is available today and what is still in development or preparation.
"""

from .context import *  # noqa: F401,F403 (shared helpers of the templates)
from .chrome import *  # noqa: F401,F403 (shared helpers of the templates)
from .blocks import *  # noqa: F401,F403 (shared helpers of the templates)
from .context import _load

PORTAL = _load("portal_texts.json")

# What each portal view is today (owner rules: available vs planned is always named).
VIEW_STATUS = {"hotels": "tops_live", "deliveries": "tops_live", "invoices": "tops_prep", "esg": "tops_dev"}


def passport_section() -> str:
    lang = cur.lang
    return f"""      <section id="passport" class="ayvo-section ayvo-tp ayvo-tp-pass">
        <div class="ayvo-wrap ayvo-tp-pass-in">
          <div class="ayvo-tp-copy">
            <p class="ayvo-eyebrow ayvo-eyebrow-light">{t('tpass_k')}</p>
            <h2 class="ayvo-tp-h ayvo-wordwrap">{t('tpass_h')}</h2>
            <p class="ayvo-tp-p">{t('tpass_p')}</p>
            <div class="ayvo-tp-qr">
              <img src="/assets/img/qr/ayvo-demo-{lang}.svg" width="200" height="200" loading="lazy" decoding="async" alt="{a(T['tpass_qr_alt'])}" />
              <p>{t('tpass_scan')}</p>
            </div>
            <a class="ayvo-btn primary ayvo-tp-open" href="{demo_url()}">{t('tpass_open')}{arrow()}</a>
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
    o, d, inv, g = P["overview"], P["deliveries"], P["invoices"], P["esg"]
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
              <dl><div><dt>{e(c['month'])}</dt><dd>{e(i['month'])}</dd></div><div><dt>{e(c['issued'])}</dt><dd>{e(i['issued'])}</dd></div><div><dt>{e(c['due'])}</dt><dd>{e(i['due'])}</dd></div></dl>
              <span class="ayvo-pd-pdf" aria-disabled="true">{e(inv['pdf'])}</span></li>"""
        for i in inv["rows"]
    )
    metrics = "".join(
        f'<li><p class="ayvo-pd-k">{e(m["label"])}</p><p class="ayvo-pd-num">{e(m["value"])}</p>' + (f'<p class="ayvo-pd-sub">{e(m["hint"])}</p>' if m["hint"] else '') + '</li>'
        for m in g["metrics"]
    )
    panels = {
        "hotels": f"""<h3 class="ayvo-pd-h">{e(o['title'])}</h3><p class="ayvo-pd-intro">{e(o['summary'])} · {e(o['count'])}</p><ul class="ayvo-pd-list">{hotels}</ul>""",
        "deliveries": f"""<p class="ayvo-pd-eyebrow">{e(d['title'])} · {e(d['hotel'])}</p><h3 class="ayvo-pd-h">{e(d['current'])}</h3><ul class="ayvo-pd-list">{current}</ul>
            <p class="ayvo-pd-k ayvo-pd-gap">{e(d['planTitle'])} <span class="ayvo-pd-badge ayvo-pd-badge-plan">{e(d['planBadge'])}</span></p><ul class="ayvo-pd-chips">{plan}</ul>
            <p class="ayvo-pd-k ayvo-pd-gap">{e(d['history'])}</p><ul class="ayvo-pd-list">{past}</ul>""",
        "invoices": f"""<h3 class="ayvo-pd-h">{e(inv['title'])}</h3><ul class="ayvo-pd-invs">{invoices}</ul>""",
        "esg": f"""<h3 class="ayvo-pd-h">{e(g['title'])}</h3><p class="ayvo-pd-intro">{e(g['period'])}</p><ul class="ayvo-pd-metrics">{metrics}</ul>""",
    }
    tabs = "".join(
        f'<button type="button" role="tab" id="pd-tab-{v}" aria-controls="pd-{v}" aria-selected="{str(i == 0).lower()}" tabindex="{0 if i == 0 else -1}">{e(P["nav"][v])}</button>'
        for i, v in enumerate(panels)
    )
    body = "".join(
        f'<div class="ayvo-pd-panel" role="tabpanel" id="pd-{v}" aria-labelledby="pd-tab-{v}" tabindex="0">{_status(v)}{html}</div>'
        for v, html in panels.items()
    )
    return f"""      <section id="portal" class="ayvo-section ayvo-tp ayvo-tp-portal">
        <div class="ayvo-wrap">
          <div class="ayvo-tp-head">
            <p class="ayvo-eyebrow">{t('tops_k')}</p>
            <h2 class="ayvo-tp-h ayvo-wordwrap">{t('tops_h')}</h2>
            <p class="ayvo-tp-p ayvo-muted">{t('tops_p')}</p>
          </div>
          <div class="ayvo-pd" data-portal-demo>
            <div class="ayvo-pd-bar">
              <span class="ayvo-pd-dots" aria-hidden="true"><span></span><span></span><span></span></span>
              <img class="ayvo-pd-logo" src="/assets/img/ayvo-wordmark.svg" width="3386" height="985" alt="AYVO" />
              <span class="ayvo-pd-portal">{e(P['portalName'])}</span>
              <span class="ayvo-pd-demo">{e(P['demo'])}</span>
            </div>
            <div class="ayvo-pd-tabs" role="tablist" aria-label="{a(T['tops_tabs'])}">{tabs}</div>
            <div class="ayvo-pd-body">{body}</div>
          </div>
          <p class="ayvo-tp-note">{t('tops_note')}</p>
        </div>
      </section>"""


def reporting_section() -> str:
    g = PORTAL[cur.lang]["esg"]
    rows = "".join(
        f"""<li class="ayvo-tr-m"><p class="ayvo-tr-label">{e(m['label'])}</p><p class="ayvo-tr-num">{e(m['value'])}</p>{f'<p class="ayvo-tr-hint">{e(m["hint"])}</p>' if m['hint'] else ''}<p class="ayvo-tr-note">{e(m['note'])}</p></li>"""
        for m in g["metrics"]
    )
    reasons = "".join(f"<li>{e(r)}</li>" for r in g["reasons"])
    return f"""      <section id="reporting" class="ayvo-section ayvo-tp ayvo-tp-report">
        <div class="ayvo-wrap">
          <div class="ayvo-tp-head">
            <p class="ayvo-eyebrow ayvo-eyebrow-light">{t('tesg_k')}</p>
            <h2 class="ayvo-tp-h ayvo-wordwrap">{t('tesg_h')}</h2>
            <p class="ayvo-tp-p">{t('tesg_p')}</p>
            <p class="ayvo-tr-period">{e(PORTAL[cur.lang]['demo'])} · {e(g['period'])}</p>
          </div>
          <ol class="ayvo-tr-list">{rows}</ol>
          <div class="ayvo-tr-not"><p class="ayvo-tr-label">{e(g['notShown'])}</p><ul>{reasons}</ul></div>
          <p class="ayvo-tp-note ayvo-tp-note-dark">{t('tesg_note')}</p>
        </div>
      </section>"""


def tech_page() -> str:
    hero = subhero(t("technology"), t("tech_h1a"), t("tech_h1b"), t("tech_page_lead"), "")
    caps = "".join(
        f'<li class="ayvo-cap"><span class="ayvo-cap-n">{i:02d}</span><div><h3 class="ayvo-cap-h">{t(f"tech_a{i}h")}</h3>'
        f'<p class="ayvo-p ayvo-muted">{t(f"tech_a{i}p")}</p></div></li>'
        for i in range(1, 5)
    )
    planned = cards([(t(f"tech_p{i}h"), t(f"tech_p{i}p")) for i in range(1, 4)], cols=3)
    body = "\n".join([
        hero,
        passport_section(),
        portal_demo(),
        reporting_section(),
        section("available", f"""{head2(t('tech_avail'), t('tech_h'))}<ol class="ayvo-caps ayvo-caps-wide">{caps}</ol>"""),
        section("planned", f"""{head2('AYVO OS', t('tech_planned'))}
          <div class="ayvo-planned">{planned}</div>
          <div class="ayvo-scope" role="note"><p class="ayvo-p">{t('tech_privacy')}</p></div>""", "ayvo-bg-soft"),
        pilot_block(t("contact_h"), t("contact_lead"), "technology"),
    ])
    return page("technology", T["tech_title"], T["tech_desc"], body)
