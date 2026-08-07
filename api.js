require('dotenv').config({ quiet: true });
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { execFile } = require('child_process');
const {
  getActiveTargets, getLatestCheck, getAllTargets, addTarget, deleteTarget,
  getHistoryByTargetId, getUptimeStats, setTargetActive, updateTargetName,
  updateTargetInterval, updateTargetUrl, updateTargetTag, updateTargetKeyword, updateTargetThreshold,
  kullaniciSayisi, kullaniciOlustur, kullaniciBul, kullaniciGetir, tumKullanicilar, kullaniciRolGuncelle,
  veritabaniSaglikli, adminSayisi, kullaniciSil, getIncidentsByTargetId,
} = require('./database');
const app = express();
app.use(express.json());
app.use(session({
  secret: process.env.SESSION_SECRET || 'izleme-sistemi-gelistirme-anahtari-bunu-degistir',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 7 * 24 * 60 * 60 * 1000 },
}));
app.use(express.static('public'));
const PORT = 3000;
let bekleyenEkleme = null;

// --- Kimlik doğrulama yardımcıları ---
function girisGerekli(req, res, next) {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Bu işlem için giriş yapmalısın' });
  }
  next();
}

function yoneticiGerekli(req, res, next) {
  if (req.session.role !== 'admin') {
    return res.status(403).json({ error: 'Bu işlem için yönetici yetkisi gerekiyor' });
  }
  next();
}

