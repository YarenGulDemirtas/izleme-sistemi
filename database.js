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
}

async function saveResult(url, result) {
  await pool.query(
    `INSERT INTO checks (url, up, status_code, response_ms, error, dns_ms, tcp_ms, tls_ms, ttfb_ms, tcp_up)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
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
    ]
  );
}

async function getLatestCheck(url) {
  const res = await pool.query(
    'SELECT up, status_code, response_ms, dns_ms, tcp_ms, tls_ms, ttfb_ms, tcp_up, checked_at FROM checks WHERE url = $1 ORDER BY checked_at DESC LIMIT 1',
    [url]
  );
  return res.rows.length > 0 ? res.rows[0] : null;
}

async function getActiveTargets() {
  const res = await pool.query(
    `SELECT t.id, t.url, t.name, t.interval_seconds,
            MAX(c.checked_at) AS last_checked_at
     FROM targets t
     LEFT JOIN checks c ON c.url = t.url
     WHERE t.active = true
     GROUP BY t.id, t.url, t.name, t.interval_seconds
     ORDER BY t.id`
  );
  return res.rows;
}

async function getAllTargets() {
  const res = await pool.query('SELECT id, url, name, active, interval_seconds FROM targets ORDER BY id');
  return res.rows;
}

async function addTarget(url, name, intervalSeconds = 10) {
  const varMi = await pool.query('SELECT id FROM targets WHERE url = $1' , [url]);
  if (varMi.rows.length > 0 ) {
    return null;
  }
  const res = await pool.query(
    'INSERT INTO targets (url, name, active, interval_seconds) VALUES ($1, $2, true, $3) RETURNING *;',
    [url, name, intervalSeconds]
  );
  return res.rows[0];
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

module.exports = { initDb, saveResult, getActiveTargets, getLatestCheck, getAllTargets, addTarget, deleteTarget, getHistoryByTargetId, setTargetActive, updateTargetName, updateTargetInterval, updateTargetUrl };
