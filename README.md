# İzleme Sistemi

Web sitelerinin/servislerin çalışırlığını (uptime), yanıt süresini, SSL sertifika süresini ve içerik doğruluğunu periyodik olarak kontrol eden; eşik aşıldığında Telegram üzerinden bildirim gönderen bir izleme paneli.

## Özellikler

- HTTP(S) ve TCP seviyesinde kontrol; DNS, TCP, TLS, TTFB süre kırılımı
- SSL sertifikası kalan gün sayısı takibi
- Beklenen anahtar kelime ile içerik doğrulama
- Ardışık başarısızlık eşiği (threshold) ile yanlış alarmların azaltılması
- Eşik aşıldığında Telegram bot bildirimi
- Kullanıcı sistemi: kayıt/giriş, rol bazlı yetkilendirme (admin / viewer)
- Admin paneli: kullanıcı listesi, rol değiştirme, hesap silme (son admin/kendi hesabı korumalı)
- Etiketleme ve etikete göre filtreleme
- Canlı güncellenen panel (kart görünümü + detay paneli, uptime grafiği)
- Kesinti (incident) geçmişi: ham kontrol kayıtlarından otomatik gruplanmış "ne zamandan ne zamana, kaç dakika" listesi
- Herkese açık, giriş gerektirmeyen durum sayfası (`/durum.html`)
- Giriş/kayıt uç noktalarında kaba kuvvet saldırılarına karşı hız sınırlama
- `/health` uç noktası ile sistem ve veritabanı bağlantısının dışarıdan izlenebilmesi
- Sohbet kutusu: doğal dilde "şu siteyi ekle", "şunu durdur" gibi komutlar; kalıba uymayan istekler için Claude entegrasyonu (web arama + otomatik işlem yetkisi)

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
| GET    | `/public/status`          | Herkese açık özet durum (giriş gerektirmez, `durum.html` bunu kullanır) |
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
| GET    | `/targets/:id/uptime`     | Belirli aralıktaki uptime istatistiği      |
| GET    | `/targets/:id/incidents`  | Gruplanmış kesinti (incident) listesi      |
| POST   | `/auth/register`          | Kayıt ol (ilk kullanıcı otomatik admin)    |
| POST   | `/auth/login`             | Giriş yap                                  |
| POST   | `/auth/logout`            | Çıkış yap                                  |
| GET    | `/auth/me`                | Oturum bilgisi                             |
| GET    | `/users`                  | Tüm kullanıcılar (admin)                   |
| PATCH  | `/users/:id/role`         | Kullanıcı rolünü değiştir (admin)          |
| DELETE | `/users/:id`              | Kullanıcı sil (admin)                      |
| POST   | `/chat`                   | Doğal dil komut / sohbet kutusu            |

`/auth/register` ve `/auth/login` uç noktaları, aynı IP'den 15 dakikada 10 denemeyle sınırlıdır. `/users/:id/role` ve `/users/:id` (silme), sistemde en az bir admin kalmasını ve kullanıcının kendi hesabını değiştirmesini/silmesini engeller.

## Proje Yapısı

- `api.js` — Express API ve statik arayüz sunumu
- `scheduler.js` — periyodik kontrol döngüsü, eşik mantığı, Telegram bildirimi
- `checker.js` — HTTP/TCP/SSL/içerik kontrol mantığı
- `database.js` — PostgreSQL erişim katmanı
- `public/index.html` — ana panel (giriş, kartlar, detay paneli, kullanıcı yönetimi, sohbet)
- `public/durum.html` — herkese açık, salt-okunur durum sayfası
- `mcp-server.js` — Claude Desktop için MCP sunucusu (izleme verilerine doğrudan erişim)

## Proje Süreci

Bu proje METUnic bünyesinde, sıfırdan başlanarak adım adım geliştirildi: önce ağ/HTTP temelleri ve Docker öğrenildi, sonra checker/scheduler ile temel kontrol mekanizması kuruldu, üzerine REST API, canlı panel, kullanıcı sistemi, etiketleme/SSL/eşik takibi, Telegram bildirimi, sohbet asistanı, kullanıcı yönetimi ve kesinti geçmişi gibi özellikler sırayla eklendi. Her adımda karşılaşılan hatalar (zamanlayıcı çakışması, yanlış SSL tarih formatı, oturum çerezinin sohbet asistanına iletilmemesi gibi) tespit edilip düzeltildi; süreç boyunca staj defterinde günlük olarak kayıt altına alındı. Son hâliyle proje, gerçek bir izleme aracının temel yapı taşlarını (kontrol, alarm, kullanıcı yönetimi, gözlemlenebilirlik) uçtan uca içeriyor.

---

Bu commit, staj sürecinde bu projeye atılan son commit. 29 iş günü önce boş bir klasörle başlayan bu proje, bugün gerçek bir izleme sistemine dönüştü — her satırı bir öğrenme adımıydı. Emeği geçen herkese, özellikle rehberliği için mentörüm Çağlar Yeşilyurt'a teşekkürler.

*Yaren Gül Demirtaş, Ağustos 2026*
