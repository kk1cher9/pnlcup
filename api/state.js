// Сховище турніру для Vercel: GET — віддає стан усім, POST — зберігає, лише з паролем організатора.
// Потрібні змінні середовища: ADMIN_PASSWORD і Upstash Redis (KV_REST_API_URL + KV_REST_API_TOKEN
// або UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN) — їх додає інтеграція Upstash у Vercel.
const crypto = require('crypto');

const KEY = 'pnl-cup-state';
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const PASS = process.env.ADMIN_PASSWORD || '10203040'; // пароль організатора (змінна ADMIN_PASSWORD у Vercel має пріоритет)

async function redis(cmd) {
  const r = await fetch(URL_, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd),
  });
  if (!r.ok) throw new Error('redis ' + r.status);
  return (await r.json()).result;
}

function passOk(p) {
  if (!PASS || typeof p !== 'string' || !p) return false;
  const a = crypto.createHash('sha256').update(p).digest();
  const b = crypto.createHash('sha256').update(PASS).digest();
  return crypto.timingSafeEqual(a, b);
}

function valid20(s) {
  if (!s || typeof s !== 'object' || !Array.isArray(s.names) || s.names.length !== 20) return false;
  if (!s.sc || typeof s.sc !== 'object') return false;
  if (!s.names.every(n => typeof n === 'string' && n.length <= 40)) return false;
  if (s.title !== undefined && (typeof s.title !== 'string' || s.title.length > 40)) return false;
  if (s.seed !== undefined && (!Array.isArray(s.seed) || s.seed.length !== 20 || s.seed.some(n => !Number.isInteger(n) || n < 0 || n >= 20) || new Set(s.seed).size !== 20)) return false;
  return JSON.stringify(s).length < 20000;
}

function validState(s) {
  if (!s || typeof s !== 'object' || !Array.isArray(s.teams) || s.teams.length !== 10) return false;
  if (!s.sc || typeof s.sc !== 'object') return false;
  if (!s.teams.every(t => t && typeof t.name === 'string' && t.name.length <= 40 && Number.isInteger(t.id))) return false;
  return JSON.stringify(s).length < 20000;
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!URL_ || !TOKEN) return res.status(503).json({ error: 'storage not configured' });
  const big = /[?&]cup=20(&|$)/.test(req.url || ''); // друга сітка, на 20
  const key = big ? 'pnl-cup20-state' : KEY;
  const valid = big ? valid20 : validState;
  try {
    if (req.method === 'GET') {
      const v = await redis(['GET', key]);
      return res.status(200).json({ state: v ? JSON.parse(v) : null });
    }
    if (req.method === 'POST') {
      let body = req.body || {};
      if (typeof body === 'string') body = JSON.parse(body || '{}');
      if (!passOk(req.headers['x-admin-password'])) {
        await new Promise(r => setTimeout(r, 700)); // гальмуємо підбір пароля
        return res.status(401).json({ error: 'wrong password' });
      }
      if (body.check) return res.status(200).json({ ok: true });
      if (!valid(body.state)) return res.status(400).json({ error: 'bad state' });
      await redis(['SET', key, JSON.stringify(body.state)]);
      return res.status(200).json({ ok: true });
    }
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).end();
  } catch (e) {
    return res.status(500).json({ error: 'server error' });
  }
};
