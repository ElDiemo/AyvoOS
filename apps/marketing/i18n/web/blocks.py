"""Building blocks shared by the page types: sections, cards, the circular process, visuals."""

import math

from .context import *  # noqa: F401,F403 (shared helpers of the templates)
from .chrome import *  # noqa: F401,F403 (shared helpers of the templates)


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
            {cta_btns((cta or t('cta_segment'), '/contact/' + (f'?area={mail_subject}' if mail_subject else '')), None, dark=True)}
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


def visual(vid: str, fallback: str = "", cls: str = "") -> str:
    """A delivered visualisation (labelled), else the fallback (a real photo or the reserved area)."""
    v = VISUALS[vid]
    if not os.path.exists(os.path.join(SITE_DIR, v["file"])):
        return fallback
    mobile = os.path.exists(os.path.join(SITE_DIR, v["mobile"]))
    img = f"""<img src="/{v['file']}"{{srcset}} width="{v['width']}" height="{v['height']}" loading="lazy" decoding="async" alt="{a(T['vis_alt_' + vid.replace('-', '_')])}" />"""
    if mobile and v.get("mobile_crop"):
        # Its own phone crop (whole bottles, logo, pumps, lock): art direction, shown uncropped below 960 px.
        mw, mh = v["mobile_size"]
        media = f'<picture><source media="(max-width: 960px)" srcset="/{v["mobile"]}" width="{mw}" height="{mh}" />{img.format(srcset="")}</picture>'
        cls = f"{cls} ayvo-visual-art".strip()
    else:
        srcset = f' srcset="/{v["mobile"]} {v["width"] // 2}w, /{v["file"]} {v["width"]}w" sizes="(max-width: 860px) 100vw, 50vw"' if mobile else ""
        media = img.format(srcset=srcset)
    return f"""<figure class="ayvo-visual {cls}">
            {media}
            <figcaption class="ayvo-visual-label">{t(v.get('label_key', 'vis_label'))}</figcaption>
          </figure>"""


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


def ring() -> str:
    """The closed loop as an SVG on a dark panel: numbered stations, arcs with arrowheads showing the
    direction, labels inside the drawing area in every language (classes only, no inline styles)."""
    labels = [T[h] for h, _ in PROCESS]
    n, cx, cy, r, gap = len(labels), 260, 260, 168, 0.22
    angle = [-math.pi / 2 + i * 2 * math.pi / n for i in range(n)]
    pt = lambda a, rad=r: (cx + rad * math.cos(a), cy + rad * math.sin(a))  # noqa: E731
    parts = []
    for i in range(n):
        a0, a1 = angle[i] + gap, angle[(i + 1) % n] - gap + (2 * math.pi if i == n - 1 else 0)
        (x0, y0), (x1, y1) = pt(a0), pt(a1)
        deg = math.degrees(a1) + 90
        parts.append(
            f'<path class="ayvo-ring-arc" d="M{x0:.1f} {y0:.1f} A{r} {r} 0 0 1 {x1:.1f} {y1:.1f}" />'
            f'<path class="ayvo-ring-head" d="M-5 -6 L6 0 L-5 6 Z" transform="translate({x1:.1f} {y1:.1f}) rotate({deg:.1f})" />'
        )
    lo, hi = cx - r - 40, cx + r + 40
    for i, lab in enumerate(labels):
        x, y = pt(angle[i])
        c = math.cos(angle[i])
        tx, ty = pt(angle[i], r + 46)
        anchor = "middle" if abs(c) < 0.3 else ("start" if c > 0 else "end")
        if abs(c) < 0.3:
            ty += -4 if math.sin(angle[i]) < 0 else 14
        # The drawing is as wide as this language's labels need (about 12 units per character).
        w = 12 * len(lab)
        left = tx - w if anchor == "end" else tx - w / 2 if anchor == "middle" else tx
        lo, hi = min(lo, left - 12), max(hi, left + w + 12)
        parts.append(
            f'<circle class="ayvo-ring-node" cx="{x:.1f}" cy="{y:.1f}" r="26" />'
            f'<text class="ayvo-ring-num" x="{x:.1f}" y="{y + 6:.1f}" text-anchor="middle">{i + 1:02d}</text>'
            f'<text class="ayvo-ring-label" x="{tx:.1f}" y="{ty + 5:.1f}" text-anchor="{anchor}">{e(lab)}</text>'
        )
    half = max(cx - lo, hi - cx)  # centred on the loop, as wide as the longest side needs
    lo, hi = cx - half, cx + half
    return f"""<div class="ayvo-ringpanel">
            <svg class="ayvo-ring" viewBox="{lo:.0f} 18 {hi - lo:.0f} 444" role="img" aria-label="{a(T['ring_aria'] + ': ' + ', '.join(labels))}">
            <circle class="ayvo-ring-track" cx="{cx}" cy="{cy}" r="{r}" />
            <circle class="ayvo-ring-glow" cx="{cx}" cy="{cy}" r="{r - 52}" />
            <text class="ayvo-ring-center" x="{cx}" y="{cy + 4}" text-anchor="middle">AYVO</text>
            <text class="ayvo-ring-sub" x="{cx}" y="{cy + 32}" text-anchor="middle">{e(T['slogan'])}</text>
            {''.join(parts)}
          </svg>
          </div>"""


