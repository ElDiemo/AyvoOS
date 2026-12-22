"""The AYVO Standard – Quality, Compliance & Sustainability (owner 2026-12-21).

Six pillars with their own thin-line pictograms on the black-and-gold band, linked to AYVO OS,
environmental reporting and the collections. The certification row is rendered only from VERIFIED
entries of certifications.json with complete evidence; nothing unverified is ever shown.
"""

import datetime
import math
import os

from .context import *  # noqa: F401,F403 (shared helpers of the templates)
from .context import SITE_DIR, _load
from .chrome import *  # noqa: F401,F403
from .blocks import *  # noqa: F401,F403

# Own pictograms: 40×40, 1.3 px gold line, no fill (dots only where a mark needs one).
_STARS = "".join(
    f'<circle class="ayvo-std-dot" cx="{20 + 11 * math.cos(i * math.pi / 6):.1f}" cy="{20 + 11 * math.sin(i * math.pi / 6):.1f}" r="1.4" />'
    for i in range(12)
)
PICTOGRAMS = {
    "circular": '<path d="M30.5 14.5A12 12 0 0 0 9.2 16.8"/><path d="M9.5 25.5a12 12 0 0 0 21.3-2.3"/><path d="M8.6 10.6v6.6h6.6"/><path d="M31.4 29.4v-6.6h-6.6"/>',
    "traceability": '<rect x="8" y="8" width="9" height="9" rx="1"/><rect x="23" y="8" width="9" height="9" rx="1"/><rect x="8" y="23" width="9" height="9" rx="1"/><path d="M23 23h3v3M29.5 23H32M23 29.5V32h3M29 29h3v3"/>',
    "reporting": '<path d="M7 33h26"/><path d="M12 33v-7M18 33V22M24 33V19"/><path d="M27 17c0-6 3.6-9.5 8-10 .4 6-3 9.6-8 10zM27 17l5.5-6"/>',
    "safety": '<path d="M20 6.5l11 4v8.7c0 7-4.7 12-11 14.8-6.3-2.8-11-7.8-11-14.8v-8.7l11-4z"/><path d="M15 20.2l3.8 3.8 6.8-7.6"/>',
    "formulations": '<path d="M20 6c5.3 7 9 12.1 9 17a9 9 0 0 1-18 0c0-4.9 3.7-10 9-17z"/><circle cx="16.8" cy="23.6" r="1.8"/><circle cx="23" cy="27.2" r="1.5"/><path d="M18.4 24.5l3.2 1.8"/>',
    "europe": _STARS,
}
PILLARS = ["circular", "traceability", "reporting", "safety", "formulations", "europe"]


def pictogram(key: str) -> str:
    return f'<svg class="ayvo-std-icon" viewBox="0 0 40 40" aria-hidden="true">{PICTOGRAMS[key]}</svg>'


KINDS = ("product", "supplier", "ayvo")  # "legal" requirements are never shown as a certification
REQUIRED = ["subject", "holder", "certificate_number", "scope", "valid_until", "verification_url", "verified_by", "verified_at", "logo", "logo_permission"]


def verified_certifications() -> list[dict]:
    """Only verified entries with complete, current evidence; an incomplete one stops the build."""
    out = []
    today = datetime.date.today().isoformat()
    for c in _load("certifications.json")["certifications"]:
        if c.get("status") != "verified":
            continue
        if c.get("kind") not in KINDS:
            raise SystemExit(f"certification {c['id']}: kind must be one of {KINDS} (a legal requirement is not a badge)")
        ev = c.get("evidence") or {}
        missing = [k for k in REQUIRED if not ev.get(k)]
        if missing:
            raise SystemExit(f"certification {c['id']}: verified without {missing}")
        if not ev["verification_url"].startswith("https://"):
            raise SystemExit(f"certification {c['id']}: verification_url must be https")
        if ev["valid_until"] < today:
            raise SystemExit(f"certification {c['id']}: expired {ev['valid_until']} – set it back to not_verified")
        if not os.path.isfile(os.path.join(SITE_DIR, "assets", "img", "certifications", ev["logo"])):
            raise SystemExit(f"certification {c['id']}: logo file missing")
        out.append(c)
    return out


def certifications_block() -> str:
    certs = verified_certifications()
    if not certs:
        return ""  # nothing verified: nothing shown (no placeholder, no names, no badges)
    items = "".join(
        f"""<li class="ayvo-cert">
              <img src="/assets/img/certifications/{a(c['evidence']['logo'])}" alt="{a(c['name'])}" width="96" height="96" loading="lazy" />
              <div><strong>{e(c['name'])}</strong>
                <span class="ayvo-cert-kind">{t('std_cert_kind_' + c['kind'])} · {e(c['evidence']['subject'])}</span>
                <span>{t('std_cert_holder')}: {e(c['evidence']['holder'])}</span>
                <span>{t('std_cert_scope')}: {e(c['evidence']['scope'])}</span>
                <span>{t('std_cert_no')}: <a href="{a(c['evidence']['verification_url'])}">{e(c['evidence']['certificate_number'])}</a></span>
                <span>{t('std_cert_valid')}: {e(c['evidence']['valid_until'])}</span></div>
            </li>"""
        for c in certs
    )
    return f"""<div class="ayvo-certs"><p class="ayvo-eyebrow ayvo-eyebrow-light">{t('std_cert_k')}</p><ul class="ayvo-cert-list">{items}</ul></div>"""


def standard_section() -> str:
    pillars = "".join(
        f'<li class="ayvo-std-pillar">{pictogram(k)}<h3 class="ayvo-std-h">{t(f"std_{k}_h")}</h3><p class="ayvo-std-p">{t(f"std_{k}_p")}</p></li>'
        for k in PILLARS
    )
    links = "".join(
        f'<a class="ayvo-std-link" href="{href}"><strong>{t(f"std_{k}_h")}</strong><span>{t(f"std_{k}_p")}</span><span class="ayvo-arrow" aria-hidden="true">→</span></a>'
        for k, href in [("os", "/technology/#available"), ("env", "/technology/#planned"), ("coll", "/hospitality/#collections")]
    )
    return f"""      <section id="standard" class="ayvo-section ayvo-standard">
        <div class="ayvo-wrap">
          <div class="ayvo-std-head">
            <p class="ayvo-eyebrow ayvo-eyebrow-light">{t('std_k')}</p>
            <h2 class="ayvo-display ayvo-display-sm ayvo-wordwrap"><span>{t('std_h_a')}</span> <span class="ayvo-display-gold">{t('std_h_b')}</span></h2>
            <p class="ayvo-p">{t('std_lead')}</p>
          </div>
          <ul class="ayvo-std-grid">{pillars}</ul>
          <div class="ayvo-std-links"><p class="ayvo-eyebrow ayvo-eyebrow-light">{t('std_links_k')}</p><div class="ayvo-std-link-row">{links}</div></div>
          <div class="ayvo-std-docs">
            <div class="ayvo-std-docs-head"><p class="ayvo-eyebrow ayvo-eyebrow-light">{t('doc_k')}</p><h3 class="ayvo-std-docs-h">{t('doc_h')}</h3></div>
            <dl class="ayvo-std-docs-list">{''.join(f'<div><dt>{t(f"doc_{k}_h")}</dt><dd>{t(f"doc_{k}_p")}</dd></div>' for k in ("prod", "ayvo", "legal"))}</dl>
            <p class="ayvo-std-docs-note">{t('doc_note')}</p>
          </div>
          {certifications_block()}
          <p class="ayvo-std-note">{t('std_note')}</p>
        </div>
      </section>"""
