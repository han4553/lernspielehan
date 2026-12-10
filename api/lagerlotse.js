// LagerLotse: Lobby-API (Vercel Function, Upstash Redis über REST), Schlüssel-Präfix ll:
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOK = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const TTL = 60 * 60 * 12;
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const ALNUM = 'abcdefghijklmnopqrstuvwxyz0123456789';
const MAXP = 60;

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
const rk = (c) => 'll:r:' + c; // Raum
const pk = (c) => 'll:p:' + c; // Spieler: pid -> Name
const sk = (c) => 'll:s:' + c; // zuletzt gesehen: pid -> Zeit
const pairs = (flat) => {
  const o = {};
  for (let i = 0; i < (flat || []).length; i += 2) o[flat[i]] = flat[i + 1];
  return o;
};
const gone = { err: 'Raum nicht gefunden', gone: 1 };

async function room(b) {
  const code = clean(b.code, 4).toUpperCase();
  const [raw] = await cmds([['GET', rk(code)]]);
  return { code, m: parse(raw) };
}

const ACTIONS = {
  async create() {
    const m = { hk: rnd(16, ALNUM), started: 0 };
    for (let i = 0; i < 12; i++) {
      const code = rnd(4, ALPHA);
      const [ok] = await cmds([['SET', rk(code), JSON.stringify(m), 'NX', 'EX', TTL]]);
      if (ok) return { code, hk: m.hk };
    }
    throw new Error('Kein freier Raumcode');
  },

  async join(b) {
    const { code, m } = await room(b);
    if (!m) return gone;
    const name = clean(b.name, 16);
    if (!name) return { err: 'Bitte einen Namen eingeben' };
    const [flat] = await cmds([['HGETALL', pk(code)]]);
    const names = Object.values(pairs(flat));
    if (names.length >= MAXP) return { err: 'Der Raum ist voll' };
    let nm = name, k = 2;
    while (names.includes(nm)) nm = name.slice(0, 13) + ' ' + k++;
    const pid = rnd(10, ALNUM);
    await cmds([['HSET', pk(code), pid, nm], ['EXPIRE', pk(code), TTL]]);
    return { pid, name: nm, started: m.started };
  },

  async state(b) {
    const { code, m } = await room(b);
    if (!m) return gone;
    const host = !!b.hk && b.hk === m.hk;
    const pid = clean(b.pid, 10);
    const list = [['HGETALL', pk(code)], ['HGETALL', sk(code)]];
    if (pid) list.push(['HSET', sk(code), pid, String(Date.now())], ['EXPIRE', sk(code), TTL]);
    const res = await cmds(list);
    const players = pairs(res[0]);
    const seen = pairs(res[1]);
    return {
      started: m.started,
      kicked: pid && !players[pid] ? 1 : 0,
      players: Object.entries(players).map(([id, n]) => ({
        id: host ? id : undefined, // IDs sieht nur die Lehrkraft (zum Entfernen)
        n,
        on: Date.now() - (+seen[id] || Date.now()) < 15000 ? 1 : 0,
      })),
    };
  },

  async start(b) {
    const { code, m } = await room(b);
    if (!m) return gone;
    if (b.hk !== m.hk) return { err: 'Kein Lehrkraft-Schlüssel' };
    m.started = 1;
    await cmds([['SET', rk(code), JSON.stringify(m), 'EX', TTL]]);
    return { ok: 1 };
  },

  async kick(b) {
    const { code, m } = await room(b);
    if (!m) return gone;
    if (b.hk !== m.hk) return { err: 'Kein Lehrkraft-Schlüssel' };
    await cmds([['HDEL', pk(code), clean(b.pid, 10)]]);
    return { ok: 1 };
  },
};

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ err: 'POST erwartet' });
  try {
    const b = typeof req.body === 'string' ? parse(req.body) : req.body;
    if (!b || !Object.prototype.hasOwnProperty.call(ACTIONS, b.a)) return res.status(400).json({ err: 'Ungültige Anfrage' });
    res.status(200).json(await ACTIONS[b.a](b));
  } catch (e) {
    res.status(500).json({ err: String(e.message || e) });
  }
};
