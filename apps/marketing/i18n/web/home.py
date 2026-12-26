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
            <div><p class="ayvo-lead ayvo-p ayvo-muted">{t('sys_lead')}</p></div>
          </div>
          <p class="ayvo-eyebrow ayvo-mt48">{t('loop_k')}</p>
          {unified_loop()}""",
    )
    # 3. Hospitality, dominant, with the three collections
    st = SECTION_T[cur.lang]
    soap, gel, sh, co, lo = (e(st[k]) for k in ("soap", "gel", "shampoo", "cond", "lotion"))
    # The same collections data as Hospitality (its photos are there; the homepage stays compact).
    coll = "".join(
        f'<li><strong>{n}</strong><span>{items}</span></li>'
        for n, items in [
            ("Essential", f"{soap} · Hair &amp; Body Wash"),
            ("Premium", f"{soap} · {gel} · {sh} · {co}"),
            ("Signature", f"Premium + {lo}"),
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
            {checklist([t('hosp_b5'), t('hosp_b6')])}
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
        f"""{head2(t('sol_k'), t('sol_h'))}
          {segment_list()}""",
        "ayvo-bg-soft ayvo-compact",
    )
    # 5. Product & design: one large picture, the product's qualities as a list, the next packaging apart
    feats = "".join(
        f'<li><h3>{t(h)}</h3><p>{t(p)}</p></li>'
        for h, p in [("prod_1k", "prod_1p"), ("prod_3k", "prod_3p"), ("prod_4k", "prod_4p")]
    )
    product = section(
        "product",
        f"""<div class="ayvo-prod">
            <div class="ayvo-prod-media">{visual('exchange')}</div>
            <div class="ayvo-prod-text">
              {head2(t('prod_k'), t('prod_h'))}
              <ul class="ayvo-feats ayvo-feats-1">{feats}</ul>
            </div>
          </div>""",
        "ayvo-editorial ayvo-compact",
    )
    # 6. AYVO OS (owner 2026-12-22): one compact section with a real view of the model portal
    #    (Circularity + the monthly crates chart, captured from the Technology preview, labelled
    #    illustrative in the picture itself); the CTA opens the interactive preview.
    os_w, os_h = OS_VISUAL[cur.lang]
    os_items = checklist([t(f"os_b{i}") for i in range(1, 5)])
    ayvo_os = section(
        "ayvo-os",
        f"""<div class="ayvo-os">
            <div class="ayvo-os-text">
              <p class="ayvo-eyebrow">{t('os_k')}</p>
              <h2 class="ayvo-display ayvo-display-sm ayvo-wordwrap">{t('os_h_a')} <span class="ayvo-gold">{t("os_h_b")}</span></h2>
              <p class="ayvo-p ayvo-muted">{t('os_p')}</p>
              {os_items}
              <div class="ayvo-cta"><a href="{url('technology')}#portal" class="ayvo-btn primary">{t('os_cta')}{arrow()}</a></div>
            </div>
            <figure class="ayvo-os-media"><img src="/assets/img/os/ayvo-os-portal-{cur.lang}.webp" width="{os_w}" height="{os_h}" loading="lazy" decoding="async" alt="{a(T['os_alt'])}" /></figure>
          </div>""",
        "ayvo-bg-soft ayvo-compact",
    )
    # 7. European operations, with For Groups and Innovation & Partnerships
    deliveries = hotel_sections(cur.lang).split('<section id="deliveries"', 1)[1]
    deliveries = deliveries.replace(' class="ayvo-section ayvo-darkband">', ' class="ayvo-section ayvo-darkband ayvo-europe">', 1)
    europe = '      <section id="europe"' + deliveries
    europe = europe.rstrip()
    assert europe.endswith("</section>")
    europe = europe[: -len("</section>")] + "\n      </section>"
    # 8. Contact: the closing chord of the original homepage, light
    contact = f"""      <section id="contact" class="ayvo-section ayvo-closing-light">
        <div class="ayvo-wrap ayvo-center ayvo-max760">
          <p class="ayvo-closing-slogan">{t('slogan')}</p>
          <h2 class="ayvo-display ayvo-display-sm ayvo-wordwrap">{t('contact_h')}</h2>
          <p class="ayvo-p ayvo-muted">{t('contact_lead')}</p>
          {cta_btns((t('cta_hosp'), '/contact/?area=hospitality'), (t('cta_segment'), '/contact/'))}
        </div>
      </section>"""
    body = "\n".join([hero, system, hosp, solutions, product, ayvo_os, standard_section(), europe, contact])
    return page("home", T["home_title"], T["home_desc"], body, preload_hero=True)