function claudeyeSor(soru, durumlar, gecmis, yoneticiMi, oturumCerezi) {
  return new Promise((resolve) => {
    const gecmisMetni = (gecmis && gecmis.length > 0)
      ? gecmis.map((m) => `${m.rol === 'kullanici' ? 'Kullanıcı' : 'Sen'}: ${m.metin}`).join('\n')
      : '(henüz yok)';

    // Tum /targets ve /status uc noktalari girisGerekli ile korumali; curl istekleri
    // tarayicinin oturum cerezini tasimazsa 401 doner. Bu yuzden cerezi curl komutlarina
    // eklemesi icin AI'a acikca soyluyoruz.
    const cerezMetni = oturumCerezi
      ? `\nÖNEMLİ: Bu API'ler oturum açmayı gerektiriyor. Attığın HER curl komutuna mutlaka şu header'ı ekle, yoksa istek 401 ile reddedilir: -H "Cookie: ${oturumCerezi}"\n`
      : '';

    const yetkiMetni = yoneticiMi
      ? `Sistemin API'si http://localhost:3000 adresinde çalışıyor. Kullanabileceğin uç noktalar:
- GET /status : tüm hedeflerin durumu
- POST /targets  body: {"url": "...", "name": "...", "interval": 10, "tag": "...", "expectedKeyword": "...", "failThreshold": 1}  -> yeni hedef ekler
- DELETE /targets/:id : hedefi siler
- PATCH /targets/:id/active  body: {"active": true|false} : duraklat/başlat
- PATCH /targets/:id/name  body: {"name": "..."} : ismini değiştirir
- PATCH /targets/:id/interval  body: {"interval": 15} : kontrol sıklığını (saniye) değiştirir
- PATCH /targets/:id/url  body: {"url": "..."} : hedefin adresini değiştirir
- PATCH /targets/:id/tag  body: {"tag": "..."} : etiketini değiştirir
- PATCH /targets/:id/keyword  body: {"expectedKeyword": "..."} : beklenen içerik anahtar kelimesini değiştirir
- PATCH /targets/:id/threshold  body: {"failThreshold": 3} : kaç art arda başarısızlıktan sonra 'down' sayılacağını değiştirir
${cerezMetni}
Kullanıcı bir site eklemek istiyor ama tam URL vermediyse (sadece isim/açıklama verdiyse), web'de arama yaparak doğru URL'yi bul, sonra curl ile POST /targets isteği atarak gerçekten ekle. Silme/isim değiştirme/durdurma isteklerinde de ilgili endpoint'i curl ile gerçekten çağır (id'yi aşağıdaki listeden bul) — sadece "yaptım" deme, gerçekten yap.

Yetkin yalnızca yukarıdaki izleme API'sini curl ile çağırmak ve web'de site aramaktır; bunların dışında bir şey isteniyorsa (kod/dosya okuma-yazma, sistem komutu, projenin kaynak kodu hakkında bilgi vb.) bunu yapamayacağını nazikçe belirt.`
      : `Sistemin API'si http://localhost:3000 adresinde çalışıyor ama SEN YALNIZCA GET /status ve web araması yapabilirsin; site ekleme/silme/düzenleme/duraklatma gibi hiçbir değişiklik yapamazsın çünkü bu kullanıcı yönetici değil (viewer). GET /status çağırırken de curl'e şu header'ı ekle: -H "Cookie: ${oturumCerezi || ''}" (yoksa 401 alırsın). Kullanıcı bir değişiklik isterse, bunun için bir yöneticiden yardım istemesi gerektiğini nazikçe belirt.`;

    const baglam = `Sen bir web sitesi izleme panelinin asistanısın. Kullanıcı Türkçe konuşuyor, sen de Türkçe, kısa ve net cevap ver.

${yetkiMetni}

Kullanıcı "o site", "onu", "az önce bahsettiğim" gibi belirsiz ifadeler kullanırsa, hangi siteyi kastettiğini SOHBET GEÇMİŞİNE bakarak anla — orada daha önce hangi siteden bahsedildiyse muhtemelen ondan bahsediyordur.

Sohbet geçmişi (en son mesajlar):
${gecmisMetni}

Güncel hedef listesi (id'leriyle):
${JSON.stringify(durumlar, null, 2)}

Kullanıcının şimdiki isteği: ${soru}

İşlemi yaptıktan sonra kullanıcıya ne yaptığını kısaca Türkçe anlat.`;

    const izinliAraclar = yoneticiMi ? 'Bash(curl:*),WebSearch' : 'WebSearch';

    execFile(
      'claude',
      ['-p', baglam, '--allowedTools', izinliAraclar, '--dangerously-skip-permissions'],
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

// --- Kimlik doğrulama uç noktaları ---
// Kaba kuvvet (brute-force) denemelerine karşı: 15 dakikada aynı IP'den en fazla 10 giriş/kayıt denemesi
const authSinirlayici = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Çok fazla deneme yaptın, 15 dakika sonra tekrar dene.' },
});

app.post('/auth/register', authSinirlayici, async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password || password.length < 6) {
    return res.status(400).json({ error: 'Kullanıcı adı ve en az 6 karakterli bir parola gerekli' });
  }
  const varMi = await kullaniciBul(username);
  if (varMi) {
    return res.status(409).json({ error: 'Bu kullanıcı adı zaten alınmış' });
  }
  const ilkKullaniciMi = (await kullaniciSayisi()) === 0;
  const hash = await bcrypt.hash(password, 10);
  const kullanici = await kullaniciOlustur(username, hash, ilkKullaniciMi ? 'admin' : 'viewer');
  req.session.userId = kullanici.id;
  req.session.role = kullanici.role;
  req.session.username = kullanici.username;
  res.status(201).json({ username: kullanici.username, role: kullanici.role });
});

app.post('/auth/login', authSinirlayici, async (req, res) => {
  const { username, password } = req.body;
  const kullanici = await kullaniciBul(username || '');
  if (!kullanici) {
    return res.status(401).json({ error: 'Kullanıcı adı veya parola hatalı' });
  }
  const doguMu = await bcrypt.compare(password || '', kullanici.password_hash);
  if (!doguMu) {
    return res.status(401).json({ error: 'Kullanıcı adı veya parola hatalı' });
  }
  req.session.userId = kullanici.id;
  req.session.role = kullanici.role;
  req.session.username = kullanici.username;
  res.json({ username: kullanici.username, role: kullanici.role });
});

app.post('/auth/logout', (req, res) => {
  req.session.destroy(() => res.status(204).send());
});

