#!/usr/bin/env node
/**
 * check-tracked-horses.js
 * ---------------------------------------------------------------
 * Run daily, right after fetch-data.js, by the same GitHub Action.
 *
 * What it does:
 *   1. Reads today's data/data.json (already refreshed by fetch-data.js)
 *   2. Pulls every tracked horse from every user, via Supabase's REST
 *      API using the service-role key (bypasses RLS by design — this
 *      script is the one piece of the system allowed to see across
 *      all users, and it only ever runs server-side in GitHub Actions)
 *   3. Matches tracked horse names (case-insensitive) against today's
 *      runners
 *   4. For each new match, looks up the user's email and sends a
 *      notification via Resend
 *   5. Logs the send in notifications_sent so the same race never
 *      triggers a duplicate email
 *
 * Required secrets (set in GitHub repo Settings -> Secrets -> Actions):
 *   SUPABASE_URL              e.g. https://xxxx.supabase.co
 *   SUPABASE_SERVICE_ROLE_KEY  found in Supabase: Project Settings -> API
 *   RESEND_API_KEY             from resend.com after verifying a domain
 *   NOTIFY_FROM_EMAIL          e.g. "Steamer <alerts@yourdomain.com>" —
 *                              must be on the domain you verified in Resend
 *
 * Coverage note: this only catches horses present in today's
 * data/data.json. Right now that means UK & Ireland racing (whatever
 * fetch-data.js is wired up to). Add more regional feeds later and
 * matches widen automatically — no changes needed here.
 * ---------------------------------------------------------------
 */

const fs = require("fs");
const path = require("path");

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const RESEND_API_KEY = process.env.RESEND_API_KEY;
const NOTIFY_FROM_EMAIL = process.env.NOTIFY_FROM_EMAIL || "Steamer <alerts@example.com>";

const DATA_FILE = path.join(__dirname, "..", "data", "data.json");

function normalize(name) {
  return (name || "").trim().toLowerCase();
}

async function supabaseRest(pathAndQuery, options = {}) {
  const res = await fetch(`${SUPABASE_URL}${pathAndQuery}`, {
    ...options,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Supabase ${res.status}: ${body}`);
  }
  return res.status === 204 ? null : res.json();
}

async function getUserEmail(userId) {
  const user = await supabaseRest(`/auth/v1/admin/users/${userId}`);
  return user?.email || null;
}

async function sendEmail(to, horseName, race) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from: NOTIFY_FROM_EMAIL,
      to,
      subject: `${horseName} runs today at ${race.course} (${race.time})`,
      html: `
        <p><strong>${horseName}</strong> is declared to run today.</p>
        <p>${race.course} &middot; ${race.time} &middot; ${race.name || race.grade || ""}</p>
        <p style="color:#888;font-size:12px;">You're getting this because you added ${horseName} to your tracker on Steamer. Remove it any time from the site.</p>
      `
    })
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Resend ${res.status}: ${body}`);
  }
}

async function main() {
  if (!SUPABASE_URL || !SERVICE_KEY) {
    console.log("No Supabase credentials set — skipping tracked-horse check.");
    return;
  }
  if (!RESEND_API_KEY) {
    console.log("No RESEND_API_KEY set — skipping (won't be able to send emails).");
    return;
  }

  const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD

  // Flat list of {name, normalized, course, time, raceLabel} for every runner today
  const runnersToday = [];
  for (const race of data.races || []) {
    for (const runner of race.runners || []) {
      runnersToday.push({
        name: runner.name,
        normalized: normalize(runner.name),
        course: race.course,
        time: race.time,
        raceLabel: race.name || race.grade || ""
      });
    }
  }

  if (runnersToday.length === 0) {
    console.log("No runners in today's data — nothing to check.");
    return;
  }

  const tracked = await supabaseRest(
    "/rest/v1/tracked_horses?select=id,user_id,horse_name"
  );

  console.log(`Checking ${tracked.length} tracked horses against ${runnersToday.length} runners today...`);

  let sent = 0;
  for (const t of tracked) {
    const match = runnersToday.find(r => r.normalized === normalize(t.horse_name));
    if (!match) continue;

    // Upsert into notifications_sent, ignoring if this exact
    // (horse, date, course, time) combination already exists.
    // A non-empty response means this row is brand new -> send the email.
    const inserted = await supabaseRest(
      `/rest/v1/notifications_sent?on_conflict=tracked_horse_id,race_date,course,race_time`,
      {
        method: "POST",
        headers: {
          Prefer: "resolution=ignore-duplicates,return=representation"
        },
        body: JSON.stringify({
          tracked_horse_id: t.id,
          race_date: today,
          course: match.course,
          race_time: match.time
        })
      }
    );

    if (inserted && inserted.length > 0) {
      try {
        const email = await getUserEmail(t.user_id);
        if (email) {
          await sendEmail(email, match.name, match);
          sent++;
          console.log(`Notified ${email} about ${match.name}`);
        }
      } catch (err) {
        console.warn(`Failed to notify for ${match.name}:`, err.message);
      }
    }
  }

  console.log(`Done. Sent ${sent} notification(s).`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
