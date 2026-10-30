# Deploying the BluRidge tools on Render

One service runs the whole of bluridgefunding.com: the marketing site (the `site/` folder), the financing request at `/request`, the Personal Financial Statement Builder at `/statement`, the site's deal form, and the admin pages. About an hour the first time. You need: a GitHub account, a Render account, a Resend account, a Slack workspace, and access to the DNS for bluridgefunding.com.

## What you are deploying

- **Web service** (Docker, `bluridge-tools`). Serves the website and both tools, checks the email code, makes the PDFs, emails them, takes the deal form, and hosts the admin pages.
- **Postgres database** (`bluridge-tools-db`). Holds every request and statement (with its PDF) and the codes. One table, with a `kind` column that says which tool it came from.
- **Resend.** Sends two emails per person: the one-time code, and the PDF. Nobody on the team is emailed.
- **Slack.** Posts a short notice when something arrives: name, phone, kind of document, and a sign-in link. It never holds dollar amounts, credit or net worth, the email address, or the PDF.
- **The website** lives in the `site/` folder and is served by the same web service, so the site, the tools and the saved email confirmation all share one address, `bluridgefunding.com`. The old `/submit-deal/` and `/personal-financial-statement/` addresses redirect permanently to `/request` and `/statement`. The deal brief's "Send to BluRidge for review" button posts to `/api/submit-deal`, which emails `NOTIFY_EMAIL` through Resend and stores nothing. It has the same defences as the old site function: same-site origin check, hidden-field trap, 4-second timer, field caps, a limit of two links, and `DEAL_LIMIT_PER_HOUR` (10) per connection.

## Step 1: Set up email in Resend

1. Create a Resend account and add the domain `mail.bluridgefunding.com`. A subdomain keeps this mail separate from your regular business email.
2. Resend shows you DNS records (SPF, DKIM). Add them where your DNS lives (Cloudflare or your registrar). Wait until Resend shows "Verified".
3. Create an API key with sending access. You will paste it into Render in Step 4.

## Step 2: Set up the Slack notice

1. In Slack, create a channel such as `#bluridge-requests` and add Alan and Dillan only. Turn on mobile notifications for it.
2. Go to api.slack.com/apps and choose **Create New App > From scratch**. Name it "BluRidge Tools" and pick your workspace.
3. Open **Incoming Webhooks**, switch it on, choose **Add New Webhook to Workspace**, and pick the channel.
4. Copy the webhook address. It starts with `https://hooks.slack.com/services/`. Treat it like a password. You will paste it into Render in Step 4. (The old request tool also used a Slack bot token and a file upload. That is gone. The PDF lives in the admin page, never in Slack.)

## Step 3: Put the code on GitHub

1. Create a new **private** repository, for example `bluridge-tools`.
2. Upload everything in this folder. Do not upload `node_modules`. The folders `test/`, `source/`, `reference/` and `docs/` are for you and are left out of the Docker image.

## Step 4: Create it on Render

1. In Render choose **New > Blueprint** and pick the repository. Render reads `render.yaml` and proposes a web service and a database.
2. Render asks for the settings marked "sync: false". Enter:

| Setting | What to enter |
|---|---|
| `RESEND_API_KEY` | The key from Step 1 |
| `MAIL_FROM` | `BluRidge Funding <statements@mail.bluridgefunding.com>` |
| `MAIL_REPLY_TO` | Where replies to the PDF email go. `alanblood@bluridgefunding.com` |
| `SLACK_WEBHOOK_URL` | The address from Step 2 |
| `SCHEDULE_LINK` | The link where borrowers book a time to talk. Must start with `https://`. The blueprint sets https://bluridgefunding.com/schedule/. Leave blank to leave the line out of the email |
| `PUBLIC_BASE_URL` | `https://bluridgefunding.com` (no slash at the end) |
| `NOTIFY_EMAIL` | Where the site's deal-brief emails go. Defaults to `info@bluridgefunding.com` |
| `ADMIN_USER` | A username only you two know |
| `ADMIN_PASSWORD` | 12 or more characters, from a password manager |
| `RETENTION_DAYS` | A whole number of days. The blueprint sets 90, Alan's choice. Counsel should confirm it. The service will not start without a value. Nothing is deleted before that many days have passed since a record arrived. Move anything that becomes a loan file into your loan system before then |

