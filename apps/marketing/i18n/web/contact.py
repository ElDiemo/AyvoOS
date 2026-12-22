"""Contact: the enquiry form (ADR 0054) and the pages a plain form post lands on."""

from .context import *  # noqa: F401,F403 (shared helpers of the templates)
from .chrome import *  # noqa: F401,F403 (shared helpers of the templates)
from .blocks import *  # noqa: F401,F403 (shared helpers of the templates)


def contact_page() -> str:
    hero = subhero(t("contact"), t("contact_h1a"), t("contact_h1b"), t("contact_page_lead"), "")
    opts = "".join(f'<option value="{s}">{t("s_" + SECTOR_KEY[s])}</option>' for s in SECTORS)
    opts += f'<option value="groups">{t("groups")}</option><option value="other">{t("f_other")}</option>'

    def fld(id_: str, label: str, inp: str, req: bool = False, hint: str = "", cls: str = "") -> str:
        star = f' <span class="ayvo-req" aria-hidden="true">*</span>' if req else ""
        h = f'<span class="ayvo-hint" id="{id_}-hint">{hint}</span>' if hint else ""
        return f'<div class="ayvo-field {cls}" data-field="{id_}"><label for="{id_}">{label}{star}</label>{inp}{h}<span class="ayvo-err" id="{id_}-err" hidden></span></div>'

    data = " ".join(
        f'data-{k}="{a(v)}"'
        for k, v in [
            ("thanks", url("contact/thanks")),
            ("sending", T["f_sending"]),
            ("err-required", T["f_err_required"]),
            ("err-email", T["f_err_email"]),
            ("err-privacy", T["f_err_privacy"]),
            ("err-invalid", T["f_err_invalid"]),
            ("err-check", T["f_err_check"]),
            ("err-token", T["f_err_token"]),
            ("err-rate", T["f_err_rate"]),
            ("err-unavailable", T["f_err_unavailable"]),
        ]
    )
    # Posted to the enquiry intake (ADR 0054). Without JavaScript the plain post has no time-trap
    # token and lands on the localised error page, which offers the e-mail address instead.
    form = f"""<form class="ayvo-form" data-enquiry novalidate method="post" action="/enquiry" {data}>
            <input type="hidden" name="lang" value="{cur.lang}" />
            <input type="hidden" name="token" value="" />
            <div class="ayvo-hp" aria-hidden="true"><label for="f-website">{t('f_honeypot')}</label><input id="f-website" name="website" tabindex="-1" autocomplete="off" /></div>
            <div class="ayvo-form-grid">
              {fld('f-segment', t('f_segment'), f'<select id="f-segment" name="segment" required><option value="">{t("f_choose")}</option>{opts}</select>', True)}
              {fld('f-country', t('f_country'), '<input id="f-country" name="country" autocomplete="country-name" required />', True)}
              {fld('f-org', t('f_org'), '<input id="f-org" name="organisation" autocomplete="organization" required />', True)}
              {fld('f-sites', t('f_sites'), '<input id="f-sites" name="sites" inputmode="numeric" />')}
              {fld('f-rooms', t('f_rooms'), '<input id="f-rooms" name="rooms" inputmode="numeric" />', cls='ayvo-only-hosp')}
              {fld('f-size', t('f_size'), '<input id="f-size" name="size" aria-describedby="f-size-hint" />', hint=t('f_size_hint'), cls='ayvo-only-other')}
              {fld('f-name', t('f_name'), '<input id="f-name" name="name" autocomplete="name" required />', True)}
              {fld('f-email', t('f_email'), '<input id="f-email" name="email" type="email" autocomplete="email" required />', True)}
              {fld('f-phone', t('f_phone'), '<input id="f-phone" name="phone" type="tel" autocomplete="tel" />')}
              {fld('f-message', t('f_message'), '<textarea id="f-message" name="message" rows="5" aria-describedby="f-message-hint"></textarea><span class="ayvo-hint" id="f-message-hint">' + t('f_message_hint') + '</span>', cls='ayvo-field-wide')}
            </div>
            <div class="ayvo-field ayvo-field-check" data-field="f-privacy"><input id="f-privacy" name="privacy" type="checkbox" required /><label for="f-privacy">{t('f_privacy').replace('{link}', f'<a class="ayvo-textlink-dark" href="{url("privacy")}">{t("f_privacy_link")}</a>')}</label><span class="ayvo-err" id="f-privacy-err" hidden></span></div>
            <p class="ayvo-form-status" role="alert" data-form-status hidden></p>
            <div class="ayvo-cta"><button type="submit" class="ayvo-btn primary">{t('f_submit')}{arrow()}</button></div>
            <p class="ayvo-note ayvo-muted">{t('f_note')} <a class="ayvo-textlink-dark" href="{url('privacy')}">{t('pp_link')}</a></p>
          </form>"""
    body = "\n".join([
        hero,
        section("enquiry", f"""<div class="ayvo-contact">
            <div>{form}</div>
            <aside class="ayvo-contact-aside">
              <p class="ayvo-eyebrow">{t('contact')}</p>
              <p class="ayvo-p">{t('f_direct')} <a href="mailto:hello@ayvo.co">hello@ayvo.co</a></p>
              <p class="ayvo-p ayvo-muted">{t('contact_company')}</p>
              <div class="ayvo-scope" role="note"><p class="ayvo-p">{t('pilot_note')}</p></div>
            </aside>
          </div>"""),
    ])
    return page("contact", T["contact_title"], T["contact_desc"], body)


def result_page(ok: bool) -> str:
    """Where a plain (no-JavaScript) form post lands: received, or not received (ADR 0054)."""
    key = "thanks" if ok else "error"
    links = cta_btns((t("back_home"), url("home")), None, dark=True) if ok else cta_btns(
        (t("back_contact"), url("contact")), None, dark=True)
    lead = t(f"{key}_p") + ("" if ok else ' <a class="ayvo-textlink-dark" href="mailto:hello@ayvo.co">hello@ayvo.co</a>')
    body = subhero(t("contact"), t(f"{key}_h1a"), t(f"{key}_h1b"), lead, links)
    return page(f"contact/{key}", T[f"{key}_title"], T[f"{key}_title"], body, noindex=True)
