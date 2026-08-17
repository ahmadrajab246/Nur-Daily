// POST   /api/subscribe   { subscription, latitude, longitude, city, timezone, prayerAdjustments }
//   -> saves (or updates) this device's push subscription.
// DELETE /api/subscribe   { endpoint }
//   -> removes it (called when the user turns notifications off).
//
// Required Vercel env vars (Project Settings -> Environment Variables):
//   SUPABASE_URL              — from Supabase Project Settings -> API
//   SUPABASE_SERVICE_ROLE_KEY — same page, the *service_role* secret (NOT the anon key)

const { createClient } = require('@supabase/supabase-js');

function getClient() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();

  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return res.status(500).json({ error: 'Server is missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY env vars.' });
  }
  const supabase = getClient();

  if (req.method === 'POST') {
    const { subscription, latitude, longitude, city, timezone, prayerAdjustments } = req.body || {};
    if (!subscription || !subscription.endpoint || typeof latitude !== 'number' || typeof longitude !== 'number') {
      return res.status(400).json({ error: 'Missing subscription/latitude/longitude.' });
    }
    const { error } = await supabase.from('push_subscriptions').upsert({
      endpoint: subscription.endpoint,
      subscription,
      latitude,
      longitude,
      city: city || null,
      timezone: timezone || 'UTC',
      prayer_adjustments: prayerAdjustments || { Fajr: 0, Dhuhr: 0, Asr: 0, Maghrib: 0, Isha: 0 },
      updated_at: new Date().toISOString(),
    }, { onConflict: 'endpoint' });
    if (error) return res.status(500).json({ error: error.message });
    return res.status(200).json({ ok: true });
  }

  if (req.method === 'DELETE') {
    const { endpoint } = req.body || {};
    if (!endpoint) return res.status(400).json({ error: 'Missing endpoint.' });
    const { error } = await supabase.from('push_subscriptions').delete().eq('endpoint', endpoint);
    if (error) return res.status(500).json({ error: error.message });
    return res.status(200).json({ ok: true });
  }

  return res.status(405).json({ error: 'Method not allowed' });
};
