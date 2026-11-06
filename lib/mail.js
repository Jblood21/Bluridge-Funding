'use strict';
const config = require('./config');

// Sends one email through Resend. Throws on failure. Never logs message bodies or attachments.
async function send({ to, subject, text, html, replyTo, attachments }) {
  const res = await fetch(config.resendApiUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.resendApiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: config.mailFrom,
      to: Array.isArray(to) ? to : [to],
      reply_to: replyTo || undefined,
      subject,
      text,
      html: html || undefined,
      attachments: attachments && attachments.length ? attachments : undefined,
    }),
  });
  if (!res.ok) throw new Error(`mail provider returned ${res.status}`);
}

const footer = `BluRidge Funding · ${config.brandPhone} · ${config.brandSite}`;
const clean = (s, n) => String(s || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);


// ---- HTML versions. Tables and inline styles only, so they hold up in Outlook, Gmail and Apple Mail. ----
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const FONT = "Arial, Helvetica, sans-serif";
const C = { navy: '#1A252F', ink: '#2C3E50', text: '#3A4A5A', blue: '#6B8CAE', gold: '#C9A962', cream: '#FAFAF8', line: '#E4E2DA' };
const asset = (p) => (config.publicBaseUrl ? `${config.publicBaseUrl}${p}` : '');

function para(t) { return `<p style="margin:0 0 16px;font:16px/1.6 ${FONT};color:${C.text};">${t}</p>`; }
function link(href, label) { return `<a href="${esc(href)}" style="color:${C.navy};font-weight:bold;text-decoration:underline;">${esc(label)}</a>`; }
function button(href, label) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 20px;"><tr><td style="background:${C.navy};border-radius:4px;"><a href="${esc(href)}" style="display:inline-block;padding:13px 26px;font:bold 15px ${FONT};color:#FFFFFF;text-decoration:none;">${esc(label)}</a></td></tr></table>`;
}

// The shared frame: logo on top, a thin gold rule, the body, and a quiet footer.
function frame({ preheader, body, footerNote }) {
  const logo = asset('/images/logo-horizontal.png');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>BluRidge Funding</title></head>
<body style="margin:0;padding:0;background:${C.cream};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.cream};">${esc(preheader || '')}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.cream};"><tr><td align="center" style="padding:28px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#FFFFFF;border:1px solid ${C.line};">
<tr><td style="padding:26px 32px 18px;">${logo ? `<img src="${esc(logo)}" width="190" alt="BluRidge Funding" style="display:block;border:0;height:auto;width:190px;max-width:100%;">` : `<span style="font:bold 20px ${FONT};color:${C.navy};">BluRidge Funding</span>`}</td></tr>
<tr><td style="padding:0 32px;"><div style="height:2px;background:${C.gold};line-height:2px;font-size:0;">&nbsp;</div></td></tr>
<tr><td style="padding:28px 32px 8px;">${body}</td></tr>
<tr><td style="padding:12px 32px 28px;">
<div style="border-top:1px solid ${C.line};padding-top:16px;font:12px/1.6 ${FONT};color:#6B7785;">${footerNote ? `${footerNote}<br><br>` : ''}BluRidge Funding &middot; ${esc(config.brandPhone)} &middot; <a href="https://${esc(config.brandSite)}" style="color:#6B7785;">${esc(config.brandSite)}</a></div>
</td></tr>
</table></td></tr></table></body></html>`;
}

// Alan's signature: small headshot beside a text block. If images are blocked, the text stands alone.
function signature() {
  const photo = asset('/images/alan-blood.jpg');
  const text = `<div style="font:bold 16px ${FONT};color:${C.navy};">Alan Blood</div><div style="font:14px/1.6 ${FONT};color:${C.text};">Managing Partner, BluRidge Funding<br>${esc(config.brandPhone)}</div>`;
  if (!photo) return `<div style="margin:8px 0 20px;">${text}</div>`;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 20px;"><tr><td valign="middle" style="padding-right:14px;"><img src="${esc(photo)}" width="64" height="64" alt="Alan Blood" style="display:block;border:0;border-radius:32px;width:64px;height:64px;"></td><td valign="middle">${text}</td></tr></table>`;
}

const DOC = {
  statement: { where: 'in the BluRidge Personal Financial Statement Builder', send: 'your statement' },
  request: { where: 'on the BluRidge financing request page', send: 'your financing request' },
  packet: { where: 'on the BluRidge loan packet page', send: 'your loan packet' },
};

