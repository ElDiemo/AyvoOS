"""The six segment pages (one template, own texts per segment)."""

from .context import *  # noqa: F401,F403 (shared helpers of the templates)
from .chrome import *  # noqa: F401,F403 (shared helpers of the templates)
from .blocks import *  # noqa: F401,F403 (shared helpers of the templates)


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
            <div class="ayvo-panel"><p class="ayvo-eyebrow">{t('hosp_inc_k')}</p>{inc}</div>
          </div>""",
        )
        # Owner 2026-12-22: products and the price model early; deliveries after the technology.
        hs = hotel_sections(cur.lang, collection_media())
        collections, deliveries = hs.split('<section id="deliveries"', 1)
        deliveries = '<section id="deliveries"' + deliveries
        config = collections.rstrip() + "\n      " + fee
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
            {f'<p><a class="ayvo-textlink" href="{demo_url()}">{t("passport_link")}{arrow()}</a></p>' if is_h else ''}
          </div>
          {qr_visual()}
        </div>
      </section>"""
    if is_h:
        steps = "".join(f"<li>{t(f'hosp_pilot_s{i}')}</li>" for i in range(1, 4))
        pilot = f"""      <section id="pilot" class="ayvo-section ayvo-pilotband">
        <div class="ayvo-wrap">
          <p class="ayvo-eyebrow ayvo-eyebrow-light">{t('sec_pilot')}</p>
          <h2 class="ayvo-display ayvo-display-sm ayvo-wordwrap">{t('hosp_pilot_h')}</h2>
          <p class="ayvo-p">{t('hosp_pilot_p')}</p>
          <div class="ayvo-pilot-cols ayvo-pilot-cols-one">
            <div class="ayvo-pilot-card"><p class="ayvo-eyebrow ayvo-eyebrow-light">{t('hosp_pilot_steps_h')}</p><ol class="ayvo-steps">{steps}</ol></div>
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
          {segment_list(exclude=slug)}""",
        "ayvo-bg-soft",
    )
    planning = planning_block(k)
    if not is_h:
        blocks = [hero, intro, scenario, benefits, ops, planning, config, techb, pilot, others]
    else:
        # One section for what the hotel gains: "what matters", "how AYVO helps" and the benefits
        # said the same in three places (owner 2026-12-22); the solution text leads the four cards.
        gains = section(
            "benefits",
            f"""{head2(t('sec_benefits'), t('s_' + k))}
          <p class="ayvo-lead ayvo-p ayvo-muted ayvo-measure">{e(T['hosp_sol'])}</p>
          {cards([(e(T[f'hosp_ben{i}h']), e(T[f'hosp_ben{i}p'])) for i in range(1, 5)], cols=4, numbered=True)}""",
            "ayvo-bg-soft",
        )
        blocks = [hero, gains, config, ops, planning, techb, deliveries, faq_block(), pilot, others]
    return page(slug, T[f"{p}_title"], T[f"{p}_desc"], "\n".join(b for b in blocks if b))
