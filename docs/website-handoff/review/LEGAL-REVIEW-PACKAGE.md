# Website ayvo.co – facts for the legal review (privacy, 2026-12-22)

Everything below was read from the code, the configuration or the running infrastructure on
2026-12-22. Where the available infrastructure does not show a fact, it says **unknown – owner to
confirm**; nothing is assumed. The draft notice is `site/privacy/` (13 languages, labelled
"Draft for legal review", `noindex`, not in the sitemap).

## 1. Controller

| Item                                    | Value                                                                                          | Source                                                                                              |
| --------------------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Company                                 | REvolaris, s.r.o., Příčná 1892/4, 110 00 Praha 1, IČO 23261781, Městský soud v Praze, C 423467 | public register extract quoted in the audit of 2026-12-22 – **to be verified against the register** |
| Contact                                 | hello@ayvo.co                                                                                  | website, enquiry recipient                                                                          |
| Registered office ≠ place of processing | the notice says so; the processing happens at the providers below                              | —                                                                                                   |

## 2. Infrastructure and providers

| Purpose                                                                    | Provider                                        | What the infrastructure shows                                                                                                                                                | Open                                                                                                                                                                 |
| -------------------------------------------------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hosting of the website and of the enquiry intake (production)              | **Hetzner**                                     | the production server's public IPv4 has the reverse DNS `static.….clients.your-server.de` (Hetzner Online GmbH)                                                              | **data-centre location (country) unknown – owner to confirm** in the Hetzner account; contract / DPA with Hetzner                                                    |
| DEV preview (not public, tailnet only, no production data)                 | Hetzner Cloud                                   | the server's metadata: region `eu-central`, zone `hel1-dc2` (Helsinki, Finland)                                                                                              | —                                                                                                                                                                    |
| E-mail (enquiry notification to hello@ayvo.co, confirmation to the sender) | **Google Workspace**                            | MX `aspmx.l.google.com`; sending through the Workspace SMTP relay `smtp-relay.gmail.com:587`, TLS required, only from the servers' IPv4 addresses (doc 038 §3)               | Google's processing location and transfers outside the EEA; retention of the mailbox hello@ayvo.co **unknown – owner's policy**                                      |
| Analytics (only after "Allow")                                             | **Google Analytics 4**                          | consent mode basic: nothing requested from Google before consent; ads data redaction on, Google signals and ad personalisation off; page address sent without query/fragment | **GA4 data retention setting (2 or 14 months) unknown – owner to read in GA Admin → Data retention**; transfers outside the EEA                                      |
| DNS of ayvo.co                                                             | **Netim**                                       | NS `ns1–3.netim.net`                                                                                                                                                         | resolves names only; no form data                                                                                                                                    |
| TLS certificates                                                           | Let's Encrypt (ACME, the edge's default issuer) | `issuer acme` in the edge configuration                                                                                                                                      | domain names appear in public CT logs; no personal data                                                                                                              |
| Fonts, scripts, images from third parties                                  | none                                            | enforced by the site tests (strict CSP, no external resources except the opt-in GA script)                                                                                   | —                                                                                                                                                                    |
| AYVO OS backups (AWS S3, eu-north-1 Stockholm)                             | AWS                                             | doc 035: database dumps and OS files only                                                                                                                                    | the website and the enquiry spool are **not** in these backups; whether the production server itself has Hetzner snapshots/backups is **unknown – owner to confirm** |

## 3. Data flows

**Enquiry form.** Fields: area (segment), country, organisation, number of sites, rooms (hotels) or
size of the operation, contact person, e-mail, phone (optional), message (optional), the privacy
acknowledgement (owner 2026-12-22: "I have read the privacy notice" – an acknowledgement, not
consent), a hidden honeypot field and a one-time form token.

1. The browser sends the form over HTTPS to the production server (POST /enquiry, max. 16 KB).
2. The intake validates it and writes one JSON file into its spool (a Docker volume on the
   production server). Stored: the fields above, the language, the time and the version of the
   acknowledgement text. **Not stored: the IP address.**
3. It e-mails the enquiry to hello@ayvo.co, then a short confirmation to the sender (at most one per
   address per 24 h), both through the Google Workspace relay.
4. The spool file is deleted **30 days after delivery is finished** (delivered or failed for good).
   A notification that failed is forwarded by hand from the spool (docs/036 §11).

**Abuse protection.** The IP address is used only in the intake's memory: a SHA-256 hash with a salt
that changes daily and is never stored, kept at most 24 h (limits 5 per 10 min, 20 per day per
address). Per e-mail address: 3 enquiries per day, counted from the spool. No CAPTCHA, no third party.

**Logs.** The intake logs events without personal data (`received` with id, area and language;
delivery outcomes; alerts). The web server keeps **no access log**. Container logs rotate (3 × 10 MB
for the site and the intake). Error entries of the web server may contain an IP address (e.g. TLS
handshake errors); the public edge's log rotates at 5 × 10 MB (doc 036 §2) – **to be assessed**.

**Analytics.** Before a choice and after "Decline" nothing is sent to Google and no analytics cookie
is set. The choice is stored in the browser's local storage (`ayvo.consent`) for 180 days. After
"Allow": GA4 with `_ga` / `_ga_<id>` cookies, at most 180 days; a withdrawal stops measuring at once
and removes the reachable `_ga` cookies. GA4 runs only on the public host names.

**Other pages.** The bottle passport demo (`/demo/`) and the portal preview use illustrative data
only and process no personal data.

## 4. Questions for the lawyer

1. Legal basis per purpose: answering an enquiry / preparing an offer – Art. 6(1)(b) or (f)?
   Confirmation e-mail – (f)? Abuse protection – (f)? Analytics – consent (Art. 6(1)(a) and the
   ePrivacy rules for cookies/local storage). Is the acknowledgement box adequate, or should it be
   removed and replaced by the information line only?
2. B2B contact data of employees of organisations: information duties under Art. 13/14.
3. Retention of the mailbox hello@ayvo.co and of correspondence; deletion process.
4. Hetzner: data-centre country, DPA; Google Workspace and Google Analytics: DPA, transfers outside
   the EEA (EU–US Data Privacy Framework or SCCs).
5. Whether the consent banner text and its 180-day storage meet the Czech and other target-country
   rules (13 languages, EU-wide audience).
6. The illustrative environmental figures in the portal preview and the passport demo (Directive
   (EU) 2024/825) – wording or hiding the numbers before the public launch.
7. The company identification in the footer, the contact page and the notice (§ 435 of the Civil
   Code).

## 5. To be supplied by the owner before the final text

- Hetzner data-centre location and the DPA; whether the production server has snapshots/backups.
- GA4 property: data retention setting; Google DPA accepted in the GA and Workspace accounts.
- Mailbox retention policy for hello@ayvo.co.
- Confirmation of the company identification in the public register.