function codeEmail(code, kind) {
  const d = DOC[kind] || DOC.statement;
  const body =
    para('Your confirmation code is:') +
    `<div style="margin:0 0 20px;padding:18px 0;text-align:center;background:${C.cream};border:1px solid ${C.line};font:bold 34px ${FONT};letter-spacing:8px;color:${C.navy};">${esc(code)}</div>` +
    para(`Enter it ${esc(d.where)} to send ${esc(d.send)}. It expires in 10 minutes.`) +
    para(`If you didn&rsquo;t ask for this code, ignore this email. Nothing was sent.`);
  return {
    subject: 'Your BluRidge Funding confirmation code',
    html: frame({ preheader: `Your code is ${code}. It expires in 10 minutes.`, body }),
    text:
`Your confirmation code is ${code}.

Enter it ${d.where} to send ${d.send}. It expires in 10 minutes.

If you didn't ask for this code, ignore this email. Nothing was sent.

${footer}`,
  };
}

function clientEmail({ name, phone }) {
  const first = clean(name, 40).split(/\s+/)[0] || 'there';
  const body =
    para(`Hi ${esc(first)},`) +
    para(`Your personal financial statement is attached as a PDF. We also sent it to our team. We&rsquo;ll review it and reach you at ${esc(clean(phone, 30))}. Talking it through with us carries no obligation.`) +
    para(`Questions? Call us at ${esc(config.brandPhone)} or email me directly at ${link('mailto:' + config.directEmail, config.directEmail)}.`) +
    signature();
  return {
    subject: 'Your personal financial statement from BluRidge Funding',
    html: frame({
      preheader: 'Your statement is attached as a PDF.',
      body,
      footerNote: 'You received this because this address was entered in the BluRidge Personal Financial Statement Builder and confirmed with a one-time code.',
    }),
    text:
`Hi ${first},

Your personal financial statement is attached as a PDF. We also sent it to our team. We'll review it and reach you at ${clean(phone, 30)}. Talking it through with us carries no obligation.

Questions? Call us at ${config.brandPhone} or email me directly at ${config.directEmail}.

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
  const body =
    para(`Hi ${esc(first)},`) +
    para('Thank you for sending your financing request to BluRidge Funding. Our team is reviewing it and will contact you to go over initial options.') +
    para('Your one-page summary is attached as a PDF for your records.') +
    (stmt ? para('When you are ready, you can complete your personal financial statement:') + button(stmt, 'Complete my statement') : '') +
    (config.scheduleLink ? para(`If you would like to choose a time to talk, you can ${link(config.scheduleLink, 'book one here')}.`) : '') +
    signature();
  return {
    subject: 'Your BluRidge Funding financing summary',
    html: frame({
      preheader: 'Your one-page summary is attached.',
      body,
      footerNote: 'This summary is not an application, a commitment to lend, or an offer of terms.<br>You received this because this address was entered in the BluRidge financing request and confirmed with a one-time code.',
    }),
    text,
  };
}

// The email a borrower gets with the full loan packet: deal summary, income statement, personal financial statement and the document list.
function packetEmail({ name }) {
  const first = clean(name, 40).split(/\s+/)[0] || 'there';
  const text =
`Hi ${first},

Thank you for sending your loan packet to BluRidge Funding. Our team is reviewing it and will contact you to go over initial options.

Your packet is attached as a PDF. It holds your deal summary, your income statement, and your personal financial statement.

Two things you can do now:
1. Sign and date the personal financial statement page.
2. Start gathering the documents listed on the last page. You do not need everything before we talk.
${config.scheduleLink ? `\nIf you would like to choose a time to talk, you can book one here: ${config.scheduleLink}\n` : ''}
Alan Blood
Managing Partner, BluRidge Funding
${config.brandPhone}

This packet is not an application, a commitment to lend, or an offer of terms.

You received this because this address was entered in the BluRidge loan packet and confirmed with a one-time code.`;
  const body =
    para(`Hi ${esc(first)},`) +
    para('Thank you for sending your loan packet to BluRidge Funding. Our team is reviewing it and will contact you to go over initial options.') +
    para('Your packet is attached as a PDF. It holds your deal summary, your income statement, and your personal financial statement.') +
    para('Two things you can do now: sign and date the personal financial statement page, and start gathering the documents listed on the last page. You do not need everything before we talk.') +
    (config.scheduleLink ? para(`If you would like to choose a time to talk, you can ${link(config.scheduleLink, 'book one here')}.`) : '') +
    signature();
  return {
    subject: 'Your BluRidge Funding loan packet',
    html: frame({
      preheader: 'Your loan packet is attached as a PDF.',
      body,
      footerNote: 'This packet is not an application, a commitment to lend, or an offer of terms.<br>You received this because this address was entered in the BluRidge loan packet and confirmed with a one-time code.',
    }),
    text,
  };
}

module.exports = { send, codeEmail, clientEmail, requestEmail, packetEmail, clean };
