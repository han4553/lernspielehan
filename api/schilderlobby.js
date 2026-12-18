// Schilder-Lobby: Raum-API für das Lernspiele-Projekt (Vercel Function, Upstash Redis über REST)
// Schlüssel-Präfix: sl:   (r = Raum, p = Spieler)
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOK = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const TTL = 60 * 60 * 24 * 3; // Räume leben 3 Tage

async function cmds(list) {
  if (!URL_ || !TOK) throw new Error('Redis nicht verbunden');
  const r = await fetch(URL_ + '/pipeline', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + TOK, 'Content-Type': 'application/json' },
    body: JSON.stringify(list),
  });
  const j = await r.json();
  if (!Array.isArray(j)) throw new Error('Redis-Antwort ungültig');
  return j.map(x => {
    if (x && x.error) throw new Error(x.error);
    return x.result;
  });
}
const one = async c => (await cmds([c]))[0];
const rk = c => 'sl:r:' + c;
const pk = c => 'sl:p:' + c;
const J = s => { try { return JSON.parse(s); } catch (e) { return null; } };
const rnd = (n, al) => Array.from({ length: n }, () => al[Math.floor(Math.random() * al.length)]).join('');
const CODE_AL = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const clean = (s, n) => String(s == null ? '' : s).replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, n);

function flat(arr) {
  const o = {};
  for (let i = 0; i + 1 < (arr || []).length; i += 2) o[arr[i]] = arr[i + 1];
  return o;
}

async function getMeta(code) {
  const m = J(await one(['GET', rk(code)]));
  return m;
}
async function putMeta(code, m) {
  m.v = (m.v || 0) + 1;
  await cmds([['SET', rk(code), JSON.stringify(m), 'EX', TTL]]);
}

