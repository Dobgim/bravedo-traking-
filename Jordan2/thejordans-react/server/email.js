/*
 * Emails, sent through your own mailbox (SMTP).
 *
 * Environment variables:
 *   SMTP_HOST   e.g. smtp.hostinger.com
 *   SMTP_PORT   465 (SSL) or 587
 *   SMTP_USER   support@worldbridgexpress.com
 *   SMTP_PASS   the mailbox password
 *   SMTP_FROM   optional, defaults to SMTP_USER
 *
 * notifyShipment() is the old Supabase "notify-shipment" function: emails to
 * the sender and receiver when a shipment is created or its status changes,
 * reminders, the admin's own emails, resending failed ones, and the notice to
 * the company when a receiver saves delivery instructions. Everything sent is
 * written to email_log.
 */
import nodemailer from 'nodemailer';
import { one, query } from './db.js';

const env = (k) => process.env[k] || '';
export const smtpConfigured = () => !!(env('SMTP_HOST') && env('SMTP_USER') && env('SMTP_PASS'));

const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const STATUS_TEXT = {
  'Label Created': 'has a shipping label and is waiting to be handed over to us.',
  'Facility Received': 'has arrived at our facility and is being prepared for departure.',
  'In Transit': 'is on its way to the destination.',
  'Out for Delivery': 'is out for delivery and will arrive soon.',
  Delivered: 'has been delivered.',
  Delayed: 'is delayed. We are working to get it moving again and will update you shortly.',
  'On Hold': 'is temporarily on hold. Our team will update you shortly.',
  Cancelled: 'has been cancelled. Contact us if you have any questions.',
};

function fmtDate(v) {
  if (!v) return '';
  const s = v instanceof Date ? v.toISOString() : String(v);
  const d = new Date(s.length === 10 ? s + 'T00:00:00Z' : s);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function money(v, currency = 'USD') {
  const n = Number(v);
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(n);
  } catch {
    return `${currency} ${n.toFixed(2)}`;
  }
}

const clearanceOn = (s) => s.clearance_visible === true && Number(s.amount_due) > 0;
const messageHtml = (text) => esc(text).replace(/\r?\n/g, '<br>');

/* ---------------- transport ---------------- */
function makeTransport() {
  const port = Number(env('SMTP_PORT') || 465);
  return nodemailer.createTransport({
    host: env('SMTP_HOST'),
    port,
    secure: port === 465,
    auth: { user: env('SMTP_USER'), pass: env('SMTP_PASS') },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 30000,
  });
}

/** Sends one email; retries dropped connections (not wrong passwords or rejected addresses). */
export async function sendMail(mail) {
  let last;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await makeTransport().sendMail(mail);
    } catch (err) {
      last = err;
      const msg = String(err?.message || err);
      if (/auth|535|550|553|554|invalid login/i.test(msg)) break;
      if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 1500));
    }
  }
  throw last;
}

const fromLine = (companyName) =>
  `"${String(companyName || 'WorldBridgeXpress').replace(/"/g, '')}" <${env('SMTP_FROM') || env('SMTP_USER')}>`;

/* ---------------- layout ---------------- */
function frame(company, bodyHtml) {
  const contact = [company.company_phone, company.company_email].filter(Boolean).map(esc).join(' &nbsp;·&nbsp; ');
  return `<!doctype html><html><body style="margin:0;background:#f3f3f6;font-family:Arial,Helvetica,sans-serif;color:#11194e">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f3f6;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:#fff;border-radius:12px;overflow:hidden">
<tr><td style="background:#11194e;padding:22px 28px;color:#fff">
  <div style="font-size:18px;font-weight:bold">${esc(company.company_name || 'WorldBridgeXpress Logistics & Freight')}</div>
</td></tr>
<tr><td style="height:4px;background:#fe000b"></td></tr>
<tr><td style="padding:28px">${bodyHtml}</td></tr>
<tr><td style="background:#f7f7fa;padding:16px 28px;font-size:12px;line-height:1.6;color:#6b7090">
  ${company.company_address ? esc(company.company_address) + '<br>' : ''}${contact}
</td></tr>
</table></td></tr></table></body></html>`;
}

const button = (href, label) =>
  `<p style="margin:24px 0 8px;text-align:center"><a href="${esc(href)}" style="display:inline-block;background:#fe000b;color:#fff;text-decoration:none;font-weight:bold;padding:13px 26px;border-radius:8px;font-size:15px">${esc(label)}</a></p>`;

