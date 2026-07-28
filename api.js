require('dotenv').config({ quiet: true });
const express = require('express');
const { getActiveTargets, getLatestCheck, getAllTargets, addTarget, deleteTarget, getHistoryByTargetId, setTargetActive } = require('./database');
const app = express();
app.use(express.json());
app.use(express.static('public'));
const PORT = 3000;

app.get('/status', async (req, res) => {
  const hedefler = await getAllTargets();
  const durumlar = [];

  for (const hedef of hedefler) {
    const sonCheck = await getLatestCheck(hedef.url);
    durumlar.push({
      id: hedef.id,
      url: hedef.url,
      name: hedef.name,
      active: hedef.active,
      intervalSeconds: hedef.interval_seconds,
      tcpUp: sonCheck ? sonCheck.tcp_up : null,
      up: sonCheck ? sonCheck.up : null,
      responseMs: sonCheck ? sonCheck.response_ms : null,
      dnsMs: sonCheck ? sonCheck.dns_ms : null,
      tcpMs: sonCheck ? sonCheck.tcp_ms : null,
      tlsMs: sonCheck ? sonCheck.tls_ms : null,
      ttfbMs: sonCheck ? sonCheck.ttfb_ms : null,
      checkedAt: sonCheck ? sonCheck.checked_at : null,
    });
  }

  res.json(durumlar);
});

app.get('/targets', async (req, res) => {
  const hedefler = await getAllTargets();
  res.json(hedefler);
});

app.post('/targets', async (req, res) => {
  const { url, name, interval } = req.body;
  if (!url) {
    return res.status(400).json({ error: 'url zorunlu' });
  }
  const intervalSeconds = interval && interval >= 5 ? Number(interval) : 10;
  const yeni = await addTarget(url, name, intervalSeconds);
  if (!yeni) {
    return res.status(409).json({ error: 'bu url zaten var' });
  }
  res.status(201).json(yeni);
});

app.delete('/targets/:id', async (req, res) => {
  await deleteTarget(req.params.id);
  res.status(204).send();
});

app.patch('/targets/:id/active', async (req, res) => {
  const { active } =req.body;
  await setTargetActive (req.params.id, active);
  res.status(204).send();
});

app.get('/targets/:id/history', async (req, res) => {
  const { from, to } = req.query;
  const gecmis = await getHistoryByTargetId(req.params.id, { from, to });
  res.json(gecmis);
});

app.post('/chat', async (req, res) => {
  const mesaj = req.body.message.toLowerCase();
  const hedefler = await getAllTargets();
  const durumlar = [];
  for (const hedef of hedefler) {
    const sonCheck = await getLatestCheck(hedef.url);
    durumlar.push({
      name: hedef.name,
      url: hedef.url,
      up: sonCheck ? sonCheck.up : null,
      responseMs: sonCheck ? sonCheck.response_ms : null,
    });   
  }
 let cevap;

 if (mesaj.includes('down') || mesaj.includes('çalışmıyor')) {
    const dusukler = durumlar.filter((d) => d.up === false);
    cevap = dusukler.length === 0
      ? 'Şu an her şey ayakta, down bir hedef yok. '
      : `Şu an down olanlar: ${dusukler.map((d) => d.name).join(', ')}`;
 } else if (mesaj.includes('kaç') || mesaj.includes('durum')) {
    const upSayisi = durumlar.filter((d) => d.up === true).length;
    cevap = `Toplam ${durumlar.length} hedef var, ${upSayisi} tanesi ayakta. `
 } else {
    cevap = 'Şunu sorabilirsin: "kaç hedef down" veya "genel durum nedir".';
 }

 res.json({reply: cevap });
});


app.listen(PORT, () => {
  console.log(`API ${PORT} portunda çalışıyor: http://localhost:${PORT}/status`);
});
