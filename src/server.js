const path = require('path');
const crypto = require('crypto');
const express = require('express');
const cookieParser = require('cookie-parser');
const db = require('./db');
const { router, seed, sendPhoto, wrap } = require('./api');

const PORT = process.env.PORT || 3000;
const ENV_PASSWORD = process.env.APP_PASSWORD || '';
const COOKIE = 'sammlung_auth';
const PROD = process.env.NODE_ENV === 'production' || !!process.env.RAILWAY_ENVIRONMENT;

// ---------- Passwort ----------
// Entweder fest über APP_PASSWORD (Railway-Variable) oder beim ersten Öffnen in der App festgelegt
// (dann liegt nur ein scrypt-Hash in der Datenbank).
const hashPassword = (pw, salt = crypto.randomBytes(16).toString('hex')) =>
  ({ salt, hash: crypto.scryptSync(pw, salt, 64).toString('hex'), v: Date.now() });
const safeEqual = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b);
const matches = (pw, rec) => safeEqual(crypto.scryptSync(pw, rec.salt, 64), Buffer.from(rec.hash, 'hex'));

let stored = null; // { salt, hash, v } aus settings
const passwordSet = () => !!ENV_PASSWORD || !!stored;
const tokenNow = () => (ENV_PASSWORD ? 'env' : stored ? `v${stored.v}` : '');
const checkPassword = pw => (ENV_PASSWORD
  ? safeEqual(Buffer.from(pw), Buffer.from(ENV_PASSWORD))
  : !!stored && matches(pw, stored));

// Einfache Bremse gegen Durchprobieren: 10 Fehlversuche je IP in 15 Minuten
const fails = new Map();
function blocked(ip) {
  const f = fails.get(ip);
  if (!f) return false;
  if (Date.now() - f.at > 15 * 60e3) { fails.delete(ip); return false; }
  return f.n >= 10;
}
const failed = ip => { const f = fails.get(ip); fails.set(ip, { n: (f ? f.n : 0) + 1, at: f ? f.at : Date.now() }); };

