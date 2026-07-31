require('dotenv').config({ quiet: true });
const express = require('express');
const { execFile } = require('child_process');
const { getActiveTargets, getLatestCheck, getAllTargets, addTarget, deleteTarget, getHistoryByTargetId, setTargetActive, updateTargetName, updateTargetInterval, updateTargetUrl } = require('./database');
const app = express();
app.use(express.json());
app.use(express.static('public'));
const PORT = 3000;
let bekleyenEkleme = null;

function claudeyeSor(soru, durumlar, gecmis) {
  return new Promise((resolve) => {
    const gecmisMetni = (gecmis && gecmis.length > 0)
      ? gecmis.map((m) => `${m.rol === 'kullanici' ? 'Kullanıcı' : 'Sen'}: ${m.metin}`).join('\n')
      : '(henüz yok)';

    const baglam = `Sen bir web sitesi izleme panelinin asistanısın. Kullanıcı Türkçe konuşuyor, sen de Türkçe, kısa ve net cevap ver.

Sistemin API'si http://localhost:3000 adresinde çalışıyor. Kullanabileceğin uç noktalar:
- GET /status : tüm hedeflerin durumu
- POST /targets  body: {"url": "...", "name": "...", "interval": 10}  -> yeni hedef ekler
- DELETE /targets/:id : hedefi siler
- PATCH /targets/:id/active  body: {"active": true|false} : duraklat/başlat
- PATCH /targets/:id/name  body: {"name": "..."} : ismini değiştirir
- PATCH /targets/:id/interval  body: {"interval": 15} : kontrol sıklığını (saniye) değiştirir
- PATCH /targets/:id/url  body: {"url": "..."} : hedefin adresini değiştirir

Kullanıcı bir site eklemek istiyor ama tam URL vermediyse (sadece isim/açıklama verdiyse), web'de arama yaparak doğru URL'yi bul, sonra curl ile POST /targets isteği atarak gerçekten ekle. Silme/isim değiştirme/durdurma isteklerinde de ilgili endpoint'i curl ile gerçekten çağır (id'yi aşağıdaki listeden bul) — sadece "yaptım" deme, gerçekten yap.

Kullanıcı "o site", "onu", "az önce bahsettiğim" gibi belirsiz ifadeler kullanırsa, hangi siteyi kastettiğini SOHBET GEÇMİŞİNE bakarak anla — orada daha önce hangi siteden bahsedildiyse muhtemelen ondan bahsediyordur.

Sohbet geçmişi (en son mesajlar):
${gecmisMetni}

Güncel hedef listesi (id'leriyle):
${JSON.stringify(durumlar, null, 2)}

Kullanıcının şimdiki isteği: ${soru}

İşlemi yaptıktan sonra kullanıcıya ne yaptığını kısaca Türkçe anlat.`;

    execFile(
      'claude',
      ['-p', baglam, '--allowedTools', 'Bash,WebSearch', '--dangerously-skip-permissions'],
      { timeout: 60000, maxBuffer: 1024 * 1024, cwd: __dirname },
      (err, stdout) => {
        if (err) {
          resolve('Şu an yapay zekaya bağlanamadım, tekrar dener misin?');
        } else {
          resolve(stdout.trim());
        }
      }
    );
  });
}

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

app.patch('/targets/:id/name', async (req, res) => {
  const { name } = req.body;
  const guncellenen = await updateTargetName(req.params.id, name);
  res.json(guncellenen);
});

app.patch('/targets/:id/interval', async (req, res) => {
  const { interval } = req.body;
  const intervalSeconds = interval && interval >= 5 ? Number(interval) : 10;
  const guncellenen = await updateTargetInterval(req.params.id, intervalSeconds);
  res.json(guncellenen);
});

