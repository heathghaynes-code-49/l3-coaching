// Receives a "next step" response from the Pilot Forum page (ironforums-next.html).
//
// For each response:
//   1. A notification with every answer goes to Heath (must succeed).
//   2. If they asked for it, they get an invite they can use with a guest.
//   3. If the Google Sheet hook is configured, a row is added to the
//      "Pilot Responses" tab. A failure here doesn't fail the submission,
//      since the email already holds everything.
//
// Like the other Iron Forums functions: without RESEND_API_KEY (Deploy
// Previews) nothing is sent or saved, and it reports success.

const HEATH_ADDRESS = "hhaynes@ironforums.org";
const NOTIFY_FROM = "Iron Forums Houston <diagnostic@l3leadershipcoaching.com>";
const INVITE_FROM = "Heath Haynes <connect@l3leadershipcoaching.com>";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_SUBMIT_MS = 2000;
const CHOICES = {
  in: "I'm in (founding member)",
  interested: "Interested, let's talk",
  later: "Not right now, keep me posted"
};

function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}

function validate(payload) {
  if (payload.hp) return "honeypot filled";
  for (const key of ["firstName", "lastName"]) {
    const v = clean(payload[key]);
    if (!v || v.length > 60 || /[\r\n]/.test(v)) return "invalid " + key;
  }
  const email = clean(payload.email);
  if (!email || email.length > 320 || !EMAIL_RE.test(email) || /[\r\n]/.test(email)) return "invalid email";
  const phone = clean(payload.phone);
  if (phone.length > 40 || /[\r\n]/.test(phone)) return "invalid phone";
  if (payload.choice && !Object.prototype.hasOwnProperty.call(CHOICES, payload.choice)) return "invalid choice";
  if (!payload.choice && payload.scholarship !== true) return "nothing selected";
  if (clean(payload.valuable).length > 2000) return "answer too long";
  if (clean(payload.guest).length > 200) return "guest too long";
  const startedAt = Number(payload.startedAt);
  if (!startedAt || Date.now() - startedAt < MIN_SUBMIT_MS) return "submitted too fast";
  return null;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

// The invite someone can ask to have emailed to themselves. The only thing from
// the form in it is the first name, and only if it looks like a name, so the
// form can't be used to send someone else's message.
const INTRO_LINE = "I want to connect you with Heath Haynes, who facilitates the Houston Iron Forum I told you about, so he can get you a seat at the table.";
const INTRO_LINK = "mailto:?cc=" + HEATH_ADDRESS
  + "&subject=" + encodeURIComponent("Introducing you to Heath, Iron Forums Houston")
  + "&body=" + encodeURIComponent("I want to connect you with Heath Haynes (copied here), who facilitates the Houston Iron Forum I told you about, so he can get you a seat at the table.");
const LEAD_LINE = "Who came to mind this morning? Tell them why it mattered to you, in your own words. When they're interested in being a guest or joining, connect us.";

function inviteEmail(p) {
  const name = /^[\p{L}' -]{1,30}$/u.test(p.firstName) ? p.firstName : "there";
  const copy = INTRO_LINE + " His email is " + HEATH_ADDRESS + ".";
  const para = "margin:0 0 16px;font:400 16px/1.6 Helvetica,Arial,sans-serif;color:#13233b;";
  return {
    subject: "Your invite for the Houston Iron Forum",
    html: `
    <div style="max-width:560px;margin:0 auto;">
      <div style="background:#043370;padding:22px 26px;border-radius:10px 10px 0 0;font:700 13px/1.4 Helvetica,Arial,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:#dc981b;">Iron Forums Houston</div>
      <div style="border:1px solid #e5e1d8;border-top:none;border-radius:0 0 10px 10px;padding:26px;">
        <p style="${para}">Hey ${escapeHtml(name)},</p>
        <p style="${para}">${escapeHtml(LEAD_LINE)}</p>
        <p style="margin:0 0 22px;"><a href="${escapeHtml(INTRO_LINK)}" style="display:inline-block;background:#043370;color:#ffffff;text-decoration:none;font:700 15px/1 Helvetica,Arial,sans-serif;padding:15px 26px;border-radius:999px;">Introduce us</a></p>
        <p style="${para}margin-bottom:8px;">Rather text them? Copy this:</p>
        <p style="${para}background:#fdf3dc;border-radius:10px;padding:14px 16px;">${escapeHtml(copy)}</p>
        <p style="${para}margin-bottom:0;">Heath</p>
      </div>
    </div>`,
    text: `Hey ${name},\n\n${LEAD_LINE}\n\nWhen you're ready, email them and copy me at ${HEATH_ADDRESS}. Or text them this:\n\n${copy}\n\nHeath`
  };
}

async function sendInvite(apiKey, p) {
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: INVITE_FROM, to: [p.email], reply_to: HEATH_ADDRESS, ...inviteEmail(p) })
    });
    if (!res.ok) console.error("Resend API error (invite)", res.status, await res.text());
    return res.ok;
  } catch (err) {
    console.error("Iron Forums invite email failed:", err);
    return false;
  }
}

