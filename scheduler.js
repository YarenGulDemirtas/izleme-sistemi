const cron = require('node-cron');
const { checkHttp } = require('./checker');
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
    for (const hedef of hedefler) {
      const sonuc = await checkHttp(hedef.url);
      await saveResult(hedef.url, sonuc);
      const durum = sonuc.up ? 'AYAKTA' : 'ÇÖKTÜ';
      console.log(`${hedef.url} -> ${durum} (${sonuc.responseMs} ms) [DB'ye kaydedildi]`);
    }
  } finally {
    calisiyor = false;
  }
});

initDb().then(() => {
  console.log('Veritabanı hazır. Zamanlayıcı başladı, her 5 saniyede bir kontrol edecek. Durdurmak için Ctrl+C.');
});
