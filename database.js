require('dotenv').config({ quiet: true });
const { Pool } = require('pg');

const pool = new Pool({
  host: 'localhost',
  port: 5678,
  user: 'user',
  password: 'password',
  database: 'izleme',
});

async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS checks (
      id SERIAL PRIMARY KEY,
      url TEXT NOT NULL,
      up BOOLEAN NOT NULL,
      status_code INTEGER,
      response_ms REAL,
      error TEXT,
      checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`ALTER TABLE checks ADD COLUMN IF NOT EXISTS dns_ms REAL`);
  await pool.query(`ALTER TABLE checks ADD COLUMN IF NOT EXISTS tcp_ms REAL`);
  await pool.query(`ALTER TABLE checks ADD COLUMN IF NOT EXISTS tls_ms REAL`);
  await pool.query(`ALTER TABLE checks ADD COLUMN IF NOT EXISTS ttfb_ms REAL`);
  await pool.query(`ALTER TABLE checks ADD COLUMN IF NOT EXISTS tcp_up BOOLEAN`);
  await pool.query(`ALTER TABLE checks ADD COLUMN IF NOT EXISTS ssl_days_left INTEGER`);
  await pool.query(`ALTER TABLE checks ADD COLUMN IF NOT EXISTS keyword_ok BOOLEAN`);
  await pool.query(`
  CREATE TABLE IF NOT EXISTS targets (
    id SERIAL PRIMARY KEY,
    url TEXT NOT NULL,
    name VARCHAR(255) NOT NULL,
    active BOOLEAN NOT NULL,
    interval_seconds INTEGER
  )
`);
  await pool.query(`ALTER TABLE targets ADD COLUMN IF NOT EXISTS interval_seconds INTEGER DEFAULT 10`);
  await pool.query(`ALTER TABLE targets ADD COLUMN IF NOT EXISTS tag VARCHAR(100)`);
  await pool.query(`ALTER TABLE targets ADD COLUMN IF NOT EXISTS expected_keyword TEXT`);
  await pool.query(`ALTER TABLE targets ADD COLUMN IF NOT EXISTS fail_threshold INTEGER DEFAULT 1`);
  await pool.query(`ALTER TABLE targets ADD COLUMN IF NOT EXISTS consecutive_fails INTEGER DEFAULT 0`);
  await pool.query(`ALTER TABLE targets ADD COLUMN IF NOT EXISTS confirmed_down BOOLEAN DEFAULT false`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username VARCHAR(50) UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role VARCHAR(20) NOT NULL DEFAULT 'viewer',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

async function saveResult(url, result) {
  await pool.query(
    `INSERT INTO checks (url, up, status_code, response_ms, error, dns_ms, tcp_ms, tls_ms, ttfb_ms, tcp_up, ssl_days_left, keyword_ok)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      url,
      result.up,
      result.statusCode,
      result.totalMs ?? result.responseMs ?? null,
      result.error,
      result.dnsMs ?? null,
      result.tcpMs ?? null,
      result.tlsMs ?? null,
      result.ttfbMs ?? null,
      result.tcpUp ?? null,
      result.sslDaysLeft ?? null,
      result.keywordOk ?? null,
    ]
  );
}

async function getLatestCheck(url) {
  const res = await pool.query(
    'SELECT up, status_code, response_ms, dns_ms, tcp_ms, tls_ms, ttfb_ms, tcp_up, ssl_days_left, keyword_ok, checked_at FROM checks WHERE url = $1 ORDER BY checked_at DESC LIMIT 1',
    [url]
  );
  return res.rows.length > 0 ? res.rows[0] : null;
}

async function getActiveTargets() {
  const res = await pool.query(
    `SELECT t.id, t.url, t.name, t.interval_seconds, t.expected_keyword, t.fail_threshold, t.consecutive_fails, t.confirmed_down,
            MAX(c.checked_at) AS last_checked_at
     FROM targets t
     LEFT JOIN checks c ON c.url = t.url
     WHERE t.active = true
     GROUP BY t.id, t.url, t.name, t.interval_seconds, t.expected_keyword, t.fail_threshold, t.consecutive_fails, t.confirmed_down
     ORDER BY t.id`
  );
  return res.rows;
}

async function getAllTargets() {
  const res = await pool.query(
    `SELECT id, url, name, active, interval_seconds, tag, expected_keyword, fail_threshold, consecutive_fails, confirmed_down
     FROM targets ORDER BY id`
  );
  return res.rows;
}

async function addTarget(url, name, intervalSeconds = 10, extra = {}) {
  const varMi = await pool.query('SELECT id FROM targets WHERE url = $1' , [url]);
  if (varMi.rows.length > 0 ) {
    return null;
  }
  const res = await pool.query(
    `INSERT INTO targets (url, name, active, interval_seconds, tag, expected_keyword, fail_threshold)
     VALUES ($1, $2, true, $3, $4, $5, $6) RETURNING *;`,
    [url, name, intervalSeconds, extra.tag || null, extra.expectedKeyword || null, extra.failThreshold || 1]
  );
  return res.rows[0];
}

async function updateTargetDurum(id, { consecutiveFails, confirmedDown }) {
  await pool.query(
    'UPDATE targets SET consecutive_fails = $1, confirmed_down = $2 WHERE id = $3',
    [consecutiveFails, confirmedDown, id]
  );
}

async function updateTargetTag(id, tag) {
  const res = await pool.query('UPDATE targets SET tag = $1 WHERE id = $2 RETURNING *;', [tag || null, id]);
  return res.rows[0] || null;
}

async function updateTargetKeyword(id, expectedKeyword) {
  const res = await pool.query('UPDATE targets SET expected_keyword = $1 WHERE id = $2 RETURNING *;', [expectedKeyword || null, id]);
  return res.rows[0] || null;
}

async function updateTargetThreshold(id, failThreshold) {
  const res = await pool.query('UPDATE targets SET fail_threshold = $1 WHERE id = $2 RETURNING *;', [failThreshold, id]);
  return res.rows[0] || null;
}

async function deleteTarget(id) {
  await pool.query('DELETE FROM targets WHERE id = $1', [id]);
}

async function setTargetActive(id, active) {
  await pool.query('UPDATE targets SET active = $1 WHERE id = $2', [active, id]);
}

async function updateTargetName(id, name) {
  const res = await pool.query('UPDATE targets SET name = $1 WHERE id = $2 RETURNING *;', [name, id]);
  return res.rows[0] || null;
}

async function updateTargetInterval(id, intervalSeconds) {
  const res = await pool.query('UPDATE targets SET interval_seconds = $1 WHERE id = $2 RETURNING *;', [intervalSeconds, id]);
  return res.rows[0] || null;
}

async function updateTargetUrl(id, url) {
  const res = await pool.query('UPDATE targets SET url = $1 WHERE id = $2 RETURNING *;', [url, id]);
  return res.rows[0] || null;
}

async function getHistoryByTargetId(id, { from, to, limit = 200 } = {}) {
  const res = await pool.query(
    `SELECT c.up, c.response_ms, c.checked_at
     FROM checks c
     JOIN targets t ON t.url = c.url
     WHERE t.id = $1
       AND ($2::timestamp IS NULL OR c.checked_at >= $2)
       AND ($3::timestamp IS NULL OR c.checked_at <= $3)
     ORDER BY c.checked_at DESC
     LIMIT $4`,
    [id, from || null, to || null, limit]
  );
  return res.rows.reverse();
}

async function getIncidentsByTargetId(id, limit = 50) {
  // Hedefin URL'sini bul (checks tablosu url ile eslesiyor, target id ile degil)
  const hedefRes = await pool.query('SELECT url FROM targets WHERE id = $1', [id]);
  const hedef = hedefRes.rows[0];
  if (!hedef) return [];

  const res = await pool.query(
    'SELECT up, checked_at FROM checks WHERE url = $1 ORDER BY checked_at ASC',
    [hedef.url]
  );

  const olaylar = [];
  let acikOlay = null;

  for (const satir of res.rows) {
    if (satir.up === false && !acikOlay) {
      // ayaktan coktuye gecis: yeni olay basliyor
      acikOlay = { baslangic: satir.checked_at, bitis: null };
    } else if (satir.up === true && acikOlay) {
      // coktuden ayaktaya gecis: olay kapaniyor
      acikOlay.bitis = satir.checked_at;
      olaylar.push(acikOlay);
      acikOlay = null;
    }
  }
  if (acikOlay) {
    olaylar.push(acikOlay); // hala devam eden bir olay varsa (bitis: null)
  }

  return olaylar
    .reverse()
    .slice(0, limit)
    .map((o) => ({
      baslangic: o.baslangic,
      bitis: o.bitis,
      suruyorMu: o.bitis === null,
      dakika: o.bitis ? Math.round((new Date(o.bitis) - new Date(o.baslangic)) / 60000) : null,
    }));
}

async function getUptimeStats(id, fromIso) {
  const res = await pool.query(
    `WITH sirali AS (
       SELECT up, response_ms,
              LAG(up) OVER (ORDER BY checked_at) AS onceki_up
       FROM checks c
       JOIN targets t ON t.url = c.url
       WHERE t.id = $1 AND ($2::timestamp IS NULL OR c.checked_at >= $2)
     )
     SELECT
       COUNT(*)::int AS toplam,
       COUNT(*) FILTER (WHERE up)::int AS ayakta_sayisi,
       COUNT(*) FILTER (WHERE up = false AND onceki_up = true)::int AS inis_sayisi,
       AVG(response_ms) FILTER (WHERE up) AS ortalama_ms
     FROM sirali`,
    [id, fromIso || null]
  );
  const satir = res.rows[0];
  const toplam = satir.toplam || 0;
  return {
    toplam,
    ayaktaSayisi: satir.ayakta_sayisi || 0,
    uptimeYuzde: toplam > 0 ? Math.round((satir.ayakta_sayisi / toplam) * 1000) / 10 : null,
    inisSayisi: satir.inis_sayisi || 0,
    ortalamaMs: satir.ortalama_ms !== null ? Math.round(satir.ortalama_ms) : null,
  };
}

// --- Kullanıcılar ---
async function kullaniciSayisi() {
  const res = await pool.query('SELECT COUNT(*)::int AS sayi FROM users');
  return res.rows[0].sayi;
}

async function kullaniciOlustur(username, passwordHash, role) {
  const res = await pool.query(
    'INSERT INTO users (username, password_hash, role) VALUES ($1, $2, $3) RETURNING id, username, role, created_at;',
    [username, passwordHash, role]
  );
  return res.rows[0];
}

async function kullaniciBul(username) {
  const res = await pool.query('SELECT * FROM users WHERE username = $1', [username]);
  return res.rows[0] || null;
}

async function kullaniciGetir(id) {
  const res = await pool.query('SELECT id, username, role, created_at FROM users WHERE id = $1', [id]);
  return res.rows[0] || null;
}

async function tumKullanicilar() {
  const res = await pool.query('SELECT id, username, role, created_at FROM users ORDER BY id');
  return res.rows;
}

async function kullaniciRolGuncelle(id, role) {
  const res = await pool.query('UPDATE users SET role = $1 WHERE id = $2 RETURNING id, username, role;', [role, id]);
  return res.rows[0] || null;
}

async function adminSayisi() {
  const res = await pool.query("SELECT COUNT(*)::int AS sayi FROM users WHERE role = 'admin'");
  return res.rows[0].sayi;
}

async function kullaniciSil(id) {
  const res = await pool.query('DELETE FROM users WHERE id = $1 RETURNING id, username, role;', [id]);
  return res.rows[0] || null;
}

// /health uc noktasi icin: veritabanina gercekten baglanilabiliyor mu diye hafif bir sorgu
async function veritabaniSaglikli() {
  try {
    await pool.query('SELECT 1');
    return true;
  } catch (hata) {
    return false;
  }
}

module.exports = {
  initDb, saveResult, getActiveTargets, getLatestCheck, getAllTargets, addTarget, deleteTarget,
  getHistoryByTargetId, getUptimeStats, setTargetActive, updateTargetName, updateTargetInterval, updateTargetUrl,
  updateTargetDurum, updateTargetTag, updateTargetKeyword, updateTargetThreshold,
  kullaniciSayisi, kullaniciOlustur, kullaniciBul, kullaniciGetir, tumKullanicilar, kullaniciRolGuncelle,
  veritabaniSaglikli, adminSayisi, kullaniciSil, getIncidentsByTargetId,
};