app.get('/auth/me', (req, res) => {
  if (!req.session.userId) {
    return res.json(null);
  }
  res.json({ username: req.session.username, role: req.session.role });
});

app.get('/users', girisGerekli, yoneticiGerekli, async (req, res) => {
  const kullanicilar = await tumKullanicilar();
  res.json(kullanicilar);
});

app.patch('/users/:id/role', girisGerekli, yoneticiGerekli, async (req, res) => {
  const { role } = req.body;
  if (role !== 'admin' && role !== 'viewer') {
    return res.status(400).json({ error: "role 'admin' veya 'viewer' olmalı" });
  }
  const hedefId = Number(req.params.id);
  if (role === 'viewer' && hedefId === req.session.userId) {
    return res.status(400).json({ error: 'Kendi rolünü değiştiremezsin' });
  }
  if (role === 'viewer' && (await adminSayisi()) <= 1) {
    const hedefKullanici = await kullaniciGetir(hedefId);
    if (hedefKullanici && hedefKullanici.role === 'admin') {
      return res.status(400).json({ error: 'Sistemde en az bir yönetici kalmalı' });
    }
  }
  const guncellenen = await kullaniciRolGuncelle(hedefId, role);
  res.json(guncellenen);
});

app.delete('/users/:id', girisGerekli, yoneticiGerekli, async (req, res) => {
  const hedefId = Number(req.params.id);
  if (hedefId === req.session.userId) {
    return res.status(400).json({ error: 'Kendi hesabını silemezsin' });
  }
  const hedefKullanici = await kullaniciGetir(hedefId);
  if (!hedefKullanici) {
    return res.status(404).json({ error: 'Kullanıcı bulunamadı' });
  }
  if (hedefKullanici.role === 'admin' && (await adminSayisi()) <= 1) {
    return res.status(400).json({ error: 'Sistemde en az bir yönetici kalmalı' });
  }
  await kullaniciSil(hedefId);
  res.status(204).send();
});

// Herkese acik, giris gerektirmeyen ozet durum — durum.html sayfasi bunu kullanir
app.get('/public/status', async (req, res) => {
  const hedefler = await getActiveTargets();
  const durumlar = [];
  for (const hedef of hedefler) {
    const sonCheck = await getLatestCheck(hedef.url);
    durumlar.push({
      name: hedef.name,
      up: sonCheck ? sonCheck.up : null,
      responseMs: sonCheck ? sonCheck.response_ms : null,
    });
  }
  res.json(durumlar);
});
// --- İzleme uç noktaları ---
app.get('/status', girisGerekli, async (req, res) => {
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
      tag: hedef.tag,
      expectedKeyword: hedef.expected_keyword,
      failThreshold: hedef.fail_threshold,
      consecutiveFails: hedef.consecutive_fails,
      confirmedDown: hedef.confirmed_down,
      tcpUp: sonCheck ? sonCheck.tcp_up : null,
      up: sonCheck ? sonCheck.up : null,
      responseMs: sonCheck ? sonCheck.response_ms : null,
      dnsMs: sonCheck ? sonCheck.dns_ms : null,
      tcpMs: sonCheck ? sonCheck.tcp_ms : null,
      tlsMs: sonCheck ? sonCheck.tls_ms : null,
      ttfbMs: sonCheck ? sonCheck.ttfb_ms : null,
      sslDaysLeft: sonCheck ? sonCheck.ssl_days_left : null,
      keywordOk: sonCheck ? sonCheck.keyword_ok : null,
      checkedAt: sonCheck ? sonCheck.checked_at : null,
    });
  }

  res.json(durumlar);
});

app.get('/targets', girisGerekli, async (req, res) => {
  const hedefler = await getAllTargets();
  res.json(hedefler);
});

app.get('/targets/:id/incidents', girisGerekli, async (req, res) => {
  const olaylar = await getIncidentsByTargetId(req.params.id);
  res.json(olaylar);
});

