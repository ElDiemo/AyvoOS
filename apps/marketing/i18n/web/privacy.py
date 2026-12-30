"""Privacy notice – the public version (owner 2026-12-22): no draft label and no internal notes;
only facts verified from the infrastructure and the code (ADR 0054, ADR 0040 amendment). Open facts
and the lawyer's questions live in the non-public review package, not on this page."""

from .context import *  # noqa: F401,F403 (shared helpers of the templates)
from .chrome import *  # noqa: F401,F403 (shared helpers of the templates)
from .blocks import *  # noqa: F401,F403 (shared helpers of the templates)

PARTS = ("controller", "purposes", "data", "recipients", "transfers", "retention", "security", "cookies", "rights")


def privacy_page() -> str:
    hero = subhero(t("pp_link"), t("pp_h1a"), t("pp_h1b"), t("pp_lead"), "")
    items = "".join(
        f'<div class="ayvo-pp-part"><h2 class="ayvo-pp-h">{t(f"pp_{k}_h")}</h2><p class="ayvo-p">{t(f"pp_{k}_p")}</p></div>'
        for k in PARTS
    )
    items += f'<p class="ayvo-note ayvo-muted">{t("pp_updated")}</p>'
    body = "\n".join([hero, section("notice", f'<div class="ayvo-pp">{items}</div>')])
    return page("privacy", T["pp_title"], T["pp_desc"], body)
