"""The Technology page (owner 2026-12-22): one premium opening with the real bottle-passport demo in a
phone, a demo of today's hotel portal and the ESG overview – all from shared sources, never invented:

- the passport is the live /demo/ page itself (framed same-origin; /demo/ alone allows it), opened in
  the visitor's language; the QR codes (i18n/demo_qr.mjs) open the same demo on a phone;
- the portal demo speaks with the portal's own texts (apps/portal/src/i18n via i18n/portal_texts.mjs →
  portal_texts.json, checked by the tests) over one synthetic dataset; no portal code, API or data;
- only functions available today are presented (owner 2026-12-22).
"""

from .context import *  # noqa: F401,F403 (shared helpers of the templates)
from .chrome import *  # noqa: F401,F403 (shared helpers of the templates)
from .blocks import *  # noqa: F401,F403 (shared helpers of the templates)
from .context import _load

PORTAL = _load("portal_texts.json")

# What hotels and groups use today (owner 2026-12-22: only available functions are presented).
AVAILABLE = ("tech_a1h", "tech_a2h", "tech_a3h", "tech_a4h", "tech_p1h", "tech_p2h")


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


def _badge(text: str, key: str) -> str:
    return f'<span class="ayvo-pd-badge ayvo-pd-badge-{key.lower()}">{e(text)}</span>'


