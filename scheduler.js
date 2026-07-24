const cron = require('node-cron');
const { checkHttpDetailed, checkTcp } = require('./checker');
const { initDb, saveResult, getActiveTargets } = require('./database');
let calisiyor = false;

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
        checkHttpDetailed(hedef.url),
        checkTcp(hedef.url),
      ]);
      const sonuc = { ...httpSonuc, tcpUp: tcpSonuc.tcpUp };
      await saveResult(hedef.url, sonuc);
      const durum = sonuc.up ? 'AYAKTA' : 'ÇÖKTÜ';
      const tcpDurum = tcpSonuc.tcpUp ? 'TCP OK' : 'TCP HATA';
      console.log(`${hedef.url} -> ${durum} (${sonuc.responseMs} ms) [${tcpDurum}] [${araligi}sn aralık] [DB'ye kaydedildi]`);
    }
  } finally {
    calisiyor = false;
  }
});

initDb().then(() => {
  console.log('Veritabanı hazır. Zamanlayıcı başladı, her 5 saniyede bir kontrolleri gözden geçirecek. Durdurmak için Ctrl+C.');
});