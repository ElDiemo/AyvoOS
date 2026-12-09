"""Add the two homepage sections of 2026-12-09 (owner) to all 13 homepages.

Final direction: AYVO-2-MARKETING-SECTIONS-EDITORIAL-FINAL-20261209.png.
Usage (after generate.py): python3 -I -B sections.py <apps/marketing/site>
- "Collections" (#collections): a typographic overview in three columns, real HTML lists, thin
  rules — no cards, pictures, icons, logos or labels;
- below it "European deliveries" (#deliveries): a short text with the enquiry link of the existing
  contact on the left, a compact map on the right, the countries under the map. The number, the
  highlight and the list only from delivery_countries.json — empty: the headquarters only (no
  number, no empty list, never a placeholder).
Inserted once right after "Why AYVO" (#why), before the existing pilot block, and replaced in
place on later runs; every other block of the homepages stays as it is. Works without scripts.
"""

import html
import json
import os
import re
import subprocess
import sys
from urllib.parse import quote

sys.path.insert(0, os.path.dirname(__file__))
from sections_texts import T  # noqa: E402
from translations import PATHS  # noqa: E402

SITE = sys.argv[1]
ORDER = ["en", "cs", "de", "fr", "es", "it", "pl", "nl", "sv", "da", "nb", "pt", "fi"]
HOME_FILE = {l: ("index.html" if PATHS[l] == "/" else PATHS[l].strip("/") + "/index.html") for l in ORDER}

LIST = json.load(open(os.path.join(os.path.dirname(__file__), "delivery_countries.json"), encoding="utf-8"))
COUNTRIES = LIST["countries"]
assert not COUNTRIES or LIST["source"], "delivery countries need their approved source"

e = lambda s: html.escape(s, quote=False)  # noqa: E731
a = lambda s: html.escape(s, quote=True)  # noqa: E731


def country_names(lang: str) -> list[str]:
    """The verified countries in this language (the platform's CLDR names), alphabetical."""
    if not COUNTRIES:
        return []
    codes = json.dumps([c["alpha2"] for c in COUNTRIES])
    js = (
        f"const n=new Intl.DisplayNames([{json.dumps(lang)}],{{type:'region'}});"
        f"const l={codes}.map(c=>n.of(c));"
        f"console.log(JSON.stringify(l.sort(new Intl.Collator({json.dumps(lang)}).compare)))"
    )
    return json.loads(subprocess.run(["node", "-e", js], check=True, capture_output=True, text=True).stdout)


def deliver_heading(lang: str, n: int) -> str:
    """"We deliver to <gold>N countries.</gold>" in this language (its plural)."""
    t = T[lang]
    if n == 1:
        form = t["deliver_one"]
    elif lang == "pl" and n % 10 in (2, 3, 4) and n % 100 not in (12, 13, 14):
        form = t["deliver_few"]
    else:
        form = t["deliver_many"]
    before, after = form.split("{n}")
    return f'{e(before)}<span class="ayvo-display-gold">{n}{e(after)}</span>'


def column(key: str, items: list[str]) -> str:
    lis = "".join(f"<li>{x}</li>" for x in items)
    return f"""<div class="ayvo-column" data-collection="{key.lower()}">
              <h3 class="ayvo-column-title">{key}</h3>
              <ul class="ayvo-plainlist">{lis}</ul>
            </div>"""


def sections(lang: str) -> str:
    t = T[lang]
    soap, gel, shampoo, cond = e(t["soap"]), e(t["gel"]), e(t["shampoo"]), e(t["cond"])
    lotion = f'{e(t["lotion"])} <span class="ayvo-avail">({e(t["avail"])})</span>'
    names = country_names(lang)
    if names:
        heading = deliver_heading(lang, len(names))
        lead = f'\n            <p class="ayvo-p ayvo-muted">{e(t["hq_sentence"])}</p>'
        items = "".join(f"<li>{e(n)}</li>" for n in names)
        countries = f"""
            <div class="ayvo-map-countries">
              <h3 class="ayvo-map-countries-title" data-delivery-heading>{e(t['countries_label'])}</h3>
              <ul class="ayvo-inline-list" data-delivery-countries>{items}</ul>
            </div>"""
    else:
        heading, lead, countries = e(t["hq_sentence"]), "", ""
    mail = f"mailto:hello@ayvo.co?subject={quote(t['subj'], safe='')}"
    return f"""<section id="collections" class="ayvo-section ayvo-editorial">
        <div class="ayvo-wrap">
          <p class="ayvo-eyebrow">{e(t['col_k'])}</p>
          <h2 class="ayvo-display ayvo-wordwrap">{e(t['col_h'])}</h2>
          <div class="ayvo-columns">
            {column('Essential', [soap, 'Hair &amp; Body Wash'])}
            {column('Premium', [soap, gel, shampoo, cond])}
            {column('Signature', [soap, gel, shampoo, cond, lotion])}
          </div>
        </div>
      </section>
      <section id="deliveries" class="ayvo-section ayvo-editorial">
        <div class="ayvo-wrap ayvo-deliveries">
          <div class="ayvo-deliveries-text">
            <p class="ayvo-eyebrow">{e(t['del_k'])}</p>
            <h2 class="ayvo-display ayvo-display-sm ayvo-wordwrap" data-deliveries-heading>{heading}</h2>{lead}
            <a class="ayvo-textlink" href="{a(mail)}">{e(t['cta'])}<span class="ayvo-arrow" aria-hidden="true">→</span></a>
          </div>
          <figure class="ayvo-map">
            <img src="/assets/img/ayvo-europe-map.svg" width="800" height="420" loading="lazy" decoding="async" alt="{a(t['map_alt'])}" />
            <figcaption class="ayvo-map-legend"><span class="ayvo-map-dot" aria-hidden="true"></span><span>{e(t['hq_label'])}</span><span class="ayvo-map-place">{e(t['cz'])}</span></figcaption>{countries}
          </figure>
        </div>
      </section>"""


for lang in ORDER:
    path = os.path.join(SITE, HOME_FILE[lang])
    page = open(path, encoding="utf-8").read()
    block = sections(lang)
    existing = re.search(r'<section id="collections".*?<section id="deliveries".*?</section>', page, flags=re.S)
    if existing:
        page = page[: existing.start()] + block + page[existing.end() :]
    else:
        why = re.search(r'<section id="why".*?</section>', page, flags=re.S)
        assert why, lang
        page = page[: why.end()] + "\n      " + block + page[why.end() :]
    open(path, "w", encoding="utf-8").write(page)
    print("sections on", HOME_FILE[lang])
print(len(COUNTRIES), "verified delivery countries")
