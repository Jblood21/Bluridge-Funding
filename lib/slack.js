'use strict';
const config = require('./config');
const { clean } = require('./mail');
const { note } = require('./events');

// Slack treats &, < and > as markup. Escape them so a name can't inject a link or mention.
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const LABEL = { statement: 'personal financial statement', request: 'financing request' };

async function post(text) {
  let res;
  try {
    res = await fetch(config.slackWebhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, unfurl_links: false, unfurl_media: false }),
    });
  } catch (e) { note('slack', 'could not reach Slack'); throw e; }
  if (!res.ok) { note('slack', `Slack returned ${res.status}`); throw new Error(`Slack returned ${res.status}`); }
  note('slack');
}

// A short notice to the team channel. It holds the name, the phone number, the kind of document and a sign-in link.
// It never holds dollar amounts, credit or net worth, the email address, or the PDF. The webhook address is a secret and is never logged.
async function notifyTeam({ id, kind, contact, wantsStatement }) {
  const name = esc(clean(contact.name, 80) || 'A visitor');
  const what = LABEL[kind] || LABEL.statement;
  const link = `${config.publicBaseUrl}/admin/${id}`;
  const extra = kind === 'request' && wantsStatement ? ' They asked to continue to a personal financial statement.' : '';
  await post(`New ${what} from ${name}. Phone ${esc(clean(contact.phone, 30))}.${extra} <${link}|Open it> (sign-in required)`);
}

// If the borrower's own copy could not be emailed, tell the team to follow up. Name and phone only.
async function warnEmailFailed({ id, kind, contact }) {
  const name = esc(clean(contact.name, 80) || 'A visitor');
  const link = `${config.publicBaseUrl}/admin/${id}`;
  await post(`:warning: The PDF copy of the ${LABEL[kind] || LABEL.statement} did not reach ${name}. Please follow up at ${esc(clean(contact.phone, 30))}. <${link}|Open it> (sign-in required)`);
}

// A new account is waiting for approval. Name only; no email address.
async function notifySignup({ name }) {
  await post(`New account request from ${esc(clean(name, 80) || 'someone')}. <${config.publicBaseUrl}/admin/users|Review it> (sign-in required)`);
}
module.exports = { notifyTeam, warnEmailFailed, notifySignup, post };
