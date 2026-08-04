require('dotenv').config({ quiet: true });
const cron = require('node-cron');
const { checkHttpDetailed, checkTcp } = require('./checker');
const { initDb, saveResult, getActiveTargets, updateTargetDurum } = require('./database');
let calisiyor = false;

const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID;

async function telegramBildir(mesaj) {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) {
    console.log('[Telegram bildirimi atlandı, TELEGRAM_BOT_TOKEN/TELEGRAM_CHAT_ID .env içinde tanımlı değil] ' + mesaj);
    return;
  }
  try {
    await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text: mesaj }),
    });
  } catch (hata) {
    console.log('Telegram bildirimi gönderilemedi:', hata.message);
  }
}

cron.schedule('*/5 * * * * *', async () => {
  if (calisiyor) {
    console.log('Önceki tur hâlâ sürüyor, bu turu atlıyorum.');
    return;
  }
  calisiyor = true;
  try {
    const hedefler = await getActiveTargets();
    const simdi = Date.now();

    for (const hedef of hedefler) {
      const araligi = hedef.interval_seconds || 10;
      const sonKontrolMs = hedef.last_checked_at ? new Date(hedef.last_checked_at).getTime() : null;
      const gecenSaniye = sonKontrolMs ? (simdi - sonKontrolMs) / 1000 : Infinity;

      if (gecenSaniye < araligi) {
        continue;
      }

      const [httpSonuc, tcpSonuc] = await Promise.all([
        checkHttpDetailed(hedef.url, hedef.expected_keyword),
        checkTcp(hedef.url),
      ]);
      const sonuc = { ...httpSonuc, tcpUp: tcpSonuc.tcpUp };
      await saveResult(hedef.url, sonuc);

      // Esik/tekrar deneme mantigi: art arda kac basarisizliktan sonra "resmi" down sayilacak
      const esik = hedef.fail_threshold || 1;
      const oncekiArkaArka = hedef.consecutive_fails || 0;
      const oncekiOnayliDown = hedef.confirmed_down || false;

      const yeniArkaArka = sonuc.up ? 0 : oncekiArkaArka + 1;
      let yeniOnayliDown = oncekiOnayliDown;
      if (sonuc.up) {
        yeniOnayliDown = false;
      } else if (yeniArkaArka >= esik) {
        yeniOnayliDown = true;
      }

      await updateTargetDurum(hedef.id, { consecutiveFails: yeniArkaArka, confirmedDown: yeniOnayliDown });

      if (yeniOnayliDown && !oncekiOnayliDown) {
        await telegramBildir(`🔴 ${hedef.name} (${hedef.url}) ÇÖKTÜ.\nHata: ${sonuc.error || 'HTTP ' + sonuc.statusCode}\nArt arda ${yeniArkaArka} başarısız kontrol sonrası bildiriliyor.`);
      } else if (!yeniOnayliDown && oncekiOnayliDown) {
        await telegramBildir(`🟢 ${hedef.name} (${hedef.url}) tekrar AYAKTA. Yanıt süresi: ${sonuc.responseMs}ms.`);
      }

      const durum = sonuc.up ? 'AYAKTA' : (yeniOnayliDown ? 'ÇÖKTÜ (onaylı)' : `başarısız (${yeniArkaArka}/${esik})`);
      const tcpDurum = tcpSonuc.tcpUp ? 'TCP OK' : 'TCP HATA';
      console.log(`${hedef.url} -> ${durum} (${sonuc.responseMs} ms) [${tcpDurum}] [${araligi}sn aralık] [DB'ye kaydedildi]`);
    }
  } finally {
    calisiyor = false;
  }
});

initDb().then(() => {
  console.log('Veritabanı hazır. Zamanlayıcı başladı, her 5 saniyede bir kontrolleri gözden geçirecek. Durdurmak için Ctrl+C.');
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) {
    console.log('Not: Telegram bildirimleri kapalı. Açmak için .env dosyasına TELEGRAM_BOT_TOKEN ve TELEGRAM_CHAT_ID ekle.');
  }
});
