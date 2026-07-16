const { initDb, saveResult, getLatestStatus } = require('./database');

async function main() {
  await initDb();
  console.log('Tablo hazır.');

  await saveResult('https://google.com', { up: true, statusCode: 200, responseMs: 123.4, error: null });
  console.log('Bir kayıt eklendi.');

  const durum = await getLatestStatus('https://google.com');
  console.log('Son durum:', durum);

  process.exit(0);
}

main();