def seg_hero(slug: str, k: str, p: str, cta: str, tag: str) -> str:
    """A segment's hero: its line motif, the copy and its reserved photo area."""
    return f"""      <section id="top" class="ayvo-subhero ayvo-subhero-seg">
        <div class="ayvo-wrap ayvo-subhero-grid">
          <div class="ayvo-subhero-in">
            <p class="ayvo-subhero-k">{icon(slug, 'ayvo-icon ayvo-icon-hero')}{t('s_' + k)} · {t('s_' + k + '_sub')}<span class="ayvo-tag ayvo-tag-onDark">{tag}</span></p>
            <h1 class="ayvo-display ayvo-subhero-h1 ayvo-wordwrap"><span>{t(p + '_hero_h1a')}</span> <span class="ayvo-display-gold">{t(p + '_hero_h1b')}</span></h1>
            <p class="ayvo-subhero-lead">{t(p + '_hero_lead')}</p>
            {cta}
          </div>
          {visual(slug + '-hero', '', 'ayvo-visual-hero')}
        </div>
      </section>"""


def trio(items: list[tuple[str, str]]) -> str:
    """Three statements side by side, divided by hairlines (no boxes)."""
    lis = "".join(f'<li><h3 class="ayvo-trio-h">{h}</h3><p class="ayvo-trio-p">{p}</p></li>' for h, p in items)
    return f'<ul class="ayvo-trio">{lis}</ul>'


def segment_list(exclude: str = "hospitality") -> str:
    """The other segments as one typographic list: the same infrastructure in other environments."""
    rows = "".join(
        f'<li><a class="ayvo-seg" href="{url(s)}">{icon(s, "ayvo-seg-icon")}<strong class="ayvo-seg-name">{t("s_" + s)}</strong>'
        f'<span class="ayvo-seg-sub">{t("s_" + s + "_sub")}</span><span class="ayvo-seg-p">{t("hosp_hero_lead" if s == "hospitality" else "c_" + s)}</span>'
        f'<span class="ayvo-arrow" aria-hidden="true">→</span></a></li>'
        for s in SECTORS if s != exclude
    )
    return f'<ul class="ayvo-seglist">{rows}</ul><p class="ayvo-note ayvo-muted">{t("pilot_badge")}</p>'


