const cron = require('node-cron');
const { checkHttp } = require('./checker');

const url = 'https://google.com';

cron.schedule('*/5 * * * * *', async () => {
  const sonuc = await checkHttp(url);
  const durum = sonuc.up ? 'AYAKTA' : 'ÇÖKTÜ';
  console.log(`${url} -> ${durum} (${sonuc.responseMs} ms)`);
});

console.log('Zamanlayıcı başladı, her 5 saniyede bir kontrol edecek. Durdurmak için Ctrl+C.');
