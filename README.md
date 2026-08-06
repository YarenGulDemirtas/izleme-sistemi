# İzleme Sistemi

Web sitelerinin/servislerin çalışırlığını (uptime), yanıt süresini, SSL sertifika süresini ve içerik doğruluğunu periyodik olarak kontrol eden; eşik aşıldığında Telegram üzerinden bildirim gönderen bir izleme paneli.

## Özellikler

- HTTP(S) ve TCP seviyesinde kontrol; DNS, TCP, TLS, TTFB süre kırılımı
- SSL sertifikası kalan gün sayısı takibi
- Beklenen anahtar kelime ile içerik doğrulama
- Ardışık başarısızlık eşiği (threshold) ile yanlış alarmların azaltılması
- Eşik aşıldığında Telegram bot bildirimi
- Kullanıcı sistemi: kayıt/giriş, rol bazlı yetkilendirme (admin / viewer)
- Etiketleme ve etikete göre filtreleme
- Canlı güncellenen panel (kart görünümü + detay paneli, uptime grafiği)
- Sohbet kutusu: doğal dilde "şu siteyi ekle", "şunu durdur" gibi komutlar; kalıba uymayan istekler için Claude entegrasyonu

## Kurulum

```bash
npm install
docker compose up -d   # PostgreSQL (5678) ve Adminer (8099)
cp .env.example .env   # önce doldur, aşağıya bak
```

`.env` dosyasına gerekli olanlar:

```
TELEGRAM_BOT_TOKEN=...   # Telegram bildirimleri için
TELEGRAM_CHAT_ID=...
SESSION_SECRET=...       # oturum çerezlerini imzalamak için (prod'da mutlaka değiştir)
```

## Çalıştırma

İki ayrı süreç olarak çalışır:

```bash
node api.js         # HTTP API + arayüz, http://localhost:3000
node scheduler.js   # arka planda periyodik kontrolleri yürütür
```

## API Uç Noktaları

| Yöntem | Yol                       | Açıklama                                  |
|--------|---------------------------|--------------------------------------------|
| GET    | `/health`                 | Sistem ve veritabanı bağlantı durumu       |
| GET    | `/status`                 | Tüm hedeflerin güncel durumu               |
| GET    | `/targets`                | Tüm hedefler                               |
| POST   | `/targets`                | Yeni hedef ekle                            |
| DELETE | `/targets/:id`            | Hedefi sil                                 |
| PATCH  | `/targets/:id/active`     | Duraklat / devam ettir                     |
| PATCH  | `/targets/:id/name`       | İsim güncelle                              |
| PATCH  | `/targets/:id/interval`   | Kontrol sıklığını güncelle                 |
| PATCH  | `/targets/:id/url`        | Adres güncelle                             |
| PATCH  | `/targets/:id/tag`        | Etiket güncelle                            |
| PATCH  | `/targets/:id/keyword`    | Beklenen içerik anahtar kelimesini güncelle|
| PATCH  | `/targets/:id/threshold`  | Ardışık başarısızlık eşiğini güncelle      |
| GET    | `/targets/:id/history`    | Geçmiş kontrol kayıtları                   |
| POST   | `/auth/register`          | Kayıt ol (ilk kullanıcı otomatik admin)    |
| POST   | `/auth/login`             | Giriş yap                                  |
| POST   | `/auth/logout`            | Çıkış yap                                  |
| GET    | `/auth/me`                | Oturum bilgisi                             |
| POST   | `/chat`                   | Doğal dil komut / sohbet kutusu            |

`/auth/register` ve `/auth/login` uç noktaları, aynı IP'den 15 dakikada 10 denemeyle sınırlıdır.

## Proje Yapısı

- `api.js` — Express API ve statik arayüz sunumu
- `scheduler.js` — periyodik kontrol döngüsü, eşik mantığı, Telegram bildirimi
- `checker.js` — HTTP/TCP/SSL/içerik kontrol mantığı
- `database.js` — PostgreSQL erişim katmanı
- `public/index.html` — tek sayfalık arayüz
- `mcp-server.js` — Claude Desktop için MCP sunucusu (izleme verilerine doğrudan erişim)