const ACTIONS = {
  async time() {
    return { now: Date.now() };
  },

  async create(b) {
    const cfg = b.cfg || {};
    const mode = ['zuord', 'match', 'pix', 'desc', 'cat', 'catd', 'cats', 'scn'].includes(cfg.mode) ? cfg.mode : 'mix';
    const vr = ['mix', 'desc', 'scene', 'sort'].includes(cfg.var) ? cfg.var : 'mix';
    const n = mode === 'zuord' ? ({ mix: 9, desc: 3, scene: 6, sort: 4 })[vr] : ((mode === 'cat' || mode === 'catd' || mode === 'cats') ? [1, 2, 3] : [10, 15, 20, 30, 40, 50]).includes(+cfg.n) ? +cfg.n : ((mode === 'cat' || mode === 'catd' || mode === 'cats') ? 2 : 10);
    const cats = String(cfg.cats || 'MPWEF').replace(/[^MPWEF]/g, '') || 'MPWEF';
    const m = {
      hk: rnd(12, 'abcdefghijklmnopqrstuvwxyz0123456789'),
      seed: Math.floor(Math.random() * 2 ** 31),
      cfg: { n, cats, calm: cfg.calm ? 1 : 0, mode, hard: [0, 1, 2].includes(+cfg.hard) ? +cfg.hard : 2, scope: 'core', var: vr, pace: mode === 'zuord' ? 1 : 0, auto: cfg.auto === 0 || cfg.auto === false ? 0 : 1 },
      ph: 'lobby', qi: -1, ts: Date.now(), v: 1, created: Date.now(),
    };
    for (let i = 0; i < 12; i++) {
      const code = rnd(4, CODE_AL);
      const ok = await one(['SET', rk(code), JSON.stringify(m), 'NX', 'EX', TTL]);
      if (ok) return { code, hk: m.hk, seed: m.seed, cfg: m.cfg, now: Date.now() };
    }
    throw new Error('Kein freier Raumcode');
  },

  async join(b) {
    const code = clean(b.code, 4).toUpperCase();
    const m = await getMeta(code);
    if (!m) return { err: 'Raum nicht gefunden' };
    if (m.ph === 'end') return { err: 'Das Spiel ist schon beendet' };
    let name = clean(b.name, 16);
    if (name.length < 1) return { err: 'Bitte einen Namen eingeben' };
    const all = flat(await one(['HGETALL', pk(code)]));
    const names = Object.values(all).map(v => (J(v) || {}).n);
    if (Object.keys(all).length >= 60) return { err: 'Der Raum ist voll' };
    let nm = name, k = 2;
    while (names.includes(nm)) nm = name.slice(0, 13) + ' ' + k++;
    const pid = rnd(10, 'abcdefghijklmnopqrstuvwxyz0123456789');
    const rec = { n: nm, av: clean(b.av, 12), s: 0, q: {}, ls: Date.now() };
    await cmds([['HSET', pk(code), pid, JSON.stringify(rec)], ['EXPIRE', pk(code), TTL]]);
    return { pid, name: nm, seed: m.seed, cfg: m.cfg, now: Date.now() };
  },

  // Zustand abfragen. full: komplette Spielerliste (Lehrkraft, Lobby, Auflösung, Ende)
  async state(b) {
    const code = clean(b.code, 4).toUpperCase();
    const m = await getMeta(code);
    if (!m) return { err: 'Raum nicht gefunden', gone: 1 };
    const host = b.hk && b.hk === m.hk;
    const out = { now: Date.now(), ph: m.ph, qi: m.qi, ts: m.ts, v: m.v, seed: m.seed, cfg: m.cfg, msg: m.msg || null, pz: m.pz || 0, ended: m.ended || 0 };
    const paceQ = !!(m.cfg && m.cfg.pace && m.ph === 'q');
    const full = host || paceQ || m.ph === 'lobby' || m.ph === 'reveal' || m.ph === 'end';
    if (full) {
      const all = flat(await one(['HGETALL', pk(code)]));
      const list = [];
      for (const [id, v] of Object.entries(all)) {
        const p = J(v);
        if (!p || p.k) continue;
        const row = { id, n: p.al || p.n, av: p.av, s: p.s, ls: p.ls };
        if (p.bot) row.bot = p.bot;
        if (host || m.ph === 'end') row.q = p.q;
        else if (paceQ) row.c = Object.keys(p.q || {}).length;
        else row.a = p.q && p.q[m.qi] ? 1 : 0;
        list.push(row);
      }
      out.players = list;
      if (b.pid && !all[b.pid]) out.kicked = 1;
      if (b.pid && all[b.pid] && m.cfg && m.cfg.pace) out.my = (J(all[b.pid]) || {}).q;
    } else if (b.pid) {
      const raw = await one(['HGET', pk(code), b.pid]);
      const p = J(raw);
      if (!p || p.k) out.kicked = 1;
    }
    if (b.pid && b.hb) {
      const raw = await one(['HGET', pk(code), b.pid]);
      const p = J(raw);
      if (p) { p.ls = Date.now(); await one(['HSET', pk(code), b.pid, JSON.stringify(p)]); }
    }
    return out;
  },

  // Antwort / Punkte einer Frage melden (einmal je Frage)
  async answer(b) {
    const code = clean(b.code, 4).toUpperCase();
    const m = await getMeta(code);
    if (!m) return { err: 'Raum nicht gefunden' };
    if (m.ph !== 'q' || (!(m.cfg && m.cfg.pace) && +b.qi !== m.qi) || !(+b.qi >= 0 && +b.qi < 100)) return { late: 1 };
    const raw = await one(['HGET', pk(code), b.pid]);
    const p = J(raw);
    if (!p || p.k) return { err: 'Spieler nicht gefunden' };
    const qi = String(+b.qi);
    if (p.q[qi]) return { dup: 1, pts: p.q[qi][0] };
    const pts = Math.max(0, Math.min(1500, Math.floor(+b.pts || 0)));
    p.q[qi] = [pts, b.ok ? 1 : 0, Math.min(3, Math.max(0, +b.h || 0)), clean(b.pick, 40)];
    p.s = (p.s || 0) + pts;
    p.ls = Date.now();
    await one(['HSET', pk(code), b.pid, JSON.stringify(p)]);
    return { pts, s: p.s };
  },

  // Lehrkraft steuert den Ablauf
  async set(b) {
    const code = clean(b.code, 4).toUpperCase();
    const m = await getMeta(code);
    if (!m) return { err: 'Raum nicht gefunden' };
    if (b.hk !== m.hk) return { err: 'Kein Lehrkraft-Schlüssel' };
    if (b.ph) {
      if (!['lobby', 'q', 'reveal', 'end'].includes(b.ph)) return { err: 'Phase?' };
      if (b.ph === 'q') {
        // nur vorwärts mit der erwarteten Frage (verhindert doppelte Klicks)
        if (b.qi != null && +b.qi !== m.qi + 1 && +b.qi !== m.qi) return { stale: 1 };
        if (+b.qi === m.qi && m.ph === 'q') return { stale: 1 };
        m.qi = +b.qi;
      }
      if (b.ph === 'reveal' && m.ph !== 'q') return { stale: 1 };
      if (b.ph === 'end' && m.ph === 'end') return { stale: 1 };
      if (b.ph === 'end') m.ended = (m.ph === 'q' || (m.ph === 'reveal' && m.qi + 1 < (m.cfg && m.cfg.n ? m.cfg.n : 99))) ? 1 : 0;
      m.ph = b.ph;
      m.ts = Date.now();
      m.pz = 0;
    }
    if (b.pause === true && m.ph === 'q' && !m.pz) m.pz = Date.now();
    if (b.pause === false && m.pz) { m.ts += Date.now() - m.pz; m.pz = 0; }
    if (b.ext && m.ph === 'q') m.ts = Math.min(Date.now(), m.ts + Math.max(0, Math.min(60, +b.ext)) * 1000);
    if (typeof b.msg === 'string') m.msg = b.msg.trim() ? { t: clean(b.msg, 90), id: Date.now() } : null;
    await putMeta(code, m);
    return { ph: m.ph, qi: m.qi, ts: m.ts, now: Date.now() };
  },

  async alias(b) {
    const code = clean(b.code, 4).toUpperCase();
    const m = await getMeta(code);
    if (!m || b.hk !== m.hk) return { err: 'Kein Lehrkraft-Schlüssel' };
    const p = J(await one(['HGET', pk(code), b.pid]));
    if (!p) return { err: 'Spieler nicht gefunden' };
    p.al = clean(b.alias, 16);
    await one(['HSET', pk(code), b.pid, JSON.stringify(p)]);
    return { ok: 1 };
  },

  // Spielmodus während des Spiels wechseln (Punkte bleiben, Antworten starten neu)
  async switch(b) {
    const code = clean(b.code, 4).toUpperCase();
    const m = await getMeta(code);
    if (!m || b.hk !== m.hk) return { err: 'Kein Lehrkraft-Schlüssel' };
    if (m.ph === 'end') return { err: 'Das Spiel ist schon beendet' };
    const mode = b.mode === 'zuord' ? 'zuord' : 'mix';
    const vr = ['mix', 'desc', 'scene', 'sort'].includes(b.var) ? b.var : 'mix';
    m.cfg = { ...m.cfg, mode, var: vr, pace: mode === 'zuord' ? 1 : 0, n: mode === 'zuord' ? ({ mix: 9, desc: 3, scene: 6, sort: 4 })[vr] : 10 };
    m.seed = Math.floor(Math.random() * 2 ** 31);
    m.v = (m.v || 1) + 1;
    m.pz = 0;
    m.ended = 0;
    if (m.ph !== 'lobby') { m.ph = 'q'; m.qi = 0; m.ts = Date.now(); }
    const all = flat(await one(['HGETALL', pk(code)]));
    for (const [pid, v] of Object.entries(all)) {
      const p = J(v); if (!p) continue;
      p.q = {};
      await one(['HSET', pk(code), pid, JSON.stringify(p)]);
    }
    await putMeta(code, m);
    return { ok: 1, seed: m.seed, cfg: m.cfg };
  },

  // Bots (Computerspieler) zum Testen, nur Lehrkraft
  async addbot(b) {
    const code = clean(b.code, 4).toUpperCase();
    const m = await getMeta(code);
    if (!m || b.hk !== m.hk) return { err: 'Kein Lehrkraft-Schlüssel' };
    if (m.ph === 'end') return { err: 'Das Spiel ist schon beendet' };
    const all = flat(await one(['HGETALL', pk(code)]));
    const names = Object.values(all).map(v => (J(v) || {}).n);
    if (Object.keys(all).length >= 60) return { err: 'Der Raum ist voll' };
    const ids = [];
    for (const bt of (Array.isArray(b.bots) ? b.bots : []).slice(0, 20)) {
      let nm = clean(bt.n, 16) || 'Bot', k = 2;
      while (names.includes(nm)) nm = nm.slice(0, 13) + ' ' + k++;
      names.push(nm);
      const pid = rnd(10, 'abcdefghijklmnopqrstuvwxyz0123456789');
      await one(['HSET', pk(code), pid, JSON.stringify({ n: nm, av: clean(bt.av, 12), s: 0, q: {}, ls: Date.now(), bot: Math.min(3, Math.max(1, +bt.lv || 2)) })]);
      ids.push(pid);
    }
    await one(['EXPIRE', pk(code), TTL]);
    return { ok: 1, ids };
  },

  // Bonuspunkte der Lehrkraft (nur Pluspunkte)
  async bonus(b) {
    const code = clean(b.code, 4).toUpperCase();
    const m = await getMeta(code);
    if (!m || b.hk !== m.hk) return { err: 'Kein Lehrkraft-Schlüssel' };
    const p = J(await one(['HGET', pk(code), b.pid]));
    if (!p) return { err: 'Spieler nicht gefunden' };
    p.s = (p.s || 0) + Math.max(0, Math.min(500, Math.floor(+b.pts || 0)));
    await one(['HSET', pk(code), b.pid, JSON.stringify(p)]);
    return { ok: 1, s: p.s };
  },

  async kick(b) {
    const code = clean(b.code, 4).toUpperCase();
    const m = await getMeta(code);
    if (!m || b.hk !== m.hk) return { err: 'Kein Lehrkraft-Schlüssel' };
    await one(['HDEL', pk(code), b.pid]);
    return { ok: 1 };
  },
};

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ err: 'POST erwartet' });
  try {
    let b = req.body;
    if (typeof b === 'string') b = J(b);
    if (!b || typeof b !== 'object') return res.status(400).json({ err: 'Ungültige Anfrage' });
    const fn = ACTIONS[b.a];
    if (!fn) return res.status(400).json({ err: 'Unbekannte Aktion' });
    res.status(200).json(await fn(b));
  } catch (e) {
    res.status(500).json({ err: String(e.message || e) });
  }
};
