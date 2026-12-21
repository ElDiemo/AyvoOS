# AYVO® — approved public website implementation brief

Implement the approved expansion of ayvo.co in a separate development branch and staging environment. Do not deploy to production without approval. Audit the existing public website source first; AyvoOS itself is not to be modified automatically.

## Brand and scope
Preserve the existing premium black/gold design, logo, Inter typography, imagery, spacing, animations and Refill. Redefined. slogan. No redesign, new brands or additional sectors.
Positioning: Circular hygiene. Without compromise. A fully managed circular hygiene system for hospitality, businesses and institutions across Europe.
Hospitality is the core commercial priority and must dominate the homepage and navigation. Preserve existing Essential, Premium and Signature collections.
Exactly seven applications: Hospitality (hotels, resorts, groups); Care (senior living and social care); Workplace (offices and facility management); Active (fitness, wellness and spa); Education (schools and universities); Health (non-clinical spaces only); Public Institutions (municipalities, government, cultural and public buildings).
Other sectors are opportunities for individual/pilot cooperation, not claims of existing deployments. No unverified prices, references, certifications, environmental savings or geographic coverage.

## Shared service
Deliver prefilled reusable bottles, exchange entire bottles without unscrewing pumps or onsite refilling, collect returns, inspect, hygienically process and refill centrally. Unique QR identity and lifecycle tracking through AYVO OS. Secure holders, individual branding, reporting. Do not imply glass-only packaging; translucent plastic with visible fill level is planned. Do not present unapproved hardware as final.

## Information architecture
Navigation: Solutions (seven sectors, Hospitality first and highlighted), How it works, Technology, For Groups, Innovation & Partnerships, Contact, language selector. All items accessible on mobile.
Homepage: existing premium hero with Refill. Redefined.; system explanation; dominant Hospitality section; six other sector cards; circular process; product/design; technology; environmental impact; European operations; innovation/partnerships; contact.
Each sector gets a substantive page: sector hero, needs, solution, benefits, operations, configuration, technology/reporting, pilot/contact CTA. Tailor content to each sector. Health excludes clinical disinfection and sterile use unless independently validated.
For Groups: multi-site administration, branding, consolidated reporting, pilot coordination, international logistics and individual terms. Distinguish planned capabilities from available ones.
Technology: AYVO OS, QR, lifecycle, deliveries, returns, customer portal and group reporting; verify actual feature availability. No internal endpoints or secrets.
Innovation & Partnerships: circular economy, packaging innovation, lifecycle optimization, traceability, environmental methodologies, research, universities, public institutions and European pilot cooperation. No claims of awarded grants.

## Localization (mandatory)
Discover exact existing language list (approximately 20). Retain every language and existing domain strategy. Every page and all UI must be translated: navigation, footer, forms, validation, errors, cookies, legal pages, SEO titles/descriptions, OG, alt text, accessibility labels, confirmation emails. Preserve current localization architecture where possible; use shared translation resources and indexable locale URLs. Language switch must retain equivalent current page. Correct canonical, hreflang, x-default, sitemap and redirects. Automated missing-key and untranslated-content checks. Flag legal and specialist translations for human review.

## Forms and engineering
Preserve actual working form integrations, analytics and consent. Add segment, country, organization, number of sites, size (room count for hospitality), contact name, email, phone and message. GDPR, validation, spam protection and real delivery; no simulated success.
Audit architecture, shared components, localization, SEO, forms, analytics, consent, domains and deployment. Reuse existing framework and assets. Responsive, semantic, accessible (WCAG 2.2 AA target), optimized images, performance and security.
Implement in development branch; test all pages and locales, navigation, mobile, forms, SEO, consent, analytics, accessibility, performance and old URLs. Deliver non-indexed staging, test report and outstanding risks. No production deployment until approved.

## Handoff notes
This brief is authoritative. The earlier HTML prototype is a visual reference only and lacks Public Institutions, For Groups and full localization. Use original production design/assets as source of truth. If prototype files are not available, request them rather than inventing a redesign. The approved scope is closed. Deliver working implementation, not another conceptual proposal.
