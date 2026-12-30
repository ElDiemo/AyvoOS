# ADR 0054: Server-side delivery of website enquiries (public enquiry intake)

- **Status:** Accepted for DEV (owner 2026-12-21: "make it functional", delivery to hello@ayvo.co). PROD needs a separate approval (see _Before production_).
- **Deciders:** the owner (AYVO); proposed by Claude Code; independent review.
- **Relates to:** ADR 0040 (static marketing site, its own container), ADR 0026 (DEV tailnet only), ADR 0037 (mail transports: the approved Google Workspace relay).

## Context

- The new ayvo.co needs a real enquiry form: segment, country, organisation, number of sites, size (rooms for hotels), contact person, e-mail, phone, message and consent.
- The brief requires real delivery, validation, spam protection, GDPR, confirmation per language and no simulated success.
- Today the site is static (ADR 0040): no backend, no secrets, CSP `form-action 'none'`; contact is a `mailto:` link.
- The owner prefers:
  - keeping the static frontend;
  - a separate, secure backend endpoint;
  - no unnecessary dependency of the public website on the internal operating system (AYVO OS).

## Decision

**A small, separate "enquiry intake" service next to the marketing container.** Its parts:

1. **Frontend (unchanged architecture):**
   - The static form posts to the same origin: `POST /enquiry`.
   - Progressive enhancement with `fetch` shows inline results. Without JavaScript, a normal form post gets a 303 redirect to a localised result page (`/<lang>/contact/thanks/` or `/<lang>/contact/error/`).
   - CSP changes only: `form-action 'self'` and `connect-src 'self' …` (GA4 hosts stay as today).
2. **Intake service (new container `enquiry`):**
   - Node.js, no framework beyond the standard library and a schema validator; its own image, built and released like the marketing image (DEV → archive → PROD loads the same image).
   - Read-only root filesystem, unprivileged user, one writable volume for the spool.
   - No access to the AYVO OS database, API or networks: own Docker network with the edge only.
   - Caddy (edge) routes only `POST /enquiry` and `GET /enquiry/token` to it; everything else on that path is 405/404.
3. **Delivery:**
   - The service writes the validated enquiry durably to its spool (fsync).
   - **Only then** does it answer "received"; no success is ever shown before the durable write.
   - A worker in the same process sends:
     - (a) a notification to `hello@ayvo.co` (address configurable);
     - (b) a short confirmation to the sender in the page's language.
   - Mail goes through the **approved Google Workspace IPv4 relay** (the same transport type as ADR 0037), configured per environment for this service only, never sharing AYVO OS credentials.
   - Retries with backoff for 24 h; then the item is marked failed and alerted. An item is never silently dropped.
4. **AYVO OS:**
   - No runtime dependency.
   - A later, optional import of enquiries into Obchod (sales prospects) would be a separate, pull-based step owned by AYVO OS, approved separately.

## Validation

- **One schema** (shared JSON schema in the repo) validates on the client (messages per language) and again on the server (authoritative):
  - **Fields:**
    - `segment` is one of the six segment codes, `groups` or `other`;
    - `country` is an ISO 3166-1 alpha-2 code from a fixed list;
    - `organisation`, `name`, `email` (syntax and length) and the `privacy` consent are required;
    - `phone`, `sites`, `rooms` (only if hospitality), `size` and `message` are optional.
  - **Limits:** maximum lengths (message 3 000 characters, others 200) and integers for counts.
  - `lang` is one of the 13 site codes.
- **Unknown fields** are rejected.
- **Text checks:** control characters are stripped; no HTML is ever rendered; e-mails are sent as plain text.

## Spam and abuse protection (no third parties, no CAPTCHA tracking)

| Measure                 | How                                                                                                                                                                    |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Honeypot                | A hidden field that real users never fill in → silently accepted and discarded (counted)                                                                               |
| Time trap               | A signed token (HMAC, server secret) from `GET /enquiry/token` with its issue time. A post faster than 3 s or older than 2 h is rejected; a replayed token is rejected |
| Rate limit              | Per IP: 5 per 10 min and 20 per day; per e-mail address: 3 per day; global circuit breaker: 200 per hour. Counters in memory plus the spool index (survive a restart)  |
| Payload limits          | Body at most 16 KB, `application/x-www-form-urlencoded` or JSON only, same-origin `Origin`/`Referer` required                                                          |
| Confirmation mail abuse | At most one confirmation per address per 24 h; a minimal confirmation without the message content                                                                      |
| Edge                    | Caddy request-size limit; the existing security headers; HSTS                                                                                                          |

## GDPR

- **Purpose:** answering the enquiry (Art. 6(1)(b) pre-contractual steps / (f) legitimate interest). The consent checkbox records that the person read the privacy notice; the timestamp and the notice version are stored with the enquiry.
- **Data minimisation:** only the form fields; the IP address is kept hashed (salted, rotated daily) for rate limiting and dropped after 7 days. No analytics or cookies by the intake.
- **Retention:** spool items are deleted 30 days after successful delivery (the mailbox is the business record). Failed items are kept 30 days for manual handling.
- **Privacy notice:** a new page in 13 languages, linked from the form. **Legal review required before go-live.**
- **Processor:** Google Workspace (existing contract) for e-mail; no new processor.
- **Data subject requests:** handled in the mailbox; the spool is short-lived.