def portal_demo() -> str:
    P = PORTAL[cur.lang]
    o, d = P["overview"], P["deliveries"]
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
    V = P["preview"]
    kp = V["kpi"]
    kpi = lambda items: '<ul class="ayvo-pd-kpis">' + "".join(  # noqa: E731
        f'<li><p class="ayvo-pd-num">{e(val)}</p><p class="ayvo-pd-k">{t(label)}</p></li>' for label, val in items
    ) + "</ul>"
    head = lambda title: f"""<div class="ayvo-pd-head"><div><p class="ayvo-pd-eyebrow">{e(V['hotel'])} · {e(V['rooms'])} {t('pv_rooms')}</p><h3 class="ayvo-pd-h">{title}</h3><p class="ayvo-pd-intro">{e(V['period'])}</p></div></div>"""  # noqa: E731
    circ = head(t("pv_tab_circ")) + kpi([("pv_delivered", kp["delivered"]), ("pv_returned", kp["returned"]),
        ("pv_reused", kp["reused"]), ("pv_completed", kp["completed"]), ("pv_return_rate", kp["returnRate"])]) + \
        f'<p class="ayvo-pd-note">{t("pv_return_rate_note")}</p>'
    esg = head(t("pv_tab_esg")) + f"""<div class="ayvo-pd-vs">
              <div><p class="ayvo-pd-k">{t('pv_ref')}</p><p class="ayvo-pd-big ayvo-pd-ref">{e(kp['reference'])}</p></div>
              <div><p class="ayvo-pd-k">{t('pv_ayvo')}</p><p class="ayvo-pd-big ayvo-pd-ayvo">{e(kp['ayvo'])}</p></div>
              <div><p class="ayvo-pd-k">{t('pv_diff' if kp['saving'] else 'pv_increase')}</p><p class="ayvo-pd-big">{e(kp['differenceKg'])} <span class="ayvo-pd-pct">{e(kp['differencePct'])}</span></p></div>
            </div>""" + kpi([("pv_plastic", kp["plastic"]), ("pv_packs", kp["packs"]),
        ("pv_breakeven", T["pv_breakeven_v"].replace("{n}", str(kp["breakEven"])))]) + chart(V)
    S = V["supply"]
    top = max(m["crates"] for m in S["months"])
    rules = "".join(
        f'<li class="ayvo-pd-row"><p class="ayvo-pd-name">{e(r["product"])}</p><p class="ayvo-pd-sub">{e(r["crates"])} · {t("pv_supply_days")}: {e(S["days"])}</p></li>'
        for r in S["rules"]
    )
    bars = "".join(
        f'<li><span class="ayvo-sb-m">{e(m["label"])}</span><span class="ayvo-sb-track"><span class="ayvo-sb-bar ayvo-sb-w{round(m["crates"] / top * 20)}"></span></span><span class="ayvo-sb-v">{e(m["text"])}</span></li>'
        for m in S["months"]
    )
    nxt = "".join(f"<li>{e(x)}</li>" for x in S["next"])
    supply = head(t("pv_tab_supply")) + f"""<p class="ayvo-pd-k ayvo-pd-gap">{t('pv_supply_rules')}</p><ul class="ayvo-pd-list">{rules}</ul>
            <ul class="ayvo-pd-kpis"><li><p class="ayvo-pd-num">{e(S['perMonth'])}</p><p class="ayvo-pd-k">{t('pv_supply_total')}</p></li></ul>
            <p class="ayvo-pd-k ayvo-pd-gap">{e(S['planTitle'])} <span class="ayvo-pd-badge ayvo-pd-badge-plan">{e(S['planBadge'])}</span></p><ul class="ayvo-pd-chips">{nxt}</ul>
            <p class="ayvo-pd-k ayvo-pd-gap">{t('pv_supply_month')}</p><ul class="ayvo-sb">{bars}</ul>
            <p class="ayvo-pd-note">{t('pv_supply_note')}</p>"""
    assumptions = "".join(f"<li><span>{t(k)}</span><span>{e(v)}</span></li>" for k, v in V["assumptions"])
    report = head(t("pv_report_h")) + f"""<p class="ayvo-pd-p">{t('pv_report_p')}</p>
            <a class="ayvo-pd-export" href="/assets/demo/ayvo-esg-report-{cur.lang}.csv" download>{t('pv_export')}</a>
            <details class="ayvo-pd-method"><summary>{t('pv_method')}</summary><p>{t('pv_method_p')}</p><ul class="ayvo-pd-assume">{assumptions}</ul></details>"""
    write_report_csv(V)
    panels = {
        "hotels": f"""<div class="ayvo-pd-head"><div><h3 class="ayvo-pd-h">{e(o['title'])}</h3><p class="ayvo-pd-intro">{e(o['count'])}</p></div></div><ul class="ayvo-pd-list">{hotels}</ul><p class="ayvo-pd-note">{t('pv_asof')} {t('pv_aurora_note')}</p>""",
        "deliveries": f"""<div class="ayvo-pd-head"><div><p class="ayvo-pd-eyebrow">{e(d['hotel'])}</p><h3 class="ayvo-pd-h">{e(d['current'])}</h3></div></div><ul class="ayvo-pd-list">{current}</ul>
            <p class="ayvo-pd-k ayvo-pd-gap">{e(d['planTitle'])} <span class="ayvo-pd-badge ayvo-pd-badge-plan">{e(d['planBadge'])}</span></p><ul class="ayvo-pd-chips">{plan}</ul>
            <p class="ayvo-pd-k ayvo-pd-gap">{e(d['history'])}</p><ul class="ayvo-pd-list">{past}</ul>""",
        "supply": supply,
        "circ": circ,
        "esg": esg,
        "report": report,
    }
    names = {**P["nav"], "supply": T["pv_tab_supply"], "circ": T["pv_tab_circ"], "esg": T["pv_tab_esg"], "report": T["pv_tab_report"]}
    tabs = "".join(
        f'<button type="button" role="tab" id="pd-tab-{v}" aria-controls="pd-{v}" aria-selected="{str(i == 0).lower()}" tabindex="{0 if i == 0 else -1}">{e(names[v])}</button>'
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
                <span class="ayvo-pd-demo">{t('pv_label')}</span>
              </div>
              <div class="ayvo-pd-body">{body}</div>
            </div>
          </div>
          {methodology_details()}
        </div>
      </section>"""


def chart(V: dict) -> str:
    """Monthly CO₂e, original system vs. AYVO: grouped bars on one axis, legend, a tooltip per month
    (hit area over the whole month), and the same numbers as a table (dataviz rules; palette validated:
    #b7793a / #0d8a72 on white)."""
    months = V["months"]
    top = max(max(m["reference"], m["ayvo"]) for m in months)
    ymax = (int(top // 40) + 1) * 40
    W, H, L, B = 600, 240, 40, 28
    plot_h = H - B - 10
    gw = (W - L) / len(months)
    y = lambda v: 10 + plot_h * (1 - v / ymax)  # noqa: E731
    grid = "".join(
        f'<line x1="{L}" x2="{W}" y1="{y(v):.1f}" y2="{y(v):.1f}" class="ayvo-ch-grid"/><text x="{L - 6}" y="{y(v) + 4:.1f}" class="ayvo-ch-ax" text-anchor="end">{v}</text>'
        for v in range(0, ymax + 1, 40)
    )
    bars = []
    for i, m in enumerate(months):
        x0 = L + i * gw + gw * 0.14
        bw = gw * 0.34
        for j, (key, cls) in enumerate((("reference", "ayvo-ch-ref"), ("ayvo", "ayvo-ch-ayvo"))):
            v = m[key]
            bars.append(f'<rect x="{x0 + j * (bw + 2):.1f}" y="{y(v):.1f}" width="{bw:.1f}" height="{y(0) - y(v):.1f}" rx="3" class="{cls}"/>')
        tip = f"{m['label']} · {T['pv_legend_ref']}: {m['referenceText']} · {T['pv_legend_ayvo']}: {m['ayvoText']}"
        bars.append(f'<rect x="{L + i * gw:.1f}" y="10" width="{gw:.1f}" height="{plot_h}" class="ayvo-ch-hit"><title>{e(tip)}</title></rect>')
        bars.append(f'<text x="{L + i * gw + gw / 2:.1f}" y="{H - 8}" class="ayvo-ch-ax" text-anchor="middle">{e(m["label"])}</text>')
    rows = "".join(f"<tr><th scope=\"row\">{e(m['label'])}</th><td>{e(m['referenceText'])}</td><td>{e(m['ayvoText'])}</td></tr>" for m in months)
    return f"""<figure class="ayvo-ch">
              <figcaption><span class="ayvo-pd-k">{t('pv_trend')} (kg CO₂e)</span>
                <span class="ayvo-ch-legend"><span class="ayvo-ch-key ayvo-ch-key-ref"></span>{t('pv_legend_ref')}<span class="ayvo-ch-key ayvo-ch-key-ayvo"></span>{t('pv_legend_ayvo')}</span></figcaption>
              <svg viewBox="0 0 {W} {H}" role="img" aria-label="{a(T['pv_trend'])}">{grid}{''.join(bars)}</svg>
              <details class="ayvo-ch-table"><summary>{t('pv_table')}</summary>
                <table><thead><tr><th scope="col">{t('pv_month')}</th><th scope="col">{t('pv_legend_ref')}</th><th scope="col">{t('pv_legend_ayvo')}</th></tr></thead><tbody>{rows}</tbody></table>
              </details>
            </figure>"""


def write_report_csv(V: dict) -> None:
    """The downloadable sample report of the preview: one row per month and the year, same numbers."""
    head = [T["pv_month"], T["pv_delivered"], T["pv_returned"], T["pv_reused"], T["pv_completed"],
            f"{T['pv_ref']} (kg CO₂e)", f"{T['pv_ayvo']} (kg CO₂e)", f"{T['pv_diff']} (kg CO₂e; {T['pv_sign']})", f"{T['pv_plastic']} (kg; {T['pv_sign']})"]
    # Saving = original system − AYVO (negative = an increase); three decimals; the total row is computed
    # from unrounded values (owner review 2026-12-22).
    q = lambda x: '"' + str(x).replace('"', '""') + '"'  # noqa: E731
    lines = [T["pv_label"], f"{V['hotel']} · {V['period']}", ",".join(map(q, head))]
    for m in V["months"]:
        c = m["csv"]
        lines.append(",".join(map(q, [m["label"], m["delivered"], m["returned"], m["reused"], m["completed"],
                                      c["reference"], c["ayvo"], c["saving"], c["plastic"]])))
    tt = V["csvTotal"]
    lines.append(",".join(map(q, [T["pv_total"], tt["delivered"], tt["returned"], tt["reused"], tt["completed"],
                                  tt["reference"], tt["ayvo"], tt["saving"], tt["plastic"]])))
    path = os.path.join(SITE_DIR, "assets", "demo", f"ayvo-esg-report-{cur.lang}.csv")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        f.write("\r\n".join(lines) + "\r\n")



def status_section() -> str:
    items = "".join(f"<li>{t(k)}</li>" for k in AVAILABLE)
    return f"""      <section id="available" class="ayvo-section ayvo-bg-soft">
        <div class="ayvo-wrap">
          <h2 class="ayvo-tp-h ayvo-tp-h-sm ayvo-wordwrap">{t('tech_h')}</h2>
          <ul class="ayvo-tstat ayvo-tstat-grid">{items}</ul>
        </div>
      </section>"""


def tech_page() -> str:
    body = "\n".join([
        opening(),
        portal_demo(),
        planning_block(),
        status_section(),
        pilot_block(t("contact_h"), t("contact_lead"), ""),
    ])
    return page("technology", T["tech_title"], T["tech_desc"], body)
