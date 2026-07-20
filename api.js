require('dotenv').config();
const express = require('express');
const { getActiveTargets, getLatestCheck } = require('./database');

const app = express();
const PORT = 3000;

app.get('/status', async (req, res) => {
  const hedefler = await getActiveTargets();
  const durumlar = [];

  for (const hedef of hedefler) {
    const sonCheck = await getLatestCheck(hedef.url);
    durumlar.push({
      id: hedef.id,
      url: hedef.url,
      name: hedef.name,
      up: sonCheck ? sonCheck.up : null,
      responseMs: sonCheck ? sonCheck.response_ms : null,
      checkedAt: sonCheck ? sonCheck.checked_at : null,
    });
  }

  res.json(durumlar);
});

app.listen(PORT, () => {
  console.log(`API ${PORT} portunda çalışıyor: http://localhost:${PORT}/status`);
});