def audiences(cls: str = "") -> str:
    """What each team of a hotel group receives (procurement, sustainability, operations, management)."""
    items = "".join(
        f'<li><p class="ayvo-aud-k">{t(f"aud_{k}_h")}</p><p class="ayvo-aud-p">{t(f"aud_{k}_p")}</p></li>'
        for k in ("proc", "sus", "ops", "exec")
    )
    return section("teams", f"""{head2(t('aud_k'), t('aud_h'))}
          <ul class="ayvo-aud">{items}</ul>""", cls)


FAQ_GROUPS = (("proc", ("fee", "brand", "cert", "pilot")), ("hk", ("exch", "scan", "lock", "store", "collect")), ("mgmt", ("mat", "fill", "deliv", "trace")))


def faq_block() -> str:
    """Hospitality questions by team (owner 2026-12-22): only statements the site already documents;
    native <details>, no script."""
    groups = "".join(
        f"""<div class="ayvo-faq-group"><h3 class="ayvo-faq-gh">{t('faq_g_' + g)}</h3>"""
        + "".join(f'<details class="ayvo-faq"><summary>{t(f"faq_{q}_q")}</summary><p>{t(f"faq_{q}_a")}</p></details>' for q in qs)
        + "</div>"
        for g, qs in FAQ_GROUPS
    )
    return section("faq", f"""{head2(t('faq_k'), t('faq_h'))}<div class="ayvo-faq-groups">{groups}</div>""")


def demo_url() -> str:
    """The bottle passport demo in the visitor's language (demo.js validates ?lang=)."""
    return f"/demo/?lang={cur.lang}"


def collection_media() -> str:
    """Hospitality collections (owner 2026-12-22): one picture area for Essential, Premium and
    Signature; Premium shows by default, the names choose (site.js); without JS Premium stays."""
    figs = "".join(
        f'<div class="ayvo-collmedia-item{" is-active" if n == "premium" else ""}" data-coll="{n}">{visual("collection-" + n)}</div>'
        for n in ("essential", "premium", "signature")
    )
    return f'<div class="ayvo-collmedia" data-coll-media>{figs}</div>'


def planning_block(key: str = "") -> str:
    """Intelligent supply planning (owner 2026-12-22): AYVO's planning approach in three phases, with
    the segment's own operating units in phase 1. AYVO OS keeps the plans, deliveries and returns this
    rests on; no automatic consumption forecast is claimed (doc 032)."""
    first = T[f"sp_1p_{key}"] if key and f"sp_1p_{key}" in T else T["sp_1p"]
    steps = "".join(
        f'<li><span class="ayvo-sp-n">0{i}</span><h3 class="ayvo-sp-h">{t(f"sp_{i}h")}</h3><p class="ayvo-p ayvo-muted">{e(first) if i == 1 else t(f"sp_{i}p")}</p></li>'
        for i in (1, 2, 3)
    )
    return section(
        "planning",
        f"""{head2(t('sp_k'), t('sp_h'))}<p class="ayvo-lead ayvo-p ayvo-muted ayvo-sp-lead">{t('sp_lead')}</p>
          <ol class="ayvo-sp">{steps}</ol>
          <p class="ayvo-sp-note">{t('sp_note')}</p>""",
        "ayvo-editorial",
    )


def methodology_details() -> str:
    """How the environmental impact is calculated (CO₂e model v0.1): the elements and the reference
    methodologies as plain text – no coefficients, certification or guaranteed saving."""
    items = "".join(f"<li>{t('em_' + k)}</li>" for k in ("ref", "cycles", "pack", "wash", "energy", "transport", "life", "factors", "measured"))
    return f"""<details class="ayvo-em">
            <summary>{t('em_h')}</summary>
            <p class="ayvo-p">{t('em_intro')}</p>
            <ul class="ayvo-em-list">{items}</ul>
            <p class="ayvo-em-k">{t('em_refs_h')}</p>
            <p class="ayvo-em-refs">{t('em_refs')}</p>
            <p class="ayvo-em-note">{t('em_note')}</p>
          </details>"""
