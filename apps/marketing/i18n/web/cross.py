"""The cross-cutting pages: How it works, Technology, For Groups, Innovation & Partnerships."""

from .context import *  # noqa: F401,F403 (shared helpers of the templates)
from .chrome import *  # noqa: F401,F403 (shared helpers of the templates)
from .blocks import *  # noqa: F401,F403 (shared helpers of the templates)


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
        audiences("ayvo-bg-soft"),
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
        pilot_block(t("innov_cta_h"), t("innov_lead"), "other", cta=t("cta_innov")),
    ])
    return page("innovation", T["innov_title"], T["innov_desc"], body)
