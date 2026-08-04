const http = require('http');
const https = require('https');
const net = require('net');
const { URL } = require('url');

const MAX_GOVDE_BOYUTU = 200 * 1024; // icerik kontrolu icin en fazla 200KB okunur

function checkHttp(urlStr, expectedKeyword) {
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
        sslDaysLeft: null, keywordOk: null,
        error: 'Geçersiz URL',
      });
    }

    const modul = url.protocol === 'https:' ? https : http;
    const baslangic = Date.now();
    let dnsAn = null, tcpAn = null, tlsAn = null, sslGunKaldi = null;

    const istek = modul.get(urlStr, { timeout: 5000 }, (yanit) => {
      const ilkBaytAn = Date.now();
      let govde = '';
      yanit.on('data', (parca) => {
        if (expectedKeyword && govde.length < MAX_GOVDE_BOYUTU) {
          govde += parca.toString('utf8');
        }
      });
      yanit.on('end', () => {
        const bitisAn = Date.now();
        const baglantiAn = tlsAn || tcpAn || baslangic;
        const httpUp = yanit.statusCode < 400;
        const keywordOk = expectedKeyword ? govde.includes(expectedKeyword) : null;
        bitir({
          up: httpUp && (keywordOk === null || keywordOk === true),
          statusCode: yanit.statusCode,
          responseMs: bitisAn - baslangic,
          dnsMs: dnsAn ? dnsAn - baslangic : null,
          tcpMs: (tcpAn && dnsAn) ? tcpAn - dnsAn : (tcpAn ? tcpAn - baslangic : null),
          tlsMs: (tlsAn && tcpAn) ? tlsAn - tcpAn : null,
          ttfbMs: ilkBaytAn - baglantiAn,
          sslDaysLeft: sslGunKaldi,
          keywordOk,
          error: (httpUp && keywordOk === false) ? 'Beklenen içerik bulunamadı' : null,
        });
      });
    });

    istek.on('socket', (soket) => {
      soket.on('lookup', () => { dnsAn = Date.now(); });
      soket.on('connect', () => { tcpAn = Date.now(); });
      soket.on('secureConnect', () => {
        tlsAn = Date.now();
        if (typeof soket.getPeerCertificate === 'function') {
          const sertifika = soket.getPeerCertificate();
          if (sertifika && sertifika.valid_to) {
            const kalanMs = new Date(sertifika.valid_to).getTime() - Date.now();
            sslGunKaldi = Math.round(kalanMs / (1000 * 60 * 60 * 24));
          }
        }
      });
    });

    istek.on('timeout', () => {
      istek.destroy();
      bitir({
        up: false, statusCode: null, responseMs: null,
        dnsMs: null, tcpMs: null, tlsMs: null, ttfbMs: null,
        sslDaysLeft: null, keywordOk: null,
        error: 'Zaman aşımı (5sn)',
      });
    });

    istek.on('error', (hata) => {
      bitir({
        up: false, statusCode: null, responseMs: null,
        dnsMs: null, tcpMs: null, tlsMs: null, ttfbMs: null,
        sslDaysLeft: null, keywordOk: null,
        error: hata.message,
      });
    });
  });
}

function checkTcp(urlStr, timeoutMs = 5000) {
  return new Promise((resolve) => {
    let url;
    try {
      url = new URL(urlStr);
    } catch (err) {
      return resolve({ tcpUp: false, tcpMs: null, error: 'Geçersiz URL' });
    }

    const port = url.port ? Number(url.port) : (url.protocol === 'https:' ? 443 : 80);
    const baslangic = Date.now();
    let bitirildi = false;

    const soket = net.createConnection({ host: url.hostname, port, timeout: timeoutMs });

    function bitir(sonuc) {
      if (bitirildi) return;
      bitirildi = true;
      soket.destroy();
      resolve(sonuc);
    }

    soket.on('connect', () => {
      bitir({ tcpUp: true, tcpMs: Date.now() - baslangic, error: null });
    });

    soket.on('timeout', () => {
      bitir({ tcpUp: false, tcpMs: null, error: 'TCP zaman aşımı' });
    });

    soket.on('error', (hata) => {
      bitir({ tcpUp: false, tcpMs: null, error: hata.message });
    });
  });
}

module.exports = { checkHttp, checkTcp, checkHttpDetailed: checkHttp };