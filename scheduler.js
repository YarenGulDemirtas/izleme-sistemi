const cron = require('node-cron');
const { checkHttp } = require('./checker');
const { initDb, saveResult } = require('./database');

const url = 'https://google.com';

cron.schedule('*/5 * * * * *', async () => {
  const sonuc = await checkHttp(url);
  await saveResult(url, sonuc);
  const durum = sonuc.up ? 'AYAKTA' : 'ÇÖKTÜ';
  console.log(`${url} -> ${durum} (${sonuc.responseMs} ms) [DB'ye kaydedildi]`);
});

initDb().then(() => {
  console.log('Veritabanı hazır. Zamanlayıcı başladı, her 5 saniyede bir kontrol edecek. Durdurmak için Ctrl+C.');
});
