"""Privacy notice – DRAFT for legal review (owner 2026-12-22): what the enquiry form and the opt-in
analytics really do (ADR 0054, ADR 0040 amendment). Shown with a visible draft label, not in the
sitemap until a lawyer has approved it; the consent texts themselves are unchanged."""

from .context import *  # noqa: F401,F403 (shared helpers of the templates)
from .chrome import *  # noqa: F401,F403 (shared helpers of the templates)
from .blocks import *  # noqa: F401,F403 (shared helpers of the templates)

PARTS = ("controller", "enquiry", "security", "retention", "processors", "analytics", "rights")


def privacy_page() -> str:
    hero = subhero(t("pp_link"), t("pp_h1a"), t("pp_h1b"), t("pp_lead"), f'<p class="ayvo-tag ayvo-tag-onDark">{t("pp_draft")}</p>')
    items = "".join(
        f'<div class="ayvo-pp-part"><h2 class="ayvo-pp-h">{t(f"pp_{k}_h")}</h2><p class="ayvo-p">{t(f"pp_{k}_p")}</p></div>'
        for k in PARTS
    )
    body = "\n".join([hero, section("notice", f'<div class="ayvo-pp">{items}</div>')])
    return page("privacy", T["pp_title"], T["pp_desc"], body, noindex=True)  # draft until legal approval
