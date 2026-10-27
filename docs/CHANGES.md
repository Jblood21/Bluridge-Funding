# What changed in the merge

Built from `bluridge-pfs-render.zip` (PFS Builder) and the financing request package, following `bluridge-tools-merge-brief.md`.

## As the brief says
- One service. `/request` and `/statement`, each with its own script hash in the page policy. `/` goes to `/request`.
- One table, `submissions`, with a `kind` column (`statement` or `request`). Shared fields are columns; each tool's own data is in `payload`.
- `RETENTION_DAYS` is required in production with no code default (the blueprint sets Alan's 90). Deletion counts from the day a record arrived and never runs earlier.  The tools say 90 days, matching the setting.
- Slack: webhook only, name, phone, kind of document, sign-in link. No file upload, no bot token.
- Resend: two emails per person. Settings renamed to `MAIL_FROM`, `MAIL_REPLY_TO`, `SESSION_SECRET`. `PFS_URL` is gone.
- One saved pass covers both tools (same address, same browser key `bluridge.pass`).
- `/request` links to `/statement#prefill=...`. The statement tool reads it, fills empty fields, and clears the address bar.
- Admin lists both kinds, grouped by email, newest first: name, phone, kind, date. PDFs open behind sign-in with `no-store`, and every open is logged.
- Playwright 1.49.1, plan `1c-2g` (checked against Render's plan list: `0.5c-512mb` is the 512 MB tier).
- Privacy copy reduced to what the system enforces. Resend, Slack and Render are named. Consent version `2026-10.3`, with the request consent worded as Alan chose, and the notes say 90 days and link to https://bluridgefunding.com/privacy/.

## Where I went a different way, and why
- **Request PDFs are made on the server from the checked answers**, by loading our own `/request` page and printing it, as the request package already did. The brief assumed the page sends HTML. Server-made is safer, so `validateHtml` applies to statements only.
- **Slack failure no longer blocks the borrower.** The request package rolled back and made the borrower retry. Now, as in the PFS Builder, the record is kept and the borrower is told nothing went wrong. The row is flagged `Slack notice failed` in the admin list.
- **A warning to the team if the borrower's PDF email fails** (name and phone only).
- **The Slack request notice says whether the borrower asked to continue to a statement.** It holds no financial detail.
- **Fresh code each submission is gone.** One saved pass covers both tools, as the brief says.

## The website moved in
- The whole site is served from `site/` by this service, at `bluridgefunding.com`. Its old `_headers` rules (page policy, caching) are now in `server.js`. HSTS is set without `includeSubDomains`.
- `/submit-deal/` and `/personal-financial-statement/` redirect permanently to `/request` and `/statement`. Every link on the 71 site pages and in the sitemap and `llms.txt` points to the new addresses.
- The Netlify deal-form function is replaced by `/api/submit-deal` (`lib/deal.js`). It emails the team through Resend and stores nothing. The Deal Brief send button uses it instead of opening a mail app.
- The privacy page now describes the tools (90 days, Resend, Slack, Render), the scheduling embed (Koalendar) and Render's logs. It no longer says the statement builder never sends anything.
- `404.html` had a leftover copy of the Deal Brief script that threw errors on the error page. It was removed.
- `source/validate_site.py` (the site's checker) was updated for this layout.

## Added after an independent review
- `validateHtml` is now an allowlist (tags, attributes, CSS), and the statement is served to Chromium with its own policy that allows only inline styles and data: images and fonts.
- One address can send 10 records a day; statements and request answers have size caps.
- Code guesses and code requests are counted atomically. A code handed back after a failure no longer revives once a newer one exists.
- Request answers must arrive in the right shape (the priority list as a list, everything else as text or yes/no).
- `TRUST_PROXY_HOPS` for when Cloudflare's proxy sits in front of Render.
- The prefill note names exactly which fields it filled.
- Request page: the progress bar now has an accessible name (found by the accessibility scan).

One phone number, 801-706-2802, is used in both tools, their emails and messages, and the request page header and footer.