app.patch('/targets/:id/url', async (req, res) => {
  const { url } = req.body;
  if (!url) {
    return res.status(400).json({ error: 'url zorunlu' });
  }
  const guncellenen = await updateTargetUrl(req.params.id, url);
  res.json(guncellenen);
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
      id: hedef.id,
      name: hedef.name,
      url: hedef.url,
      up: sonCheck ? sonCheck.up : null,
      responseMs: sonCheck ? sonCheck.response_ms : null,
    });
  }
 let cevap;
 const urlEslesme = mesaj.match(/(https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(\/\S*)?/i);

 if (bekleyenEkleme) {
  const isim = req.body.message.trim();
  const eklenen = await addTarget(bekleyenEkleme.url, isim, 10);
  cevap = eklenen
    ? `${isim} izlemeye eklendi.`
    : `${isim} zaten listede var.`;
  bekleyenEkleme = null;
 } else if (mesaj.includes('ekle') && urlEslesme) {
  let url = urlEslesme[0];
  if (!url.startsWith('http')) { url = 'https://' + url; }
  const linkBittigiYer = mesaj.indexOf(urlEslesme[0]) + urlEslesme[0].length;
  const kalanMetin = mesaj.slice(linkBittigiYer).trim();
  if (kalanMetin) {
    const eklenen = await addTarget(url, kalanMetin, 10);
    cevap = eklenen
      ? `${kalanMetin} izlemeye eklendi.`
      : `${kalanMetin} zaten listede var.`;
  } else {
    bekleyenEkleme = { url };
    cevap = 'Bu siteye ne isim vermek istersin?';
  }
 } else if (mesaj.includes('sil') || mesaj.includes('kaldır')) {
  const silinecek = durumlar.find((d) => mesaj.includes(d.name.toLowerCase()) || mesaj.includes(d.url.toLowerCase()));
  if (silinecek) {
    const kayit = hedefler.find((h) => h.url === silinecek.url);
    await deleteTarget(kayit.id);
    cevap = `${silinecek.name} silindi. `;
  } else {
    cevap = 'Hangi siteyi silmek istediğini anlayamadım, site adını da yazar mısın?';
  }
 } else if (mesaj.includes('durdur') || mesaj.includes('duraklat')) {
  const hedef = hedefler.find((h) => mesaj.includes(h.name.toLowerCase()) || mesaj.includes(h.url.toLowerCase())) ;
    if (hedef) {
      await setTargetActive(hedef.id, false);
      cevap = `${hedef.name} duraklatıldı. `;
    } else {
      cevap = 'Hangi Siteyi duraklatmak istediğini anlayamadım. ';
    }
 } else if (/\d+\s*saniye/.test(mesaj)) {
  const hedef = hedefler.find((h) => mesaj.includes(h.name.toLowerCase()) || mesaj.includes(h.url.toLowerCase()));
  const sayiEslesme = mesaj.match(/(\d+)\s*saniye/);
  if (hedef && sayiEslesme) {
    const yeniSaniye = Number(sayiEslesme[1]);
    await updateTargetInterval(hedef.id, yeniSaniye);
    cevap = `${hedef.name} için kontrol aralığı ${yeniSaniye} saniyeye güncellendi.`;
  } else if (!hedef) {
    cevap = 'Hangi sitenin kontrol aralığını değiştirmek istediğini anlayamadım, site adını da yazar mısın?';
  } else {
    cevap = 'Kaç saniyede bir kontrol edilsin, sayı olarak yazar mısın?';
  }
 } else if (mesaj.includes('başlat') || mesaj.includes('devam et')) {
  const hedef = hedefler.find((h) => mesaj.includes(h.name.toLowerCase()) || mesaj.includes(h.url.toLowerCase())) ;
    if (hedef) {
      await setTargetActive(hedef.id, true);
      cevap = `${hedef.name} tekrar başlatıldı. `;
    } else {
    cevap = 'Hangi siteyi başlatmak istediğini anlayamadım. ';
    }
 } else {
    cevap = await claudeyeSor(req.body.message, durumlar, req.body.history);
 }

 res.json({reply: cevap });
});


app.listen(PORT, () => {
  console.log(`API ${PORT} portunda çalışıyor: http://localhost:${PORT}/status`);
});