app.post('/targets', girisGerekli, yoneticiGerekli, async (req, res) => {
  const { url, name, interval, tag, expectedKeyword, failThreshold } = req.body;
  if (!url) {
    return res.status(400).json({ error: 'url zorunlu' });
  }
  const intervalSeconds = interval && interval >= 5 ? Number(interval) : 10;
  const yeni = await addTarget(url, name, intervalSeconds, {
    tag: tag || null,
    expectedKeyword: expectedKeyword || null,
    failThreshold: failThreshold && failThreshold >= 1 ? Number(failThreshold) : 1,
  });
  if (!yeni) {
    return res.status(409).json({ error: 'bu url zaten var' });
  }
  res.status(201).json(yeni);
});

app.delete('/targets/:id', girisGerekli, yoneticiGerekli, async (req, res) => {
  await deleteTarget(req.params.id);
  res.status(204).send();
});

app.patch('/targets/:id/active', girisGerekli, yoneticiGerekli, async (req, res) => {
  const { active } = req.body;
  await setTargetActive(req.params.id, active);
  res.status(204).send();
});

app.patch('/targets/:id/name', girisGerekli, yoneticiGerekli, async (req, res) => {
  const { name } = req.body;
  const guncellenen = await updateTargetName(req.params.id, name);
  res.json(guncellenen);
});

app.patch('/targets/:id/interval', girisGerekli, yoneticiGerekli, async (req, res) => {
  const { interval } = req.body;
  const intervalSeconds = interval && interval >= 5 ? Number(interval) : 10;
  const guncellenen = await updateTargetInterval(req.params.id, intervalSeconds);
  res.json(guncellenen);
});

app.patch('/targets/:id/url', girisGerekli, yoneticiGerekli, async (req, res) => {
  const { url } = req.body;
  if (!url) {
    return res.status(400).json({ error: 'url zorunlu' });
  }
  const guncellenen = await updateTargetUrl(req.params.id, url);
  res.json(guncellenen);
});

app.patch('/targets/:id/tag', girisGerekli, yoneticiGerekli, async (req, res) => {
  const guncellenen = await updateTargetTag(req.params.id, req.body.tag);
  res.json(guncellenen);
});

app.patch('/targets/:id/keyword', girisGerekli, yoneticiGerekli, async (req, res) => {
  const guncellenen = await updateTargetKeyword(req.params.id, req.body.expectedKeyword);
  res.json(guncellenen);
});

app.patch('/targets/:id/threshold', girisGerekli, yoneticiGerekli, async (req, res) => {
  const esik = req.body.failThreshold && req.body.failThreshold >= 1 ? Number(req.body.failThreshold) : 1;
  const guncellenen = await updateTargetThreshold(req.params.id, esik);
  res.json(guncellenen);
});

app.get('/targets/:id/history', girisGerekli, async (req, res) => {
  const { from, to } = req.query;
  const gecmis = await getHistoryByTargetId(req.params.id, { from, to });
  res.json(gecmis);
});

app.get('/targets/:id/uptime', girisGerekli, async (req, res) => {
  const araligi = req.query.range || '24h';
  const simdi = new Date();
  let from = null;
  if (araligi === '24h') from = new Date(simdi.getTime() - 24 * 60 * 60 * 1000);
  else if (araligi === '7g') from = new Date(simdi.getTime() - 7 * 24 * 60 * 60 * 1000);
  else if (araligi === '30g') from = new Date(simdi.getTime() - 30 * 24 * 60 * 60 * 1000);
  const istatistik = await getUptimeStats(req.params.id, from ? from.toISOString() : null);
  res.json(istatistik);
});