`SESSION_SECRET` and `DATABASE_URL` fill in by themselves. `VERIFY_DAYS` is 30: how long a browser skips the code after a good one. `TRUST_PROXY_HOPS` is 1 while Render is the only proxy in front (see Step 5).

One address can send at most 10 records a day (`EMAIL_LIMIT_PER_DAY`), and the per-connection limits count by visitor address.

3. Click **Apply**. The first build takes several minutes. When the service shows "Live", open its `onrender.com` address plus `/request`.

If the service fails to start, open **Logs**. It lists exactly which setting is missing or wrong.

**Plan size.** The service uses `1c-2g` (1 CPU, 2 GB). The PDF step runs a hidden Chrome browser, and the smaller `0.5c-512mb` plan (512 MB) is too tight for it. The database uses `0.1c-256mb`, the smallest. Raise it in Render if volume grows.

## Step 5: Put it on your own address

1. In the web service choose **Settings > Custom Domains** and add `bluridgefunding.com` and `www.bluridgefunding.com`. Render sends `www` to the bare address.
2. Render shows the DNS records to add (an A record or ALIAS for the bare address, a CNAME for `www`). Change them where your DNS lives now. Leave the email records (SPF, DKIM, DMARC) alone. Render does not host DNS unless you move the whole domain there.
3. Wait for Render to show the certificate as issued. Until the records change, the site keeps running at its current host.
4. If DNS is on Cloudflare, set these records to **DNS only** (grey cloud). With the orange cloud, every visitor looks like one Cloudflare address to the rate limits and the admin lockout, and one busy hour could block everyone. If you want the orange cloud (Cloudflare Access in front of `/admin` needs it), set `TRUST_PROXY_HOPS` to `2` in Render.

The site's old `_headers` rules are now in `server.js` (`SITE_CSP`, plus cache rules: images and fonts for a year, `styles.css` for a day). When you replace a photo, give the new file a new name, because browsers keep the old one for a year. Change `styles.css?v=` in the pages when you change the stylesheet.

## Step 6: Test both tools before you share them

Use your own email and cell number.

**Financing request**
1. Open `/request`, fill in the steps, check "continue to a personal financial statement", check the consent box, and choose **Send my code**. A code arrives in under a minute.
2. Enter the code. The summary appears and a PDF arrives by email, with the scheduling link and a link to the statement.
3. A notice appears in Slack with your name, phone, "financing request" and a link. Open the link. It asks for the admin sign-in, then shows the PDF.
4. Start a second request with the same email in the same browser. The button says **Show my summary** and no code is needed.

**Statement**
5. On the request summary choose **Continue to the personal financial statement**. It opens `/statement` with your name, email and phone filled in, and the address bar no longer shows the long link.
6. Go to the last section and send it. No code is needed, because the same email is already confirmed.
7. In a private window, send a statement with a different email. It asks for a code. Try a wrong code once. The page explains it and lets you try again.

**Website**
- Open `https://bluridgefunding.com/`, a few pages, and `/privacy/`. Open `/submit-deal/` and `/personal-financial-statement/` and confirm they land on `/request` and `/statement`.
- Build a deal brief at `/deal-brief/`, choose **Send to BluRidge for review**, and confirm an email reaches `NOTIFY_EMAIL`.
- Book a test call on `/schedule/`.

**Admin**
8. Go to `/admin`. Both records sit under your email, each labeled by kind. Open one PDF. Check `/admin/audit` shows the submit and the open.
9. Delete your test records from `/admin` (after checking that your record-keeping rules allow it) and confirm the log shows the delete.

## Accounts

The home page, `/request` and `/statement` need a signed-in account. The rest of the site stays public.

- **Sign-up:** anyone can request an account at `/signup`. Nothing works until a team member approves it. A Slack notice (name only) says someone is waiting.
- **Approve, turn off, reset, delete:** `/admin/users`. Turning an account off or resetting its password ends its open sessions at once. A reset shows a temporary password once; the person must choose a new one at their next sign-in.
- **Forgot password:** the person calls, and you reset it from `/admin/users`. Email reset can be added once Resend is working.
- **Sessions:** a signed cookie that ends when the browser closes (and after 14 days at most). Ten wrong passwords for one email lock it for 15 minutes.
- **Records:** each request and statement is tied to the account that sent it. `/admin` shows the account email beside each record.
- **Admin** (`ADMIN_USER` / `ADMIN_PASSWORD`) is separate from these accounts.
- **Switch it off:** set `REQUIRE_LOGIN` to `false` in Render. The default is on.
- The public cannot see the home page without signing in, so search engines can no longer read it.