function shipmentHtml(o) {
  const { s, co } = o;
  const rows = [
    ['Tracking number', s.tracking_number],
    ['Status', s.status],
    ['From', s.origin],
    ['To', s.destination],
    [o.role === 'sender' ? 'Receiver' : 'Sender', (o.role === 'sender' ? s.receiver?.name : s.sender?.name) || ''],
    ['Freight', s.freight_type],
    ['Weight', s.weight],
    ['Expected delivery', [fmtDate(s.estimated_delivery), s.estimated_delivery_time].filter(Boolean).join(', ')],
    ['Latest update', [o.latest?.location, o.latest?.note].filter(Boolean).join(' — ')],
    ['Amount due (clearance)', clearanceOn(s) ? money(s.amount_due, s.invoice?.currency || 'USD') : ''],
    ['Clearance', clearanceOn(s) ? s.clearance_note || 'Outstanding payment required to release this shipment.' : ''],
  ].filter(([, v]) => v);
  return frame(
    co,
    `<h1 style="margin:0 0 12px;font-size:21px">${esc(o.heading)}</h1>
  <p style="margin:0 0 18px;font-size:15px;line-height:1.55;color:#3b4060">Hello ${esc(o.name || 'there')},<br>${o.intro}</p>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px">
  ${rows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:9px 0;border-bottom:1px solid #eeeff3;color:#6b7090;width:42%">${esc(k)}</td><td style="padding:9px 0;border-bottom:1px solid #eeeff3;font-weight:bold">${esc(v)}</td></tr>`
    )
    .join('')}
  </table>
  ${button(o.trackUrl, 'Track your shipment live')}
  <p style="margin:0;text-align:center;font-size:12px;color:#8a8fa6">See it move on the map and download your invoice.</p>`
  );
}

const settings = () => one('select * from public.settings where id = 1').then((r) => r || {});

/* ---------------- account emails ---------------- */

/** Email confirmation / password reset. kind: 'confirm' | 'reset'. */
export async function sendAccountEmail(kind, to, link, name = '') {
  const co = await settings();
  const confirm = kind === 'confirm';
  const subject = confirm ? `Confirm your ${co.company_name || 'WorldBridgeXpress'} account` : 'Reset your password';
  const html = frame(
    co,
    `<h1 style="margin:0 0 12px;font-size:21px">${confirm ? 'Welcome! Please confirm your email' : 'Choose a new password'}</h1>
     <p style="margin:0 0 6px;font-size:15px;line-height:1.55;color:#3b4060">Hello ${esc(name || 'there')},<br>${
       confirm
         ? 'Thank you for creating an account. Click the button below to confirm your email address and open your account.'
         : 'We received a request to reset the password of your account. Click the button below to choose a new one. If you did not ask for this, you can ignore this email.'
     }</p>
     ${button(link, confirm ? 'Confirm my email' : 'Choose a new password')}
     <p style="margin:0;text-align:center;font-size:12px;color:#8a8fa6">This link expires in ${confirm ? '24 hours' : '1 hour'}.</p>`
  );
  await sendMail({
    from: fromLine(co.company_name),
    to,
    replyTo: co.company_email || undefined,
    subject,
    html,
    text: `${subject}\n\n${link}`,
  });
}

/* ---------------- shipment emails ---------------- */

/**
 * type: 'created' | 'status' | 'delivery_instruction' (automatic) or
 *       'reminder' | 'resend' | 'custom' (from the dashboard; extra = { subject, message, to }).
 * Returns { sent, failed, error? }.
 */
export async function notifyShipment(shipmentId, type, extra = {}) {
  const resend = type === 'resend';
  const reminder = type === 'reminder';
  const custom = type === 'custom';
  const customSubject = String(extra.subject || '').trim().slice(0, 200);
  const customMessage = String(extra.message || '').trim().slice(0, 5000);
  const customTo = Array.isArray(extra.to) && extra.to.length ? extra.to : ['receiver', 'sender'];
  if (custom && (!customSubject || !customMessage)) throw Object.assign(new Error('Please write a subject and a message.'), { status: 400 });

  const [s, co, ev, past] = await Promise.all([
    one('select * from public.shipments where id = $1', [shipmentId]),
    settings(),
    query('select location, note from public.shipment_events where shipment_id = $1 order by date desc, created_at desc limit 1', [shipmentId]),
    resend
      ? query('select id, recipient, kind, ok, subject, message, created_at from public.email_log where shipment_id = $1 order by created_at asc', [
          shipmentId,
        ])
      : Promise.resolve([]),
  ]);
  if (!s) throw Object.assign(new Error('Shipment not found.'), { status: 404 });

  // automatic created / status emails only when switched on in Settings
  if ((type === 'created' || type === 'status') && co.auto_emails === false) return { sent: 0, failed: 0, skipped: true };

  const site = String(env('SITE_URL') || co.company_website || 'https://worldbridgexpress.com').replace(/\/+$/, '');
  const trackUrl = `${site.startsWith('http') ? site : 'https://' + site}/track?code=${encodeURIComponent(s.tracking_number)}`;
  const latest = ev[0] || null;

  const recipients = ['sender', 'receiver']
    .map((role) => ({ role, email: String(s[role]?.email || '').trim(), name: String(s[role]?.name || '') }))
    .filter((r) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email));
  let unique = recipients.filter((r, i) => recipients.findIndex((x) => x.email.toLowerCase() === r.email.toLowerCase()) === i);
  if (custom) unique = unique.filter((r) => customTo.includes(r.role));
  if (custom && !unique.length) return { sent: 0, failed: 0, error: 'There is no email address for the selected recipient.' };

  const history = (email) =>
    past.filter((p) => String(p.recipient).toLowerCase() === email.toLowerCase() && ['created', 'status', 'reminder', 'custom'].includes(p.kind));
  const instructionHistory = past.filter((p) => p.kind === 'delivery_instruction');
  const latestInstruction = instructionHistory[instructionHistory.length - 1];
  const resendInstruction = resend && !!latestInstruction && !latestInstruction.ok;
  if (resend) {
    unique = unique.filter((r) => {
      const h = history(r.email);
      return h.length > 0 && !h[h.length - 1].ok;
    });
    if (!unique.length && !resendInstruction) return { sent: 0, failed: 0, reason: 'nothing to resend' };
  }
  const kindFor = (email) => {
    if (custom) return 'custom';
    if (reminder) return 'reminder';
    if (resend) {
      const h = history(email);
      if (h.length && h[h.length - 1].kind === 'custom') return 'custom';
      return history(email).some((p) => p.kind === 'created' && p.ok) ? 'status' : 'created';
    }
    return type === 'created' ? 'created' : 'status';
  };
  const subjectFor = (kind) =>
    kind === 'created'
      ? `Shipment ${s.tracking_number} created — ${s.origin} to ${s.destination}`
      : kind === 'delivery_instruction'
        ? `Delivery instruction for shipment ${s.tracking_number}`
        : kind === 'reminder'
          ? clearanceOn(s)
            ? `Reminder: payment required to release shipment ${s.tracking_number}`
            : `Reminder: shipment ${s.tracking_number} is ${s.status}`
          : `Shipment ${s.tracking_number} is now ${s.status}`;

  const log = (to, kind, ok, error = '', subject, message) =>
    query('insert into public.email_log (shipment_id, recipient, subject, kind, ok, error, message) values ($1, $2, $3, $4, $5, $6, $7)', [
      shipmentId,
      to,
      subject || subjectFor(kind),
      kind,
      ok,
      String(error).slice(0, 500),
      message || '',
    ]);
  const lastCustom = (email) => {
    const h = history(email);
    const e = h[h.length - 1];
    return { subject: String(e?.subject || ''), message: String(e?.message || '') };
  };

  const instructionRecipient = String(co.company_email || env('SMTP_USER') || 'Company inbox not configured').trim();
  if (!smtpConfigured()) {
    const reason = 'Email is not configured yet (SMTP settings missing).';
    if (!resend)
      await Promise.all(unique.map((r) => log(r.email, kindFor(r.email), false, reason, custom ? customSubject : undefined, custom ? customMessage : undefined)));
    if (type === 'delivery_instruction') await log(instructionRecipient, 'delivery_instruction', false, reason);
    return { sent: 0, failed: unique.length + (type === 'delivery_instruction' || resendInstruction ? 1 : 0), error: reason };
  }

  const from = fromLine(co.company_name);
  const instructionSubject = subjectFor('delivery_instruction');
  const sendInstructionNotice = async () => {
    try {
      await sendMail({
        from,
        to: instructionRecipient,
        replyTo: co.company_email || undefined,
        subject: instructionSubject,
        html: `<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;color:#11194e">
          <h2>Delivery instruction received</h2>
          <p>The receiver selected a delivery instruction for shipment <strong>${esc(s.tracking_number)}</strong>.</p>
          <p><strong>Instruction:</strong> ${esc(s.delivery_instruction || '—')}</p>
          ${s.delivery_instruction_note ? `<p><strong>Details:</strong> ${esc(s.delivery_instruction_note)}</p>` : ''}
          <p><strong>Shipment status:</strong> ${esc(s.status)}</p>
          <p><a href="${esc(trackUrl)}">View shipment tracking</a></p>
        </body></html>`,
        text: `${instructionSubject}\n\nInstruction: ${s.delivery_instruction || '—'}${
          s.delivery_instruction_note ? `\nDetails: ${s.delivery_instruction_note}` : ''
        }\n\n${trackUrl}`,
      });
      if (resendInstruction) {
        await query("delete from public.email_log where shipment_id = $1 and kind = 'delivery_instruction' and not ok", [shipmentId]);
      } else {
        await log(instructionRecipient, 'delivery_instruction', true);
      }
      return true;
    } catch (err) {
      if (!resendInstruction) await log(instructionRecipient, 'delivery_instruction', false, String(err?.message || err));
      return false;
    }
  };

  if (type === 'delivery_instruction') {
    const sent = await sendInstructionNotice();
    return { sent: sent ? 1 : 0, failed: sent ? 0 : 1 };
  }

  let sent = 0;
  let lastError = '';
  for (const r of unique) {
    const kind = kindFor(r.email);
    const created = kind === 'created';
    const own = kind === 'custom' ? (custom ? { subject: customSubject, message: customMessage } : lastCustom(r.email)) : null;
    if (own && (!own.subject || !own.message)) continue;
    const subject = own ? own.subject : subjectFor(kind);
    const due = clearanceOn(s)
      ? ` <strong>An outstanding clearance payment of ${esc(money(s.amount_due, s.invoice?.currency || 'USD'))} is required to release it.</strong> Please contact our support team to arrange payment.`
      : '';
    const intro = created
      ? `A new shipment ${r.role === 'sender' ? 'you are sending' : 'addressed to you'} has been created. Your tracking number is <strong>${esc(s.tracking_number)}</strong>.`
      : kind === 'reminder'
        ? `This is a reminder about your shipment <strong>${esc(s.tracking_number)}</strong>, which ${esc(STATUS_TEXT[s.status] || `is ${s.status}.`)}${due}`
        : `Your shipment <strong>${esc(s.tracking_number)}</strong> ${esc(STATUS_TEXT[s.status] || `is now ${s.status}.`)}${due}`;
    const heading = own ? own.subject : created ? 'Your shipment has been created' : kind === 'reminder' ? `Reminder: ${s.status}` : `Status update: ${s.status}`;
    try {
      await sendMail({
        from,
        to: r.email,
        replyTo: co.company_email || undefined,
        subject,
        html: shipmentHtml({ heading, intro: own ? messageHtml(own.message) : intro, s, role: r.role, name: r.name, trackUrl, latest, co }),
        text: `${own ? own.message : subject}\n\nTrack it live: ${trackUrl}`,
      });
      sent++;
      if (resend) {
        const failedIds = history(r.email)
          .filter((p) => !p.ok)
          .map((p) => p.id);
        if (failedIds.length) await query('delete from public.email_log where id = any($1::bigint[])', [failedIds]);
      }
      await log(r.email, kind, true, '', own?.subject, own?.message);
    } catch (err) {
      lastError = String(err?.message || err);
      if (!resend) await log(r.email, kind, false, lastError, own?.subject, own?.message);
    }
  }
  const instructionSent = resendInstruction ? await sendInstructionNotice() : false;
  if (resendInstruction && !instructionSent) lastError = lastError || 'Could not send the delivery instruction email.';
  return {
    sent: sent + (instructionSent ? 1 : 0),
    failed: unique.length - sent + (resendInstruction && !instructionSent ? 1 : 0),
    error: lastError || undefined,
  };
}