## Error states (what the visitor sees)

| Case                                | HTTP               | Visitor sees                                                                                     |
| ----------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------ |
| Received (durably stored)           | 202 / 303 → thanks | "Thank you – we have received your enquiry" (+ confirmation mail)                                |
| Validation error                    | 400                | Field errors in the page's language; input kept                                                  |
| Rate limited                        | 429                | "Too many attempts – please try again later or write to hello@ayvo.co"                           |
| Token expired or too fast           | 400                | "Please submit the form again" (a new token is fetched)                                          |
| Service down or spool not writable  | 503                | "We could not receive your enquiry right now – please write to hello@ayvo.co" (no success shown) |
| Delivery to the mailbox fails later | –                  | The visitor already got "received" (stored durably). Retries and an alert handle it              |

## Monitoring and operations

- `GET /healthz` (internal only).
- Structured logs **without personal data**: item ID, segment, language, outcome.
- **Counters:** accepted, rejected (validation, spam, rate), delivered, retrying, failed.
- **Alert:**
  - a failed item;
  - a spool backlog > 20 or older than 1 h;
  - an hour without a successful relay connection while items wait;
  - a spike of rejected posts.
  - The alert goes as a mail to an operations address, plus the host's existing monitoring.
- **DEV:** the same service on the tailnet preview, sending only to a test mailbox (never to customers); `APP_ENV`-style guard refuses the production mailbox on DEV.
- **Deployment:** its own DEV script and a PROD step parallel to the marketing image. Rollback by image tag. The spool volume is never removed.

## Alternatives considered

| Option                                  | Why not                                                                                                                                                                          |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Endpoint in AYVO OS (core API)          | Couples the public website to the internal operating system, puts anonymous public traffic on the core's attack surface and its deploy cycle; rejected by the owner's preference |
| Third-party form service                | Personal data to another processor, extra CSP hosts and tracking risk; GDPR review needed                                                                                        |
| `mailto:` (today's proposal)            | No real delivery, no validation or confirmation; the brief rejects it                                                                                                            |
| Serverless function at a cloud provider | A new provider and account, data outside the existing setup; no clear benefit over a small container                                                                             |

## Consequences

- **One new small service and image:** its own tests (validation, spam rules, rate limits, spool durability, retry, error pages) and its own runbook.
- **CSP and Caddy routes change:** only for `/enquiry`; the static site stays static.
- **Translations:** the form, its result pages, the confirmation mail and the privacy notice in 13 languages join the localisation scope (LOCALIZATION-ARCHITECTURE).
- **Approvals needed:** the owner (this ADR, the mailbox addresses), legal (privacy notice), independent review of the implementation.

## Implementation on DEV (2026-12-21)

- **Code:** `apps/enquiry` (Node standard library only, no npm dependency; its own SMTP client with
  STARTTLS for the approved relay), `scripts/deploy-enquiry-dev.sh`, the `enquiry` service, the
  `enquiry-egress` network and the `enquiry-spool` volume in `deploy/dev/compose.yml`, two routes on the
  edge's `:8443` site (`deploy/dev/Caddyfile`), the site's CSP (`form-action 'self'`, `connect-src 'self'`).
- **Addresses:** to `hello@ayvo.co`, from the already approved sender (`AUTH_MAIL_FROM`), Reply-To the
  visitor. Every non-production subject starts with `[DEV]`.
- **Differences from the decision above, deliberate:**
  - `country` is free text (≤ 100 characters), not an ISO code list.
  - The per-IP limits live in memory (a restart resets them); the per-address and global limits are
    counted from the spool and survive a restart.
  - The time-trap key lives in memory only (no secret on disk); a restart invalidates open forms and the
    page asks for a new token.
  - The notification is retried for 24 h also after an _uncertain_ attempt (a duplicate in the AYVO
    mailbox is harmless, a lost enquiry is not); the confirmation to the visitor is never retried after an
    uncertain attempt.
  - Alerts are structured log lines (`ENQUIRY_ALERT`) and `/healthz` reports `degraded`; an alert e-mail
    to an operations address is not built yet.
  - Without JavaScript the plain post has no token and lands on the localised error page, which offers
    the e-mail address.

## Before production (blockers)

1. The owner's approval of this ADR for PROD and of the production addresses.
2. A privacy notice in 13 languages, legally reviewed, linked from the form; native review of the form texts.
3. ~~The PROD edge routes (`deploy/prod`) and a PROD release step for the image, parallel to the marketing image.~~ Prepared (2026-12-22): `deploy-prod.sh --enquiry*`, docs/036 §11.
4. ~~Monitoring of `ENQUIRY_ALERT` and `/healthz` on PROD.~~ Prepared: `ayvo-prod-enquiry-check.timer` (docs/036 §11); it fails visibly and sends nothing anywhere.