## The admin area (`/admin`)

Sign in with `ADMIN_USER` and `ADMIN_PASSWORD`. Tabs:

- **Dashboard:** what needs attention (waiting accounts, failed Slack notices or borrower emails, email or Slack failing), requests and statements sent, loan volume, average loan and LTV, sign-ins and new accounts, charts by day (7, 30 or 90 days), the path from opening a tool to sending, and breakdowns by request type, property type, state, use, credit and net worth. It also lists the most active accounts.
- **Records:** every request and statement with search (name, email, phone), kind, date and account filters, paging, a CSV download (contact details and dates only), the PDF, and delete.
- **Users:** approve, turn off or on, reset a password, sign out everywhere, delete, add an account yourself, search and filter. Each user has a page with their sign-ins, records sent and recent activity.
- **Activity:** what people did on the site (sign-ins, tool opens, codes, PDF downloads, sends). It holds no answers or amounts. Kept as long as the access log.
- **Access log:** who opened, exported or deleted what in the admin area.
- **System:** whether email and Slack are set up and when each last worked, your retention setting, a button to send a test email, a test Slack notice, and to run the automatic delete now, plus data sizes and server health. Use the test buttons after you change a setting in Render.

## Everyday use

- **If a Slack notice fails:** the record is still saved. `/admin` marks that row "Slack notice failed", and `/admin/audit` shows a `team_notice_failed` line. Check `/admin` now and then until you trust the notice.
- **If the borrower's copy can't be emailed:** the person sees a message that their copy hit a snag, the team gets a Slack warning with name and phone, and `/admin/audit` shows `client_email_failed`.
- **Read records:** `https://bluridgefunding.com/admin`. Every open is logged at `/admin/audit`.
- **Delete one:** open `/admin`, choose Delete next to the record, confirm. This removes the PDF and data. Check your record-keeping rules first.
- **Remembered confirmation:** after a good code, that browser skips the code for `VERIFY_DAYS` for the same email, in both tools. Changing `SESSION_SECRET` in Render cancels every pass at once. The tools do not state a number of days.
- **Automatic delete:** the service removes records older than `RETENTION_DAYS` every hour. To run it by hand, use the Render Shell and run `node scripts/purge.js`. Changing `RETENTION_DAYS` applies to every record already stored, because the count starts from the day each one arrived.
- **Change how the tools talk about privacy:** edit the words, then change `CONSENT_VERSION` in `public/statement/index.html` and in `source/loan-request.src.html` (then run `python3 source/build.py`). The version is stored with every record. `PRIVACY_URL` in the same two places points to https://bluridgefunding.com/privacy/.
- **Edit the website:** change files in `site/`, then from inside `site/` run `python3 ../source/validate_site.py`. It checks schema, internal links, voice rules and the security setup. `/request` and `/statement` are served by the tools, not files in `site/`.
- **Edit the request page:** change `source/loan-request.src.html`, then run `python3 source/build.py`. It writes `public/request/index.html` with the font and logos embedded. Do not edit the built file by hand.

## Running the tests

```
npm install
npm test
```

Needs Chromium (set `CHROMIUM_PATH` if it is not at `/opt/pw-browsers/chromium`) and `pdftotext`/`pdfinfo` for the PDF checks. The tests use an in-memory Postgres and stand-ins for Resend and Slack. They cover: both full flows, codes (wrong, expired, locked, rate limits), the shared pass, both PDFs, storage, the admin pages, Slack contents for both tools, the prefill link, retention, the security headers, mobile width, and an accessibility scan of both pages.

## What was tested and what was not

Tested here with a real Chromium, an in-memory Postgres, and stand-ins for Resend and Slack: everything listed under "Running the tests", plus the website (every old link, headers, redirects, the deal form and a real Deal Brief send).

Not tested here: the Docker image build, the Render blueprint, a real Postgres server, real email and Slack delivery, and your DNS. The first Render deploy is the real test of those. If the build or blueprint reports an error, send me the message.