function notificationHtml(p) {
  const row = (label, value) => `<tr><td style="padding:6px 14px 6px 0;font:700 12px/1.5 Helvetica,Arial,sans-serif;text-transform:uppercase;color:#5b6b82;vertical-align:top;">${label}</td><td style="padding:6px 0;font:400 15px/1.5 Helvetica,Arial,sans-serif;color:#13233b;white-space:pre-wrap;">${value ? escapeHtml(value) : "<em style=\"color:#8a97a5;\">not given</em>"}</td></tr>`;
  return `
    <div style="font-family:Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;">
      <div style="background:#043370;color:#ffffff;padding:22px 26px;border-radius:10px 10px 0 0;">
        <p style="margin:0 0 4px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#dc981b;">Iron Forums Houston</p>
        <p style="margin:0;font-size:20px;font-weight:700;">Pilot Forum next step</p>
      </div>
      <div style="border:1px solid #e5e1d8;border-top:none;border-radius:0 0 10px 10px;padding:24px 26px;">
        <table style="border-collapse:collapse;">
          ${row("Name", p.firstName + " " + p.lastName)}
          ${row("Email", p.email)}
          ${row("Phone", p.phone)}
          ${row("Next step", p.choice)}
          ${row("Scholarships", p.scholarship ? "YES, wants to help fund" : "No")}
          ${row("Most valuable", p.valuable)}
          ${row("Inviting", p.guest)}
          ${row("Invite email", p.sendInvite ? "Asked for it" : "No")}
        </table>
        <p style="margin:18px 0 0;font:400 12px/1.5 Helvetica,Arial,sans-serif;color:#8a97a5;">Reply to this email to respond directly to ${escapeHtml(p.firstName)}.</p>
      </div>
    </div>`;
}

async function addToSheet(p) {
  const url = process.env.REGISTRATION_SHEET_URL;
  if (!url) return;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ token: process.env.REGISTRATION_SHEET_TOKEN || "", event: "response", registeredAt: new Date().toISOString(), ...p }),
      signal: AbortSignal.timeout(7000)
    });
    const answer = (await res.text()).trim();
    if (!res.ok || answer !== "ok") console.error("Response sheet did not accept the row:", res.status, answer.slice(0, 200));
  } catch (err) {
    console.error("Adding response to the sheet failed:", err);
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
    return { statusCode: 400, body: JSON.stringify({ error: "Invalid JSON." }) };
  }

  const rejectReason = validate(raw || {});
  if (rejectReason) {
    console.log("Rejected Iron Forums next-step response:", rejectReason);
    return { statusCode: 400, body: JSON.stringify({ error: "Invalid submission." }) };
  }

  const p = {
    firstName: clean(raw.firstName),
    lastName: clean(raw.lastName),
    email: clean(raw.email),
    phone: clean(raw.phone),
    choice: CHOICES[raw.choice] || "",
    scholarship: raw.scholarship === true,
    valuable: clean(raw.valuable),
    guest: clean(raw.guest),
    sendInvite: raw.sendInvite === true
  };

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.log("RESEND_API_KEY not set — skipping next-step email.");
    return { statusCode: 200, body: JSON.stringify({ sent: false, reason: "no-api-key" }) };
  }

  const tags = [p.choice, p.scholarship ? "Scholarships" : ""].filter(Boolean).join(" + ");
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: NOTIFY_FROM,
        to: [HEATH_ADDRESS],
        reply_to: p.email,
        subject: `Pilot next step: ${p.firstName} ${p.lastName} (${tags})`,
        html: notificationHtml(p)
      })
    });
    if (!res.ok) {
      console.error("Resend API error (next step)", res.status, await res.text());
      return { statusCode: 502, body: JSON.stringify({ error: "Could not send." }) };
    }
  } catch (err) {
    console.error("Iron Forums next-step notification failed:", err);
    return { statusCode: 502, body: JSON.stringify({ error: "Could not send." }) };
  }

  const [inviteSent] = await Promise.all([
    p.sendInvite ? sendInvite(apiKey, p) : Promise.resolve(null),
    addToSheet({ ...p, scholarship: p.scholarship ? "Yes" : "" })
  ]);

  return { statusCode: 200, body: JSON.stringify({ sent: true, inviteSent }) };
};
