const http = require('http');
const https = require('https');
const { URL } = require('url');

function checkHttp(urlStr) {
  return new Promise((resolve) => {
    let bitirildi = false;
    function bitir(sonuc) {
      if (bitirildi) return;
      bitirildi = true;
      resolve(sonuc);
    }

    let url;
    try {
      url = new URL(urlStr);
    } catch (err) {
      return bitir({
        up: false, statusCode: null, responseMs: null,
        dnsMs: null, tcpMs: null, tlsMs: null, ttfbMs: null,
        error: 'Geçersiz URL',
      });
    }

    const modul = url.protocol === 'https:' ? https : http;
    const baslangic = Date.now();
    let dnsAn = null, tcpAn = null, tlsAn = null;

    const istek = modul.get(urlStr, { timeout: 5000 }, (yanit) => {
      const ilkBaytAn = Date.now();
      yanit.on('data', () => {});
      yanit.on('end', () => {
        const bitisAn = Date.now();
        const baglantiAn = tlsAn || tcpAn || baslangic;
        bitir({
          up: yanit.statusCode < 400,
          statusCode: yanit.statusCode,
          responseMs: bitisAn - baslangic,
          dnsMs: dnsAn ? dnsAn - baslangic : null,
          tcpMs: (tcpAn && dnsAn) ? tcpAn - dnsAn : (tcpAn ? tcpAn - baslangic : null),
          tlsMs: (tlsAn && tcpAn) ? tlsAn - tcpAn : null,
          ttfbMs: ilkBaytAn - baglantiAn,
          error: null,
        });
      });
    });

    istek.on('socket', (soket) => {
      soket.on('lookup', () => { dnsAn = Date.now(); });
      soket.on('connect', () => { tcpAn = Date.now(); });
      soket.on('secureConnect', () => { tlsAn = Date.now(); });
    });

    istek.on('timeout', () => {
      istek.destroy();
      bitir({
        up: false, statusCode: null, responseMs: null,
        dnsMs: null, tcpMs: null, tlsMs: null, ttfbMs: null,
        error: 'Zaman aşımı (5sn)',
      });
    });

    istek.on('error', (hata) => {
      bitir({
        up: false, statusCode: null, responseMs: null,
        dnsMs: null, tcpMs: null, tlsMs: null, ttfbMs: null,
        error: hata.message,
      });
    });
  });
}

module.exports = { checkHttp, checkHttpDetailed: checkHttp };