async function start() {
  await db.migrate();
  await seed();
  stored = await db.getSetting('password');
  let secret = process.env.SESSION_SECRET || (await db.getSetting('session_secret'));
  if (!secret) {
    secret = crypto.randomBytes(32).toString('hex');
    await db.setSetting('session_secret', secret);
  }

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  // Fotos kommen als Data-URL und brauchen größere Bodies
  const jsonSmall = express.json({ limit: '1mb' }), jsonLarge = express.json({ limit: '4mb' });
  app.use((req, res, next) => (/\/photo$/.test(req.path) ? jsonLarge : jsonSmall)(req, res, next));
  app.use(cookieParser(secret));

  app.get('/api/health', async (req, res) => {
    try { await db.pool.query('SELECT 1'); res.json({ ok: true }); }
    catch (e) { res.status(503).json({ ok: false }); }
  });

  const authed = req => passwordSet() && req.signedCookies[COOKIE] === tokenNow();
  const signIn = res => res.cookie(COOKIE, tokenNow(), {
    signed: true, httpOnly: true, sameSite: 'lax', secure: PROD, maxAge: 365 * 864e5
  });

  app.get('/api/me', (req, res) => res.json({
    authed: authed(req), needs_setup: !passwordSet(), can_change_password: !ENV_PASSWORD
  }));

  // Erstes Öffnen: Passwort festlegen (nur solange noch keins existiert)
  app.post('/api/setup', wrap(async (req, res) => {
    if (passwordSet()) return res.status(409).json({ error: 'Passwort ist bereits festgelegt' });
    const pw = String(req.body.password || '');
    if (pw.length < 8) return res.status(400).json({ error: 'Mindestens 8 Zeichen' });
    stored = hashPassword(pw);
    await db.setSetting('password', stored);
    signIn(res);
    res.json({ ok: true });
  }));

  app.post('/api/login', (req, res) => {
    if (!passwordSet()) return res.status(401).json({ error: 'Noch kein Passwort festgelegt' });
    if (blocked(req.ip)) return res.status(429).json({ error: 'Zu viele Versuche – bitte in 15 Minuten noch einmal' });
    if (!checkPassword(String(req.body.password || ''))) {
      failed(req.ip);
      return res.status(401).json({ error: 'Falsches Passwort' });
    }
    fails.delete(req.ip);
    signIn(res);
    res.json({ ok: true });
  });

  app.post('/api/logout', (req, res) => { res.clearCookie(COOKIE); res.json({ ok: true }); });

  app.use(['/api', '/img'], (req, res, next) => (authed(req) ? next() : res.status(401).json({ error: 'Nicht angemeldet' })));

  // Passwort ändern meldet alle anderen Geräte ab (neue Version im Cookie)
  app.post('/api/password', wrap(async (req, res) => {
    if (ENV_PASSWORD) return res.status(400).json({ error: 'Das Passwort wird über die Railway-Variable APP_PASSWORD gesetzt' });
    if (!checkPassword(String(req.body.current || ''))) return res.status(401).json({ error: 'Aktuelles Passwort stimmt nicht' });
    const next = String(req.body.next || '');
    if (next.length < 8) return res.status(400).json({ error: 'Mindestens 8 Zeichen' });
    stored = hashPassword(next);
    await db.setSetting('password', stored);
    signIn(res);
    res.json({ ok: true });
  }));

  // Fotos außerhalb von /api, damit der Service Worker sie für offline behalten kann
  app.get('/img/:id/:v/:size.jpg', wrap(sendPhoto));

  app.use('/api', router);
  app.use('/api', (req, res) => res.status(404).json({ error: 'Unbekannter Endpunkt' }));

  // ---------- PWA ----------
  const pub = path.join(__dirname, '..', 'public');
  app.use(express.static(pub, {
    setHeaders(res, file) {
      if (file.endsWith('sw.js') || file.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
    }
  }));
  app.get('*', (req, res) => res.sendFile(path.join(pub, 'index.html')));

  app.use((err, req, res, next) => {
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Zu groß' });
    console.error(err);
    res.status(500).json({ error: 'Serverfehler' });
  });

  app.listen(PORT, () => console.log(`Sammlung läuft auf Port ${PORT}`));

  // Online-Quellen für Vorschläge einmal ansprechen (nur Log, blockiert nichts)
  if (process.env.LOOKUP_SELFTEST !== '0') {
    setTimeout(() => require('./lookup').selfTest()
      .then(r => console.log('Online-Quellen:', JSON.stringify(r)))
      .catch(e => console.error('Online-Quellen:', e.message)), 5000);
    setTimeout(async () => { // DIAG (vorübergehend)
      const out = {};
      for (const [k, u] of Object.entries({
        itunes_frei: 'https://itunes.apple.com/search?media=music&entity=album&country=DE&limit=6&term=' + encodeURIComponent('pink floyd wall'),
        itunes_titel: 'https://itunes.apple.com/search?media=music&entity=album&country=DE&limit=6&term=' + encodeURIComponent('rumours'),
        itunes_upc: 'https://itunes.apple.com/lookup?upc=888837168618&country=DE'
      })) {
        try {
          const res = await fetch(u, { signal: AbortSignal.timeout(8000) });
          const t = await res.text();
          let info = t.slice(0, 120);
          try { info = JSON.parse(t).results.slice(0, 4).map(r => `${r.collectionName} / ${r.artistName} / ${String(r.releaseDate).slice(0, 4)} / ${r.collectionType}`).join(' | '); } catch { /* roh */ }
          out[k] = `${res.status}: ${info}`;
        } catch (e) { out[k] = `Fehler ${e.message}`; }
      }
      console.log('DIAG-IT:', JSON.stringify(out));
    }, 9000);
  }
}

start().catch(e => { console.error('Start fehlgeschlagen:', e); process.exit(1); });
