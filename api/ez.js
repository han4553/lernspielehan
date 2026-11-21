// "1, 2 oder 3 – Letzte Chance!" – Klassenmodus-API (Präfix "ez:" im gemeinsamen Upstash-Redis)
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOK = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const TTL = 60 * 60 * 12;
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const ALNUM = ALPHA + '23456789';
const MAXP = 80;

async function r(...cmd) {
  const x = await fetch(URL_, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + TOK, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd),
  });
  const j = await x.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}
const pairs = (flat) => {
  const o = {};
  for (let i = 0; i < (flat || []).length; i += 2) o[flat[i]] = flat[i + 1];
  return o;
};
const key = (c, s) => 'ez:' + c + ':' + s;
const rnd = (n, set) => Array.from({ length: n }, () => set[Math.floor(Math.random() * set.length)]).join('');
const parse = (s) => {
  try {
    return s ? JSON.parse(s) : null;
  } catch (e) {
    return null;
  }
};
const clean = (s, n) => String(s == null ? '' : s).replace(/[<>&"'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const cleanLong = (s, n) => String(s == null ? '' : s).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const sortedPlayers = (pl) =>
  Object.keys(pl || {})
    .map((id) => Object.assign({ id }, parse(pl[id]) || {}))
    .sort((a, b) => (b.s || 0) - (a.s || 0) || String(a.n).localeCompare(String(b.n)));
const pub = (p) => ({ id: p.id, n: p.n, a: p.a, f: p.f || 0, s: p.s || 0, st: p.st || 0, g: p.g || 0, h: p.h || 0 });

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (!URL_ || !TOK) return res.status(200).json({ ok: false, err: 'Redis nicht verbunden' });
  let b = {};
  try {
    b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  } catch (e) {}
  const a = b.a;
  try {
    if (a === 'time') return res.json({ ok: true, t: Date.now() });

    // ---------- Lehrkraft: Raum anlegen ----------
    if (a === 'create') {
      const name = clean(b.name, 30) || 'Klasse';
      for (let i = 0; i < 10; i++) {
        const code = rnd(4, ALPHA);
        const hk = rnd(16, ALNUM);
        if ((await r('SET', key(code, 'hk'), hk, 'NX', 'EX', TTL)) === 'OK') {
          const meta = { name, ph: 'lobby', qi: -1, tot: 0, t: Date.now() };
          await r('SET', key(code, 'meta'), JSON.stringify(meta), 'EX', TTL);
          return res.json({ ok: true, c: code, hk, name, t: Date.now() });
        }
      }
      return res.json({ ok: false, err: 'Kein Raumcode frei' });
    }

    // ---------- Lehrkraft-Aktionen ----------
    if (['hstate', 'q', 'lock', 'reveal', 'end', 'again', 'kick', 'close', 'tot'].includes(a)) {
      const c = String(b.c || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
      const hk = c ? await r('GET', key(c, 'hk')) : null;
      if (!hk) return res.json({ ok: false, err: 'Raum nicht gefunden', gone: true });
      if (hk !== b.hk) return res.json({ ok: false, err: 'Kein Zugriff' });
      if (a === 'close') {
        await r('DEL', key(c, 'hk'), key(c, 'meta'), key(c, 'p'));
        return res.json({ ok: true });
      }
      const meta = parse(await r('GET', key(c, 'meta'))) || { ph: 'lobby', qi: -1 };
      const save = async () => {
        meta.t = Date.now();
        await r('SET', key(c, 'meta'), JSON.stringify(meta), 'EX', TTL);
        await r('EXPIRE', key(c, 'hk'), TTL);
        await r('EXPIRE', key(c, 'p'), TTL);
      };
      if (a === 'hstate') {
        const pl = sortedPlayers(pairs(await r('HGETALL', key(c, 'p')))).map(pub);
        return res.json({ ok: true, t: Date.now(), meta, players: pl });
      }
      if (a === 'tot') {
        meta.tot = Math.max(0, Math.min(100, Number(b.tot) || 0));
        await save();
        return res.json({ ok: true, t: Date.now() });
      }
      if (a === 'kick') {
        await r('HDEL', key(c, 'p'), String(b.pid || ''));
        return res.json({ ok: true });
      }
      if (a === 'q') {
        const q = b.q || {};
        const o = Array.isArray(q.o) ? q.o.slice(0, 3).map((s) => cleanLong(s, 160)) : [];
        if (o.length !== 3) return res.json({ ok: false, err: 'Frage ungültig' });
        const nl = Number(b.secs) === 0;
        const secs = nl ? 3600 : Math.max(5, Math.min(120, Number(b.secs) || 20));
        meta.ph = 'think';
        meta.qi = Number(b.qi) || 0;
        meta.tot = Number(b.tot) || meta.tot || 0;
        meta.q = { t: cleanLong(q.t, 300), o, th: clean(q.th, 40) };
        meta.dl = Date.now() + secs * 1000;
        meta.nl = nl ? 1 : 0;
        meta.ans = -1;
        meta.e = '';
        meta.x = '';
        await save();
        // alle Spieler auf Feld 0 zurücksetzen
        const pl = pairs(await r('HGETALL', key(c, 'p')));
        const set = [];
        Object.keys(pl).forEach((id) => {
          const p = parse(pl[id]);
          if (!p) return;
          p.f = 0;
          p.g = 0;
          p.h = 0;
          set.push(id, JSON.stringify(p));
        });
        if (set.length) await r('HSET', key(c, 'p'), ...set);
        return res.json({ ok: true, t: Date.now(), dl: meta.dl });
      }
      if (a === 'lock') {
        if (meta.ph === 'think') meta.ph = 'locked';
        await save();
        return res.json({ ok: true, t: Date.now() });
      }
      if (a === 'reveal') {
        const ans = Number(b.ans);
        if (!(ans >= 0 && ans <= 2)) return res.json({ ok: false, err: 'Lösung fehlt' });
        if (meta.ph === 'reveal') {
          const pl0 = sortedPlayers(pairs(await r('HGETALL', key(c, 'p')))).map(pub);
          return res.json({ ok: true, t: Date.now(), players: pl0, ans });
        }
        const raw = pairs(await r('HGETALL', key(c, 'p')));
        const set = [];
        Object.keys(raw).forEach((id) => {
          const p = parse(raw[id]);
          if (!p) return;
          if (p.f === ans + 1) {
            const bonus = Math.min(p.st || 0, 5) * 20;
            p.g = 100 + bonus;
            p.s = (p.s || 0) + p.g;
            p.st = (p.st || 0) + 1;
            p.h = 1;
          } else {
            p.g = 0;
            p.st = 0;
            p.h = 0;
          }
          set.push(id, JSON.stringify(p));
          raw[id] = JSON.stringify(p);
        });
        if (set.length) await r('HSET', key(c, 'p'), ...set);
        meta.ph = 'reveal';
        meta.ans = ans;
        meta.e = cleanLong(b.e, 400);
        meta.x = cleanLong(b.x, 400);
        await save();
        return res.json({ ok: true, t: Date.now(), players: sortedPlayers(raw).map(pub), ans });
      }
      if (a === 'end') {
        meta.ph = 'end';
        await save();
        return res.json({ ok: true, t: Date.now() });
      }
      if (a === 'again') {
        const raw = pairs(await r('HGETALL', key(c, 'p')));
        const set = [];
        Object.keys(raw).forEach((id) => {
          const p = parse(raw[id]);
          if (!p) return;
          p.s = 0;
          p.st = 0;
          p.g = 0;
          p.h = 0;
          p.f = 0;
          set.push(id, JSON.stringify(p));
        });
        if (set.length) await r('HSET', key(c, 'p'), ...set);
        meta.ph = 'lobby';
        meta.qi = -1;
        delete meta.q;
        await save();
        return res.json({ ok: true, t: Date.now() });
      }
    }

    // ---------- Schüler ----------
    const c = String(b.c || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    if (!c) return res.json({ ok: false, err: 'Raumcode fehlt' });
    if (!(await r('EXISTS', key(c, 'hk')))) return res.json({ ok: false, err: 'Raum nicht gefunden', gone: true });

    if (a === 'join') {
      const meta = parse(await r('GET', key(c, 'meta'))) || {};
      if (meta.ph === 'end') return res.json({ ok: false, err: 'Das Spiel ist schon beendet' });
      const n = clean(b.name, 18);
      if (!n) return res.json({ ok: false, err: 'Bitte einen Namen eingeben' });
      if ((await r('HLEN', key(c, 'p'))) >= MAXP) return res.json({ ok: false, err: 'Raum ist voll' });
      const pid = rnd(8, ALNUM);
      const av = clean(b.av, 8);
      await r('HSET', key(c, 'p'), pid, JSON.stringify({ n, a: av, f: 0, s: 0, st: 0, g: 0, h: 0 }));
      return res.json({ ok: true, pid, name: meta.name, t: Date.now() });
    }

    if (a === 'move') {
      const meta = parse(await r('GET', key(c, 'meta'))) || {};
      const f = Number(b.f);
      if (!(f >= 1 && f <= 3)) return res.json({ ok: false, err: 'Feld ungültig' });
      if (meta.ph !== 'think' || Date.now() > (meta.dl || 0) + 700) return res.json({ ok: false, locked: true, t: Date.now() });
      const raw = await r('HGET', key(c, 'p'), String(b.pid || ''));
      const p = parse(raw);
      if (!p) return res.json({ ok: false, kicked: true });
      p.f = f;
      await r('HSET', key(c, 'p'), String(b.pid), JSON.stringify(p));
      return res.json({ ok: true, f, t: Date.now() });
    }

    if (a === 'me') {
      const [mraw, praw] = await Promise.all([r('GET', key(c, 'meta')), r('HGET', key(c, 'p'), String(b.pid || ''))]);
      const meta = parse(mraw) || {};
      const p = parse(praw);
      if (!p) return res.json({ ok: true, kicked: true, t: Date.now() });
      let rank = 0, np = 0;
      if (meta.ph === 'reveal' || meta.ph === 'end' || meta.ph === 'lobby') {
        const all = sortedPlayers(pairs(await r('HGETALL', key(c, 'p'))));
        np = all.length;
        rank = all.findIndex((x) => x.id === b.pid) + 1;
      }
      const out = {
        ok: true,
        t: Date.now(),
        ph: meta.ph,
        qi: meta.qi,
        tot: meta.tot,
        dl: meta.dl,
        nl: meta.nl || 0,
        q: meta.q,
        name: meta.name,
        f: p.f || 0,
        s: p.s || 0,
        st: p.st || 0,
        g: p.g || 0,
        h: p.h || 0,
        rank,
        np,
      };
      if (meta.ph === 'reveal' || meta.ph === 'end') {
        out.ans = meta.ans;
        out.e = meta.e;
        out.x = meta.x;
      }
      return res.json(out);
    }

    return res.json({ ok: false, err: 'Unbekannte Aktion' });
  } catch (e) {
    return res.status(200).json({ ok: false, err: 'Serverfehler: ' + String(e.message || e).slice(0, 120) });
  }
};
