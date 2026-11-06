# BluRidge tools: privacy and retention language

Covers three tools: the financing request (`/request`), the Personal Financial Statement Builder (`/statement`), and the loan packet (`/apply`).
Status: draft for Alan's review. Not legal advice. Have counsel confirm before either tool launches.
This replaces `bluridge-pfs-privacy-and-retention.md`. The tools now promise only what the system enforces.

## What the tools say

Both tools show the same note under the consent box. The words change only in the name of the document.

**How we handle your information**

You send your request (or statement) only when you choose to. We confirm your email with a one-time code, then email you a PDF copy. Once you confirm, this browser remembers it, so you do not need another code. Clearing your browser data removes that.

The BluRidge Funding partners and team members who review your request can see it. We do not sell it. We use Resend to send email, Slack to tell our team a request came in, and Render to host this tool.

We keep your request in this tool for 90 days, then delete it. If we work together, it moves to your loan file, which we keep as the law requires. Read our privacy policy (links to https://bluridgefunding.com/privacy/).

Questions about your information? Call us at 385-220-5352.

**Consent boxes** (consent version `2026-10.3`, stored with every record)
- Request: By checking this box, you agree that BluRidge Funding may contact you at the email and phone number you provided, by phone call or text message (SMS), sometimes using automated technology, about your inquiry and related financing services, including marketing messages. Consent is not a condition of getting financing. Msg & data rates may apply. Reply STOP to opt out.
- Statement: By checking this box, you agree to send your statement to BluRidge Funding. There is no obligation.
- Loan packet (consent version `2026-11.1`): By checking this box, you agree to send this loan packet to BluRidge Funding, and you agree that BluRidge Funding may contact you at the email and phone number you provided, by phone call or text message (SMS), sometimes using automated technology, about your inquiry and related financing services, including marketing messages. Consent is not a condition of getting financing. Msg & data rates may apply. Reply STOP to opt out.

**Loan packet notes.** The packet holds the most sensitive set of data of the three tools: deal details, income and expenses, and a full personal financial statement. It is stored as one record of kind `packet` and follows the same 90-day retention and admin audit log. The Slack notice carries name, phone, kind and a sign-in link only, never a financial figure. The packet PDF is emailed to the person who entered it. Have counsel confirm the consent wording and the 90-day retention for this data before launch.

**Statement tool FAQ, "Who sees my information?"** Only you, until you choose to share your finished statement. We don't see what you type while you fill it out, and closing the tab clears your entries. If you choose to send it to BluRidge Funding, you confirm your email with a one-time code, and we receive the finished statement and nothing else. We email you a PDF copy. We keep our copy in this tool for 90 days, then delete it. If we work together, it moves to your loan file, which we keep as the law requires.

The request tool also says "We keep your answers on this device for 30 days." That sentence is about the person's own browser, not our records.

## Text for the Our online tools section of the site privacy page

**Our online tools.** Our financing request and personal financial statement tools collect what you type into them: your name, email, phone, and the details of your property, financing and finances. We confirm your email with a one-time code and email you a PDF copy. Our partners and team review what you send. We use Resend for email, Slack for an internal notice that holds only your name and phone, and Render for hosting and our database. We do not sell your information. We keep it in the tool for 90 days, then delete it. If we work together, a copy moves to your loan file, which we keep as the law requires. A deleted record can remain in a system backup for a short time before it ages out. Your browser keeps a small pass for 30 days so you do not need another code, and the request tool keeps your answers on your device for 30 days. Clearing your browser data removes both. Reply STOP to any text message to opt out. Please do not enter Social Security numbers or full account numbers.

## How the system backs each sentence

| Promise | What does it |
|---|---|
| Sent only when the person chooses | Neither tool makes a network call until the person checks the consent box and confirms by code (or by a saved pass) |
| Email confirmed with a code | 6 digits, expires in 10 minutes, 5 tries, 3 codes per hour per email. The code proves the email, not the phone number |
| Browser remembers it | After a good code the server issues a signed pass tied to one email, good for `VERIFY_DAYS` (30). One pass in the browser covers both tools because they share an address. It holds no request or statement data. A different email, a changed or expired pass, or cleared browser data asks for a code again |
| PDF copy to the person | Made on the server, emailed to the confirmed address only. Nobody on the team is emailed |
| Only the team sees it | Only the admin sign-in can open records. The Slack notice carries name, phone, kind of document and a sign-in link. For a request it also says whether the person asked to continue to a statement. It holds no credit range, net worth, dollar amount, email address or PDF. Every open and delete is logged, and the log holds no contents |
| Never sold | Policy. No code path shares records with anyone |
| Kept 90 days in the tool, then deleted | `RETENTION_DAYS` (90, set in `render.yaml`) has no code default and the service will not start in production without a value. The hourly job deletes a record only after that many days have passed since it arrived. Nothing deletes earlier. The admin Delete button is the only other way a record goes |
| No IP addresses stored | No IP column. Rate limits keep addresses in memory only and clear on restart |

Not enforced, so not promised: encryption at rest, access limits beyond the sign-in, deletion on request, and anything about backups.

## Things to know

- **Retention.** 90 days from the day a record arrives (`RETENTION_DAYS`). Changing the number applies to every record already stored. Anything that becomes a loan file has to be moved to the loan system before then.
- **Backups.** Render keeps database backups for a limited window, so a deleted record can survive in a backup until it ages out.
- **Admin access.** The admin sign-in is one shared username, so the access log shows that username, not which person opened a record. Cloudflare Access in front of `/admin` identifies each person.
- **Remembered confirmation.** Anyone using the same browser can send a request or statement to that email address without a new code. They cannot read anything, and the PDF goes only to the confirmed address. Changing `SESSION_SECRET` in Render cancels every pass at once.
- **Service providers.** Resend sees the code email and the PDF in transit. Slack keeps each notice in its message history. Render hosts the server and database.
