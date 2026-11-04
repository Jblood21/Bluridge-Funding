'use strict';
// All settings come from environment variables. See DEPLOY.md for what each one does.
const env = process.env;
const isProd = env.NODE_ENV === 'production';

const config = {
  isProd,
  port: Number(env.PORT) || 10000,
  databaseUrl: env.DATABASE_URL || '',
  sessionSecret: env.SESSION_SECRET || '',
  resendApiKey: env.RESEND_API_KEY || '',
  resendApiUrl: env.RESEND_API_URL || 'https://api.resend.com/emails',
  mailFrom: env.MAIL_FROM || '',
  replyTo: env.MAIL_REPLY_TO || 'alanblood@bluridgefunding.com',
  scheduleLink: env.SCHEDULE_LINK || '',
  notifyEmail: env.NOTIFY_EMAIL || 'info@bluridgefunding.com',               // where the site's deal form emails go
  slackWebhookUrl: env.SLACK_WEBHOOK_URL || '',
  turnstileSecret: env.TURNSTILE_SECRET_KEY || '',                              // Cloudflare Turnstile secret key; checks that a person is sending the form
  turnstileVerifyUrl: env.TURNSTILE_VERIFY_URL || 'https://challenges.cloudflare.com/turnstile/v0/siteverify',
  slackApiOverride: env.SLACK_TEST_ALLOW_ANY_URL === 'true',
  publicBaseUrl: (env.PUBLIC_BASE_URL || '').replace(/\/+$/, ''),
  adminUser: env.ADMIN_USER || '',
  adminPassword: env.ADMIN_PASSWORD || '',
  trustProxyHops: Number(env.TRUST_PROXY_HOPS) >= 0 ? Math.floor(Number(env.TRUST_PROXY_HOPS)) : 1,   // how many proxies sit in front: Render alone is 1; Cloudflare in front of Render is 2
  emailLimitPerDay: Number(env.EMAIL_LIMIT_PER_DAY) || 10,
  ipLimitPerHour: Number(env.IP_LIMIT_PER_HOUR) || 30,
  dealLimitPerHour: Number(env.DEAL_LIMIT_PER_HOUR) || 10,                    // site deal form submissions per connection per hour
  verifyDays: Number(env.VERIFY_DAYS) || 30,
  // How long records are kept is a decision for counsel. There is no default in production.
  // Not set (development and tests only) means nothing is ever purged.
  retentionDays: Number(env.RETENTION_DAYS) > 0 ? Math.floor(Number(env.RETENTION_DAYS)) : 0,
  // Access-log rows are kept at least as long as the records they describe.
  auditRetentionDays: Number(env.AUDIT_RETENTION_DAYS) || 730,
  chromiumPath: env.CHROMIUM_PATH || undefined,
  // IndexNow tells Bing (and other search engines) which pages changed. The key is public by design: it sits in a text file on the site.
  indexnowEnabled: env.INDEXNOW === 'on',
  indexnowKey: env.INDEXNOW_KEY || '632ad12fe5fbc5a5dca016c039144728',
  indexnowUrl: env.INDEXNOW_URL || 'https://api.indexnow.org/indexnow',
  brandName: 'BluRidge Funding',
  brandPhone: '385-220-5352',
  brandSite: 'bluridgefunding.com',
  directEmail: 'alanblood@bluridgefunding.com',
};

// In production, refuse to start with missing or weak settings, and say exactly what is wrong.
config.validate = function validate() {
  if (!isProd) return;
  const problems = [];
  if (!config.databaseUrl) problems.push('DATABASE_URL is missing');
  if (config.sessionSecret.length < 32) problems.push('SESSION_SECRET must be at least 32 characters');
  if (!config.resendApiKey) problems.push('RESEND_API_KEY is missing');
  if (!config.mailFrom) problems.push('MAIL_FROM is missing');
  if (!/^https:\/\/hooks\.slack\.com\/services\//.test(config.slackWebhookUrl)) problems.push('SLACK_WEBHOOK_URL must be a Slack incoming webhook address (https://hooks.slack.com/services/...)');
  if (!/^https:\/\//.test(config.publicBaseUrl)) problems.push('PUBLIC_BASE_URL must start with https://');
  if (!/^[1-9]\d*$/.test(String(env.RETENTION_DAYS || '').trim())) problems.push('RETENTION_DAYS is missing. Use a whole number of days. Nothing is deleted before that many days have passed');
  if (config.scheduleLink && !/^https:\/\//.test(config.scheduleLink)) problems.push('SCHEDULE_LINK must start with https://');
  if (!config.turnstileSecret) problems.push('TURNSTILE_SECRET_KEY is missing. Without it the "are you human" check is off');
  if (!config.adminUser) problems.push('ADMIN_USER is missing');
  if (config.adminPassword.length < 12) problems.push('ADMIN_PASSWORD must be at least 12 characters');
  if (problems.length) {
    console.error('Cannot start. Fix these settings:\n - ' + problems.join('\n - '));
    process.exit(1);
  }
};

module.exports = config;
