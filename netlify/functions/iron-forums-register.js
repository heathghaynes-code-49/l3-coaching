// Receives a "Be Our Guest" request from the Iron Forums Houston page.
//
// Guests don't register for a seat. They ask, and Heath connects with them
// personally to save it. For each request:
//   1. A notification goes to Heath at his Iron Forums address (must succeed).
//      It has a "Save their seat" button that opens a ready-written email, to be
//      sent from Heath's own mailbox, with the exact location and parking steps.
//   2. In parallel: the guest gets a short note from Heath saying the request
//      arrived and what happens next (no exact location); and, if the Google
//      Sheet hook is configured, a row is added to the sheet.
//      Neither of these can fail the request, since step 1 already captured it.
//
// The exact room and parking steps live only in the "Save their seat" draft,
// never on the public site and never in the automatic note.
//
// Mirrors iron-forums-inquiry.js: if RESEND_API_KEY isn't set (Deploy Previews,
// where it's deliberately left unconfigured so testing never sends real email),
// this reports success without sending anything.
//
// Optional environment variables (set in Netlify):
//   REGISTRATION_SHEET_URL    the Google Apps Script web-app URL for the sheet
//   REGISTRATION_SHEET_TOKEN  the shared secret the Apps Script checks

const HEATH_ADDRESS = "hhaynes@ironforums.org";
const NOTIFY_FROM = "Iron Forums Houston <diagnostic@l3leadershipcoaching.com>";
const NOTE_FROM = "Heath Haynes <connect@l3leadershipcoaching.com>";
const SHEET_VIEW_URL = "https://docs.google.com/spreadsheets/d/19qE7wVJd7mAnjNRcGstj_z1ZHsE7rMXgjkGgi_wUVSU/edit";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_SUBMIT_MS = 2000;
const ROLES = [
  "Business Owner",
  "Local Pastor",
  "I want to know what Iron Forums is so I can tell others"
];

const PARKING_STEPS = [
  "Once you arrive at 1801 Main St., enter the parking garage (Amegy Bank Parking Garage) on the Fannin Street side.",
  "Grab a ticket, then park on the 3rd floor or higher.",
  "Bring your ticket with you, then take the parking elevator down to the first floor.",
  "When you come out, walk across the grass to the building with the Cafe.",
  "Take the elevator to the 13th floor. The Discovery Green Room (RM 1304) is behind The Cannon reception desk.",
  "Make sure to pick up your voucher for free parking!!"
];

const FIRST_FORUM = "Thursday, January 14, 2027";
const FIRST_FORUM_TIME = "8:00 AM to noon";
// The exact room is only ever given to guests whose seat Heath has saved
// (in the "Save their seat" draft), never on the public site.
const EXACT_PLACE = "Kurio Collective @ The Cannon, 1801 Main St., 13th Floor, Discovery Green Room (RM 1304), behind The Cannon reception desk, Houston, TX 77002";

function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}

