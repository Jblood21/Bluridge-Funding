'use strict';
const config = require('./config');
const { note } = require('./events');

// Sends one email through Resend. Throws on failure. Never logs message bodies or attachments.
async function send({ to, subject, text, replyTo, attachments }) {
  let res;
  try {
    res = await fetch(config.resendApiUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.resendApiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: config.mailFrom,
      to: Array.isArray(to) ? to : [to],
      reply_to: replyTo || undefined,
      subject,
      text,
      attachments: attachments && attachments.length ? attachments : undefined,
    }),
    });
  } catch (e) { note('mail', 'could not reach the mail provider'); throw e; }
  if (!res.ok) { note('mail', `mail provider returned ${res.status}`); throw new Error(`mail provider returned ${res.status}`); }
  note('mail');
}

const footer = `BluRidge Funding · ${config.brandPhone} · ${config.brandSite}`;
const clean = (s, n) => String(s || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);

const DOC = {
  statement: { where: 'in the BluRidge Personal Financial Statement Builder', send: 'your statement' },
  request: { where: 'on the BluRidge financing request page', send: 'your financing request' },
};

function codeEmail(code, kind) {
  const d = DOC[kind] || DOC.statement;
  return {
    subject: 'Your BluRidge Funding confirmation code',
    text:
`Your confirmation code is ${code}.

Enter it ${d.where} to send ${d.send}. It expires in 10 minutes.

If you didn't ask for this code, ignore this email. Nothing was sent.

${footer}`,
  };
}

function clientEmail({ name, phone }) {
  const first = clean(name, 40).split(/\s+/)[0] || 'there';
  return {
    subject: 'Your personal financial statement from BluRidge Funding',
    text:
`Hi ${first},

Your personal financial statement is attached as a PDF. We also sent it to our team. We'll review it and reach you at ${clean(phone, 30)}. Talking it through with us carries no obligation.

Questions? Call us at ${config.brandPhone}.

${footer}

You received this because this address was entered in the BluRidge Personal Financial Statement Builder and confirmed with a one-time code.`,
  };
}

// The email a borrower gets with the one-page summary of a financing request.
function requestEmail({ name, wantsStatement }) {
  const first = clean(name, 40).split(/\s+/)[0] || 'there';
  const stmt = wantsStatement && config.publicBaseUrl ? `${config.publicBaseUrl}/statement` : '';
  const text =
`Hi ${first},

Thank you for sending your financing request to BluRidge Funding. Our team is reviewing it and will contact you to go over initial options.

Your one-page summary is attached as a PDF for your records.
${stmt ? `\nWhen you are ready, you can complete your personal financial statement here: ${stmt}\n` : ''}${config.scheduleLink ? `\nIf you would like to choose a time to talk, you can book one here: ${config.scheduleLink}\n` : ''}
Alan Blood
Managing Partner, BluRidge Funding
${config.brandPhone}

This summary is not an application, a commitment to lend, or an offer of terms.

You received this because this address was entered in the BluRidge financing request and confirmed with a one-time code.`;
  return { subject: 'Your BluRidge Funding financing summary', text };
}

module.exports = { send, codeEmail, clientEmail, requestEmail, clean };
