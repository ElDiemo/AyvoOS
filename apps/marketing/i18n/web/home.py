"""The homepage (8 blocks, owner 2026-12-21)."""

from .context import *  # noqa: F401,F403 (shared helpers of the templates)
from .chrome import *  # noqa: F401,F403 (shared helpers of the templates)
from .blocks import *  # noqa: F401,F403 (shared helpers of the templates)
from .standard import standard_section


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
            <p class="ayvo-hero-hotels">{t('hero_hotels')}</p>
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
          {trio([(t('sys_1k'), t('sys_1p')), (t('sys_2k'), t('sys_2p')), (t('sys_3k'), t('sys_3p'))])}
          <p class="ayvo-eyebrow ayvo-mt48">{t('loop_k')}</p>
          {unified_loop()}""",
    )
    # 3. Hospitality, dominant, with the three collections
    st = SECTION_T[cur.lang]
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
            {checklist([t('hosp_b2'), t('hosp_b3'), t('hosp_b5'), t('hosp_b6')])}
            <div class="ayvo-fee"><p class="ayvo-fee-h">{t('hosp_fee_h')}</p><p class="ayvo-fee-p">{t('hosp_fee_p')}</p></div>
            <p class="ayvo-eyebrow ayvo-eyebrow-light ayvo-mt24">{t('hosp_coll_k')}</p>
            <ul class="ayvo-colls">{coll}</ul>
            {cta_btns((t('hero_cta1'), '/hospitality/'), (t('cta_hosp'), '/contact/?area=hospitality'), dark=True)}
            <p class="ayvo-pilot-line">{t('hosp_pilot_short')}</p>
          </div>
        </div>
      </section>"""
    # 4. Solutions: the five other segments
    solutions = section(
        "solutions",
        f"""<div class="ayvo-split">
            <div>{head2(t('sol_k'), t('sol_h'))}</div>
            <div><p class="ayvo-lead ayvo-p ayvo-muted">{t('sol_lead')}</p></div>
          </div>
          {segment_list()}""",
        "ayvo-bg-soft",
    )
    # 5. Product & design: one large picture, the product's qualities as a list, the next packaging apart
    feats = "".join(
        f'<li><h3>{t(h)}</h3><p>{t(p)}</p></li>'
        for h, p in [("prod_1k", "prod_1p"), ("prod_3k", "prod_3p"), ("prod_4k", "prod_4p"),
                     ("sys_3k", "sys_3p"), ("proc_2h", "how_s2p"), ("proc_4h", "proc_4p")]
    )
    nxt = visual("translucent", "", "ayvo-visual-small")
    product = section(
        "product",
        f"""<div class="ayvo-prod">
            <div class="ayvo-prod-media">{visual('exchange')}</div>
            <div class="ayvo-prod-text">
              {head2(t('prod_k'), t('prod_h'))}
              <ul class="ayvo-feats">{feats}</ul>
              <a class="ayvo-textlink ayvo-textlink-dark" href="/hospitality/#collections">{t('hosp_coll_k')}: Essential · Premium · Signature{arrow()}</a>
            </div>
          </div>
          <div class="ayvo-next">{nxt}<div><p class="ayvo-eyebrow">{t('prod_next_k')}</p><p class="ayvo-next-p">{t('prod_next_p')}</p><p class="ayvo-note ayvo-muted">{t('prod_note')}</p></div></div>""",
        "ayvo-editorial",
    )
    # 6. Technology & impact
    ti = f"""      <section id="technology" class="ayvo-section ayvo-techlight">
        <div class="ayvo-wrap">
          <div class="ayvo-split">
            <div>
              <p class="ayvo-eyebrow">{t('ti_k')}</p>
              <h2 class="ayvo-display ayvo-display-sm ayvo-wordwrap">{t('ti_h')}</h2>
              <p class="ayvo-p ayvo-muted">{t('ti_lead')}</p>
              {cta_btns((t('tech_cta'), '/technology/'), None)}
            </div>
            {qr_visual()}
          </div>
          {trio([(t(k), t(v)) for k, v in [('ti_1k', 'ti_1p'), ('ti_2k', 'ti_2p'), ('ti_3k', 'ti_3p')]])}
        </div>
      </section>"""
    # 7. European operations, with For Groups and Innovation & Partnerships
    deliveries = hotel_sections(cur.lang).split('<section id="deliveries"', 1)[1]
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
    # 8. Contact: the closing chord of the original homepage, light
    contact = f"""      <section id="contact" class="ayvo-section ayvo-closing-light">
        <div class="ayvo-wrap ayvo-center ayvo-max760">
          <p class="ayvo-closing-slogan">{t('slogan')}</p>
          <h2 class="ayvo-display ayvo-display-sm ayvo-wordwrap">{t('contact_h')}</h2>
          <p class="ayvo-p ayvo-muted">{t('contact_lead')}</p>
          {cta_btns((t('cta_hosp'), '/contact/?area=hospitality'), (t('cta_segment'), '/contact/'))}
        </div>
      </section>"""
    body = "\n".join([hero, system, hosp, solutions, product, ti, standard_section(), europe, contact])
    return page("home", T["home_title"], T["home_desc"], body, preload_hero=True)
