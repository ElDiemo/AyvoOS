# Open issues – prioritised (2026-12-22)

## P0 – before any production release

1. **Owner approval** of the design and content; the site carries the DEV notice "Design proposal for
   review – not published".
2. **Native-speaker and legal review** of the translations, above all the Hospitality FAQ, The AYVO
   Standard and its documentation block, Health, the consent banner and the enquiry form.
3. **Privacy notice** in 13 languages – the enquiry form collects personal data and the site has no
   privacy page yet.
4. **Enquiry intake in production**: approved for DEV only; production needs the owner's approval,
   the production edge routes and monitoring. (The form posts to a real intake – no `mailto`.)
5. **Exchange visualisation** is a working visual only: the opened bracket has closed pump openings,
   which is not buildable. Replace it with a corrected image (used on the homepage and How it works).
6. The DEV edge currently runs the enquiry routes from the working branch; a deployment from `main`
   would remove them until the branch is merged.

## P1 – content to document (not published until it is)

7. **Certifications**: none is verified, so none is shown. For each candidate the site needs the
   holder, certificate number, scope, validity, a verification URL and permission to use the mark:
   Nordic Swan and EU Ecolabel (supplier product), ISO 22716 (supplier), ISO 9001 and ISO 14001
   (AYVO).
8. **Facts the FAQ keeps general on purpose** (to be documented before they can be stated): the
   material of the current bottle, the final holder hardware and its locking, storage and reserve
   stock per property, delivery coverage by country, branding options and their lead times.
9. **Visual consistency**: the active-scene holder shows a keyhole lock while the other holders show a
   round lock; the crates in the scenes hold about 16 bottles, the real crate holds 40.
10. **Portal views**: ESG is a working version (marked "In development"); invoicing is limited to test
    invoices (marked "In preparation"). Update the marks when this changes.
11. **"Across Europe"** in the hero comes from the approved positioning; no coverage is claimed
    elsewhere. Confirm the wording with the owner.
12. The approved brief names seven applications (incl. Public Institutions); the owner's later
    instruction keeps six.

## P2 – experience

13. **Cookie banner on phones** covers about half of the first screen on a first visit (see
    `screenshots/first-visit/`); a more compact phone variant would help.
14. **Mobile length** of the homepage (about 15 000–16 000 px at 390 px) – candidates to shorten: the
    Standard pillars and the European operations block.
15. The `?lang=` handling of `/demo/` and its framing on Technology become public only with the next
    production release of the site; until then the QR codes open the demo in the browser's language.
16. Group reporting: the ESG demo shows one access with three hotels (the portal's "total of the
    access"); a dedicated multi-property view is not shown because it is not a separate portal feature.
17. The decorative QR macro visual is delivered but not placed (it must never be read as a functional
    code).