app.post('/chat', girisGerekli, async (req, res) => {
  const mesaj = req.body.message.toLowerCase();
  const yoneticiMi = req.session.role === 'admin';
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
  const mutasyonIstegiMi = /\bekle\b|\bsil\b|kaldır|durdur|duraklat|başlat|devam et|\d+\s*saniye/.test(mesaj) || bekleyenEkleme;

  if (mutasyonIstegiMi && !yoneticiMi) {
    cevap = 'Bu işlemi yapmak için yönetici yetkisi gerekiyor. Sadece durum sorgulayabilir veya genel bir soru sorabilirsin.';
    bekleyenEkleme = null;
  } else if (bekleyenEkleme) {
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
    const hepsiMi = /hepsi|tümü|tüm |tüm site|bütün/.test(mesaj);
    if (hepsiMi) {
      const aktifler = hedefler.filter((h) => h.active);
      for (const h of aktifler) {
        await setTargetActive(h.id, false);
      }
      cevap = aktifler.length > 0
        ? `Tüm siteler (${aktifler.length} adet) duraklatıldı.`
        : 'Zaten duraklatılmamış aktif bir site yok.';
    } else {
      const hedef = hedefler.find((h) => mesaj.includes(h.name.toLowerCase()) || mesaj.includes(h.url.toLowerCase()));
      if (hedef) {
        await setTargetActive(hedef.id, false);
        cevap = `${hedef.name} duraklatıldı. `;
      } else {
        cevap = 'Hangi Siteyi duraklatmak istediğini anlayamadım. ';
      }
    }
  } else if (/\d+\s*saniye/.test(mesaj) && hedefler.some((h) => mesaj.includes(h.name.toLowerCase()) || mesaj.includes(h.url.toLowerCase()))) {
    // Not: "X saniye" ifadesi gecse bile, mesaj mevcut hedeflerden hicbirinin adini/adresini
    // icermiyorsa bu dal devreye girmez ve mesaj asagidaki else (AI) dalina duser — cunku
    // bu durumda kullanici muhtemelen HENUZ EKLENMEMIS yeni bir siteden bahsediyordur
    // (ornek: "hacettepe universitesini 45 saniyede izle"), var olan birini guncellemiyordur.
    const hedef = hedefler.find((h) => mesaj.includes(h.name.toLowerCase()) || mesaj.includes(h.url.toLowerCase()));
    const sayiEslesme = mesaj.match(/(\d+)\s*saniye/);
    const yeniSaniye = Number(sayiEslesme[1]);
    await updateTargetInterval(hedef.id, yeniSaniye);
    cevap = `${hedef.name} için kontrol aralığı ${yeniSaniye} saniyeye güncellendi.`;
  } else if (mesaj.includes('başlat') || mesaj.includes('devam et')) {
    const hepsiMi = /hepsi|tümü|tüm |tüm site|bütün/.test(mesaj);
    if (hepsiMi) {
      const duraklatilanlar = hedefler.filter((h) => !h.active);
      for (const h of duraklatilanlar) {
        await setTargetActive(h.id, true);
      }
      cevap = duraklatilanlar.length > 0
        ? `Tüm siteler (${duraklatilanlar.length} adet) tekrar başlatıldı.`
        : 'Zaten duraklatılmış bir site yok.';
    } else {
      const hedef = hedefler.find((h) => mesaj.includes(h.name.toLowerCase()) || mesaj.includes(h.url.toLowerCase()));
      if (hedef) {
        await setTargetActive(hedef.id, true);
        cevap = `${hedef.name} tekrar başlatıldı. `;
      } else {
        cevap = 'Hangi siteyi başlatmak istediğini anlayamadım. ';
      }
    }
  } else {
    cevap = await claudeyeSor(req.body.message, durumlar, req.body.history, yoneticiMi, req.headers.cookie);
  }

  res.json({ reply: cevap });
});

// Basit saglik kontrolu: sistemin kendisi (ve veritabani baglantisi) ayakta mi?
// Ornegin bir uptime servisine ya da Docker healthcheck'ine baglanabilir.
app.get('/health', async (req, res) => {
  const dbOk = await veritabaniSaglikli();
  res.status(dbOk ? 200 : 503).json({
    status: dbOk ? 'ok' : 'degraded',
    db: dbOk ? 'baglandi' : 'baglanamadi',
    uptimeSeconds: Math.round(process.uptime()),
  });
});

app.listen(PORT, () => {
  console.log(`API ${PORT} portunda çalışıyor: http://localhost:${PORT}/status`);
});
