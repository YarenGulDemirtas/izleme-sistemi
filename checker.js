async function checkHttp(url) {
  const start = Date.now();
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    const elapsedMs = Date.now() - start;
    return {
      up: response.status < 400,
      statusCode: response.status,
      responseMs: elapsedMs,
      error: null,
    };
  } catch (err) {
    return {
      up: false,
      statusCode: null,
      responseMs: null,
      error: err.message,
    };
  }
}

const https = require('https');
const http = require('http');
const { URL } = require('url');

function checkHttpDetailed(url) {
  return new Promise((resolve) => {
    const parsedUrl = new URL(url);
    const client = parsedUrl.protocol === 'https:' ? https : http;
    const zamanlar = {};
    const baslangic = Date.now();

    const req = client.get(url, { timeout: 5000 }, (res) => {
      zamanlar.ttfb = Date.now();
      res.on('data', () => {});
      res.on('end', () => {
        const bitis = Date.now();
        const baglantiBaslangic = zamanlar.secureConnect || zamanlar.connect || zamanlar.lookup || baslangic;
        resolve({
          up: res.statusCode < 400,
          statusCode: res.statusCode,
          dnsMs: zamanlar.lookup ? zamanlar.lookup - baslangic : null,
          tcpMs: (zamanlar.connect && zamanlar.lookup) ? zamanlar.connect - zamanlar.lookup : null,
          tlsMs: (zamanlar.secureConnect && zamanlar.connect) ? zamanlar.secureConnect - zamanlar.connect : null,
          ttfbMs: zamanlar.ttfb - baglantiBaslangic,
          totalMs: bitis - baslangic,
          error: null,
        });
      });
    });

    req.on('socket', (socket) => {
      socket.on('lookup', () => { zamanlar.lookup = Date.now(); });
      socket.on('connect', () => { zamanlar.connect = Date.now(); });
      socket.on('secureConnect', () => { zamanlar.secureConnect = Date.now(); });
    });

    req.on('timeout', () => {
      req.destroy();
      resolve({ up: false, statusCode: null, dnsMs: null, tcpMs: null, tlsMs: null, ttfbMs: null, totalMs: Date.now() - baslangic, error: 'zaman asimi' });
    });

    req.on('error', (err) => {
      resolve({ up: false, statusCode: null, dnsMs: null, tcpMs: null, tlsMs: null, ttfbMs: null, totalMs: Date.now() - baslangic, error: err.message });
    });
  });
}

module.exports = { checkHttp, checkHttpDetailed };