function validate(payload) {
  // The honeypot field is deliberately named with nothing resembling a real
  // autofill category (see the diagnostic honeypot fix).
  if (payload.hp) return "honeypot filled";
  for (const key of ["firstName", "lastName"]) {
    const v = clean(payload[key]);
    if (!v || v.length > 60 || /[\r\n]/.test(v)) return "invalid " + key;
  }
  const email = clean(payload.email);
  if (!email || email.length > 320 || !EMAIL_RE.test(email) || /[\r\n]/.test(email)) return "invalid email";
  const phone = clean(payload.phone);
  if (phone.length > 40 || /[\r\n]/.test(phone)) return "invalid phone";
  if (!ROLES.includes(payload.role)) return "invalid role";
  const startedAt = Number(payload.startedAt);
  if (!startedAt || Date.now() - startedAt < MIN_SUBMIT_MS) return "submitted too fast";
  return null;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

// ── The "Save their seat" draft (sent by Heath, from their own mailbox) ────

// encodeURIComponent leaves ' ( ) ! * alone; encode those too so no email app has anything to mangle.
const mailEncode = (t) => encodeURIComponent(t).replace(/['()!*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());

function seatDraftLink(p) {
  const body = [
    `Hey ${p.firstName},`,
    "",
    "Your seat is saved at our first Iron Forums Houston Forum. I'm glad you're coming. Breakfast is on us, and I'll be looking for you at the table.",
    "",
    `Date: ${FIRST_FORUM}`,
    `Time: ${FIRST_FORUM_TIME}`,
    `Place: ${EXACT_PLACE}`,
    "",
    "Parking and getting to us:",
    ...PARKING_STEPS.map((s, i) => `${i + 1}. ${s}`),
    "",
    "If you can't make it, reply and let me know so I can open your seat to someone else. And if you have a question before then, reply to this email. It comes straight to me.",
    "",
    "Heath"
  ].join("\r\n");
  return "mailto:" + encodeURIComponent(p.email).replace("%40", "@")
    + "?subject=" + mailEncode("Your seat at Iron Forums Houston, January 14")
    + "&body=" + mailEncode(body);
}

// ── Emails ─────────────────────────────────────────────────────────────────

function internalHtml(p, sheetWired) {
  const row = (label, value) => `<tr><td style="padding:6px 14px 6px 0;font:700 12px/1.4 -apple-system,Helvetica,Arial,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#5b6b82;vertical-align:top;">${label}</td><td style="padding:6px 0;font:400 15px/1.5 -apple-system,Helvetica,Arial,sans-serif;color:#13233b;">${value}</td></tr>`;
  const sheetLine = sheetWired
    ? `<p style="margin:14px 0 0;font:400 14px/1.5 -apple-system,Helvetica,Arial,sans-serif;color:#13233b;">Added to your <a href="${SHEET_VIEW_URL}" style="color:#043370;font-weight:700;">registration sheet</a>.</p>`
    : "";
  return `
    <div style="font-family:-apple-system,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;">
      <div style="background:#043370;color:#ffffff;padding:22px 26px;border-radius:10px 10px 0 0;">
        <p style="margin:0 0 4px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#dc981b;">Iron Forums Houston</p>
        <p style="margin:0;font-size:20px;font-weight:700;">New guest request</p>
      </div>
      <div style="border:1px solid #e5e1d8;border-top:none;border-radius:0 0 10px 10px;padding:24px 26px;">
        <table style="border-collapse:collapse;">
          ${row("Name", escapeHtml(p.firstName + " " + p.lastName))}
          ${row("Email", escapeHtml(p.email))}
          ${row("Phone", p.phone ? escapeHtml(p.phone) : "<em style=\"color:#8a97a5;\">not given</em>")}
          ${row("Describes them", escapeHtml(p.role))}
        </table>
        <p style="margin:20px 0 0;"><a href="${escapeHtml(seatDraftLink(p))}" style="display:inline-block;background:#043370;color:#ffffff;text-decoration:none;font:700 15px/1 -apple-system,Helvetica,Arial,sans-serif;padding:15px 26px;border-radius:999px;">Save their seat</a></p>
        <p style="margin:10px 0 0;font:400 13px/1.5 -apple-system,Helvetica,Arial,sans-serif;color:#5b6b82;">Opens a ready-written email with the date, exact location, and parking steps. Connect with them first, then send it.</p>
        ${sheetLine}
        <p style="margin:18px 0 0;padding-top:14px;border-top:1px solid #e5e1d8;font:400 12px/1.5 -apple-system,Helvetica,Arial,sans-serif;color:#8a97a5;">Reply to this email to respond directly to ${escapeHtml(p.firstName)}. A short note saying you'll be in touch (with no exact location) was sent to them automatically.</p>
      </div>
    </div>`;
}

const NOTE_PARAGRAPHS = [
  "It's Heath. I got your request, and I'm glad you want to see a Forum for yourself. You don't have to lead alone.",
  "Here's what happens next. I'll reach out to you personally to save you a seat at our first Forum, have food ready for you, and prepare you for the experience. Once your seat is saved, I'll send you the exact location and parking instructions.",
  "In the meantime, if you have a question, reply to this email. It comes straight to me."
];

function noteHtml(p) {
  const para = (t) => `<p style="margin:0 0 14px;font:400 16px/1.65 -apple-system,Helvetica,Arial,sans-serif;color:#13233b;">${escapeHtml(t)}</p>`;
  const detail = (label, value) => `<tr><td style="padding:5px 14px 5px 0;font:700 12px/1.5 -apple-system,Helvetica,Arial,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#5b6b82;vertical-align:top;">${label}</td><td style="padding:5px 0;font:400 15px/1.5 -apple-system,Helvetica,Arial,sans-serif;color:#13233b;">${value}</td></tr>`;
  return `
    <div style="font-family:-apple-system,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;">
      <div style="background:#043370;color:#ffffff;padding:26px;border-radius:10px 10px 0 0;">
        <p style="margin:0 0 6px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#dc981b;">Iron Forums Houston</p>
        <p style="margin:0;font-size:24px;font-weight:700;line-height:1.2;">Got it, ${escapeHtml(p.firstName)}.</p>
      </div>
      <div style="border:1px solid #e5e1d8;border-top:none;border-radius:0 0 10px 10px;padding:26px;">
        <p style="margin:0 0 14px;font:400 16px/1.65 -apple-system,Helvetica,Arial,sans-serif;color:#13233b;">Hey ${escapeHtml(p.firstName)},</p>
        ${NOTE_PARAGRAPHS.map(para).join("")}
        <p style="margin:0 0 24px;font:400 16px/1.5 -apple-system,Helvetica,Arial,sans-serif;color:#13233b;">Heath Haynes<br><span style="color:#5b6b82;font-size:14px;">Houston Forum Facilitator, Iron Forums</span></p>
        <table style="border-collapse:collapse;margin:0 0 6px;">
          ${detail("Date", FIRST_FORUM)}
          ${detail("Time", "8:00 AM &ndash; noon")}
          ${detail("Place", "Kurio Collective @ The Cannon<br>Downtown Houston<br>(exact location once your seat is saved)")}
          ${detail("Cost", "Complimentary for guests, breakfast provided")}
        </table>
        <p style="margin:22px 0 0;padding-top:14px;border-top:1px solid #e5e1d8;font:400 12px/1.5 -apple-system,Helvetica,Arial,sans-serif;color:#8a97a5;">Iron Forums Houston · Connect &raquo; Sharpen &raquo; Grow</p>
      </div>
    </div>`;
}

function noteText(p) {
  return [
    `Hey ${p.firstName},`,
    "",
    ...NOTE_PARAGRAPHS.flatMap((t) => [t, ""]),
    "Heath Haynes",
    "Houston Forum Facilitator, Iron Forums",
    "",
    `Date: ${FIRST_FORUM}`,
    "Time: 8:00 AM - noon",
    "Place: Kurio Collective @ The Cannon, Downtown Houston (exact location once your seat is saved)",
    "Cost: Complimentary for guests, breakfast provided",
    "",
    "Iron Forums Houston · Connect >> Sharpen >> Grow"
  ].join("\n");
}

async function sendEmail(apiKey, body) {
  return fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

// ── Follow-ups that must never fail the request ────────────────────────────

async function sendNote(apiKey, p) {
  try {
    const res = await sendEmail(apiKey, {
      from: NOTE_FROM,
      to: [p.email],
      reply_to: HEATH_ADDRESS,
      subject: "Got it: let's save you a seat at Iron Forums Houston",
      html: noteHtml(p),
      text: noteText(p)
    });
    if (!res.ok) console.error("Resend API error (guest note)", res.status, await res.text());
  } catch (err) {
    console.error("Iron Forums guest note failed:", err);
  }
}

async function addToSheet(p) {
  const url = process.env.REGISTRATION_SHEET_URL;
  if (!url) return;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ token: process.env.REGISTRATION_SHEET_TOKEN || "", event: "guest", registeredAt: new Date().toISOString(), ...p }),
      signal: AbortSignal.timeout(7000)
    });
    const answer = (await res.text()).trim();
    if (!res.ok || answer !== "ok") console.error("Guest sheet did not accept the row:", res.status, answer.slice(0, 200));
  } catch (err) {
    console.error("Adding guest request to the sheet failed:", err);
  }
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: "Method Not Allowed" };
  }

  let raw;
  try {
    raw = JSON.parse(event.body || "{}");
  } catch (err) {
    return { statusCode: 400, body: JSON.stringify({ error: "Invalid submission." }) };
  }

  const rejectReason = validate(raw);
  if (rejectReason) {
    console.log("Rejected Iron Forums guest request:", rejectReason);
    return { statusCode: 400, body: JSON.stringify({ error: "Invalid submission." }) };
  }

  const p = {
    firstName: clean(raw.firstName),
    lastName: clean(raw.lastName),
    email: clean(raw.email),
    phone: clean(raw.phone),
    role: raw.role
  };

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.log("RESEND_API_KEY not set — skipping Iron Forums guest request emails.");
    return { statusCode: 200, body: JSON.stringify({ sent: false, reason: "no-api-key" }) };
  }

  // 1. Notification to Heath. This is the one that must succeed.
  try {
    const res = await sendEmail(apiKey, {
      from: NOTIFY_FROM,
      to: [HEATH_ADDRESS],
      reply_to: p.email,
      subject: `Guest request: ${p.firstName} ${p.lastName} (${p.role === ROLES[2] ? "curious" : p.role})`,
      html: internalHtml(p, Boolean(process.env.REGISTRATION_SHEET_URL))
    });
    if (!res.ok) {
      console.error("Resend API error (notification)", res.status, await res.text());
      return { statusCode: 502, body: JSON.stringify({ error: "Could not send." }) };
    }
  } catch (err) {
    console.error("Iron Forums guest request notification failed:", err);
    return { statusCode: 502, body: JSON.stringify({ error: "Could not send." }) };
  }

  // 2. The note to the guest and the sheet row, together. Both swallow their own errors.
  await Promise.all([sendNote(apiKey, p), addToSheet(p)]);

  return { statusCode: 200, body: JSON.stringify({ sent: true }) };
};
