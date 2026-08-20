// POST /api/send-prayer-notifications
// Triggered every minute by the pg_cron job set up in supabase_schema.sql.
// Not meant to be called by the app directly.
//
// Required Vercel env vars:
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY  — same as subscribe.js
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY      — from `npx web-push generate-vapid-keys`
//   VAPID_SUBJECT                            — e.g. "mailto:you@example.com"
//   CRON_SECRET                              — any random string you choose; must match
//                                               the "Bearer ..." value in supabase_schema.sql

const { createClient } = require('@supabase/supabase-js');
const webpush = require('web-push');

const PRAYER_NAMES = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];

function shiftTimeString(timeStr, offsetMinutes) {
  if (!timeStr || !offsetMinutes) return timeStr;
  const spaceIdx = timeStr.indexOf(' ');
  const timePart = spaceIdx === -1 ? timeStr : timeStr.slice(0, spaceIdx);
  const hm = timePart.split(':').map(Number);
  let totalMin = (hm[0] || 0) * 60 + (hm[1] || 0) + offsetMinutes;
  totalMin = ((totalMin % 1440) + 1440) % 1440;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function nowInTimezone(timezone) {
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone, hour12: false,
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    });
    const parts = fmt.formatToParts(new Date());
    const get = (type) => parts.find((p) => p.type === type).value;
    return { dateStr: `${get('year')}-${get('month')}-${get('day')}`, hhmm: `${get('hour')}:${get('minute')}` };
  } catch (e) {
    const d = new Date();
    return { dateStr: d.toISOString().split('T')[0], hhmm: `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}` };
  }
}

const prayerTimesCache = new Map(); // "lat,lon,dateStr" -> timings, scoped to this single invocation

async function getPrayerTimesFor(lat, lon, dateStr) {
  const key = `${lat.toFixed(2)},${lon.toFixed(2)},${dateStr}`;
  if (prayerTimesCache.has(key)) return prayerTimesCache.get(key);
  const [yyyy, mm, dd] = dateStr.split('-');
  const url = `https://api.aladhan.com/v1/timings/${dd}-${mm}-${yyyy}?latitude=${lat}&longitude=${lon}&method=2`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Aladhan API error');
  const json = await res.json();
  const timings = json.data.timings;
  prayerTimesCache.set(key, timings);
  return timings;
}

module.exports = async function handler(req, res) {
  const auth = req.headers.authorization || '';
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return res.status(500).json({ error: 'Missing Supabase env vars.' });
  }
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) {
    return res.status(500).json({ error: 'Missing VAPID env vars.' });
  }

  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@example.com', process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

  const { data: subs, error } = await supabase.from('push_subscriptions').select('*');
  if (error) return res.status(500).json({ error: error.message });

  let sent = 0, skipped = 0, removed = 0, errors = 0;

  for (const sub of subs || []) {
    try {
      const { dateStr, hhmm } = nowInTimezone(sub.timezone || 'UTC');
      const timings = await getPrayerTimesFor(sub.latitude, sub.longitude, dateStr);

      let duePrayer = null;
      for (const name of PRAYER_NAMES) {
        const adjusted = shiftTimeString(timings[name], (sub.prayer_adjustments || {})[name] || 0);
        if (adjusted && adjusted.slice(0, 5) === hhmm) { duePrayer = name; break; }
      }

      if (!duePrayer) { skipped++; continue; }
      if (sub.last_notified_date === dateStr && sub.last_notified_prayer === duePrayer) { skipped++; continue; } // already sent this one today

      const payload = JSON.stringify({
        title: `${duePrayer} — NurDaily`,
        body: `It's time for ${duePrayer} prayer${sub.city ? ' in ' + sub.city : ''}.`,
        tag: `prayer-${duePrayer}`,
        url: `./?azan=1&prayer=${duePrayer}`,
      });

      try {
        await webpush.sendNotification(sub.subscription, payload);
        sent++;
      } catch (pushErr) {
        if (pushErr.statusCode === 404 || pushErr.statusCode === 410) {
          await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
          removed++;
          continue;
        }
        throw pushErr;
      }

      await supabase.from('push_subscriptions')
        .update({ last_notified_date: dateStr, last_notified_prayer: duePrayer })
        .eq('endpoint', sub.endpoint);
    } catch (e) {
      errors++;
    }
  }

  return res.status(200).json({ ok: true, subscribers: (subs || []).length, sent, skipped, removed, errors });
};
