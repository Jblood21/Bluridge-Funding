# BluRidge tools

One Render service for all of bluridgefunding.com: the marketing site (`site/`), the financing request (`/request`), the Personal Financial Statement Builder (`/statement`), the guided loan packet (`/apply`), the site's deal form (`/api/submit-deal`), and a shared database with admin pages (`/admin`).

- `DEPLOY.md`: set up Resend, Slack and Render, test checklist, everyday use.
- `docs/bluridge-tools-privacy-and-retention.md`: the privacy words, and what backs each one.
- `docs/CHANGES.md`: what changed in the merge and why.
- `site/`: the website's files. Check them with `python3 ../source/validate_site.py` run from inside `site/`.
- `server.js`, `lib/`: the service. `public/request/` and `public/statement/`: the two pages (the request page is built, see below).
- `src/apply/`: source for the loan packet page. Run `node scripts/build-apply.js` to rebuild `public/apply/index.html`. Do not edit the built file by hand. The page carries `noindex` until you are ready to feature it.
- `source/`: the request page's source and `build.py`. Edit `source/loan-request.src.html`, then run `python3 source/build.py`.
- `test/`: `npm test` runs everything against a real Chromium, an in-memory Postgres, and stand-ins for Resend and Slack.
- `reference/sample-summary-rehab-purchase.pdf`: what a request summary looks like.
