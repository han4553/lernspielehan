// SafeSpot: Klassenraum-API (Vercel Function, Upstash Redis über REST), Schlüssel-Präfix ss:
// Räume, Spieler und Live-Positionen. Befehle sparsam halten (Redis-Kontingent): Raum- und
// Spielerlisten werden pro Funktionsinstanz kurz zwischengespeichert.
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOK = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const TTL = 60 * 60 * 12;
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const ALNUM = 'abcdefghijklmnopqrstuvwxyz0123456789';
const MAXP = 40;
const CACHE_MS = 1200;
const ONLINE_MS = 10000;

async function cmds(list) {
  if (!URL_ || !TOK) throw new Error('Redis nicht verbunden');
  const r = await fetch(URL_ + '/pipeline', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + TOK, 'Content-Type': 'application/json' },
    body: JSON.stringify(list),
  });
  const j = await r.json();
  if (!Array.isArray(j)) throw new Error('Redis-Antwort ungültig');
  return j.map((x) => {
    if (x && x.error) throw new Error(x.error);
    return x.result;
  });
}
const parse = (s) => { try { return JSON.parse(s); } catch (e) { return null; } };
const rnd = (n, set) => Array.from({ length: n }, () => set[Math.floor(Math.random() * set.length)]).join('');
const clean = (s, n) => String(s == null ? '' : s).replace(/[<>&"'`\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const num = (v, lo, hi, d) => { v = Number(v); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
const rk = (c) => 'ss:r:' + c; // Raum: {hk, started, ended}
const pk = (c) => 'ss:p:' + c; // Spieler: pid -> {n, c}
const qk = (c) => 'ss:q:' + c; // Live: pid -> {t, x, z, f, y, mv, st}
const pairs = (flat) => {
  const o = {};
  for (let i = 0; i < (flat || []).length; i += 2) o[flat[i]] = flat[i + 1];
  return o;
};
const gone = { err: 'Raum nicht gefunden', gone: 1 };
const cache = new Map();

async function snapshot(code, force) {
  const c = cache.get(code);
  if (!force && c && Date.now() - c.t < CACHE_MS) return c;
  const [raw, pl, ql] = await cmds([['GET', rk(code)], ['HGETALL', pk(code)], ['HGETALL', qk(code)]]);
  const s = { t: Date.now(), m: parse(raw), p: pairs(pl), q: pairs(ql) };
  cache.set(code, s);
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  return s;
}

function view(s, host) {
  const now = Date.now();
  return Object.entries(s.p).map(([id, raw]) => {
    const p = parse(raw) || {};
    const q = parse(s.q[id]) || {};
    const o = {
      id,
      n: p.n || '?',
      c: p.c || 0,
      on: q.t && now - q.t < ONLINE_MS ? 1 : 0,
      x: q.x, z: q.z, f: q.f, y: q.y, mv: q.mv,
    };
    if (host) o.st = q.st || null;
    return o;
  });
}

const ACTIONS = {
  async create() {
    const m = { hk: rnd(16, ALNUM), started: 0, ended: 0 };
    for (let i = 0; i < 12; i++) {
      const code = rnd(4, ALPHA);
      const [ok] = await cmds([['SET', rk(code), JSON.stringify(m), 'NX', 'EX', TTL]]);
      if (ok) return { code, hk: m.hk };
    }
    throw new Error('Kein freier Raumcode');
  },

  async join(b) {
    const code = clean(b.code, 4).toUpperCase();
    const s = await snapshot(code, true);
    if (!s.m) return gone;
    if (s.m.ended) return { err: 'Die Runde ist schon beendet' };
    const name = clean(b.name, 16);
    if (!name) return { err: 'Bitte einen Namen eingeben' };
    const names = Object.values(s.p).map((r) => (parse(r) || {}).n);
    if (names.length >= MAXP) return { err: 'Der Raum ist voll' };
    let nm = name, k = 2;
    while (names.includes(nm)) nm = name.slice(0, 13) + ' ' + k++;
    const pid = rnd(10, ALNUM);
    const c = names.length % 10;
    await cmds([
      ['HSET', pk(code), pid, JSON.stringify({ n: nm, c })],
      ['EXPIRE', pk(code), TTL],
      ['HSET', qk(code), pid, JSON.stringify({ t: Date.now() })],
      ['EXPIRE', qk(code), TTL],
    ]);
    cache.delete(code);
    return { pid, name: nm, c, started: s.m.started, ended: s.m.ended };
  },

  // Lobby-Abfrage (Lehrkraft mit hk, Spieler mit pid)
  async state(b) {
    const code = clean(b.code, 4).toUpperCase();
    const s = await snapshot(code);
    if (!s.m) return gone;
    const host = !!b.hk && b.hk === s.m.hk;
    const pid = clean(b.pid, 10);
    if (pid && s.p[pid]) await cmds([['HSET', qk(code), pid, JSON.stringify({ t: Date.now() })]]);
    return {
      started: s.m.started,
      ended: s.m.ended,
      kicked: pid && !s.p[pid] ? 1 : 0,
      players: view(s, host).map((p) => (host ? p : { ...p, id: undefined })),
    };
  },

  // Spieler im Spiel: eigene Position/Fortschritt schreiben, alle anderen lesen
  async sync(b) {
    const code = clean(b.code, 4).toUpperCase();
    const pid = clean(b.pid, 10);
    const s = await snapshot(code);
    if (!s.m) return gone;
    if (!s.p[pid]) return { kicked: 1 };
    const p = Array.isArray(b.p) ? b.p : [];
    const st = b.st || {};
    const rec = {
      t: Date.now(),
      x: num(p[0], -500, 500, 0), z: num(p[1], -500, 500, 0), f: num(p[2], -20, 40, 0),
      y: num(p[3], -10, 10, 0), mv: p[4] ? 1 : 0,
      st: {
        f: num(st.f, 0, 999, 0), t: num(st.t, 0, 999, 0), s: num(st.s, 0, 99999, 0),
        tm: num(st.tm, 0, 99999, 0), h: num(st.h, 0, 999, 0), ar: clean(st.ar, 40), done: st.done ? 1 : 0,
      },
    };
    await cmds([['HSET', qk(code), pid, JSON.stringify(rec)]]);
    s.q[pid] = JSON.stringify(rec);
    return { started: s.m.started, ended: s.m.ended, players: view(s, false).map((x) => ({ ...x, me: x.id === pid ? 1 : 0, id: undefined })) };
  },

  async start(b) {
    const code = clean(b.code, 4).toUpperCase();
    const s = await snapshot(code, true);
    if (!s.m) return gone;
    if (b.hk !== s.m.hk) return { err: 'Kein Lehrkraft-Schlüssel' };
    s.m.started = 1;
    s.m.ended = 0;
    await cmds([['SET', rk(code), JSON.stringify(s.m), 'EX', TTL]]);
    cache.delete(code);
    return { ok: 1 };
  },

  async end(b) {
    const code = clean(b.code, 4).toUpperCase();
    const s = await snapshot(code, true);
    if (!s.m) return gone;
    if (b.hk !== s.m.hk) return { err: 'Kein Lehrkraft-Schlüssel' };
    s.m.ended = 1;
    await cmds([['SET', rk(code), JSON.stringify(s.m), 'EX', TTL]]);
    cache.delete(code);
    return { ok: 1 };
  },

  async kick(b) {
    const code = clean(b.code, 4).toUpperCase();
    const s = await snapshot(code, true);
    if (!s.m) return gone;
    if (b.hk !== s.m.hk) return { err: 'Kein Lehrkraft-Schlüssel' };
    const pid = clean(b.pid, 10);
    await cmds([['HDEL', pk(code), pid], ['HDEL', qk(code), pid]]);
    cache.delete(code);
    return { ok: 1 };
  },
};

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ err: 'POST erwartet' });
  try {
    const b = typeof req.body === 'string' ? parse(req.body) : req.body;
    if (!b || !Object.prototype.hasOwnProperty.call(ACTIONS, b.a)) return res.status(400).json({ err: 'Ungültige Anfrage' });
    res.status(200).json(await ACTIONS[b.a](b));
  } catch (e) {
    res.status(500).json({ err: String(e.message || e) });
  }
};
