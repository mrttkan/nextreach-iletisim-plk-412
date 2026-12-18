# NextReach İletişim · Pelikan Endüstri kurulumu

Pelikan Endüstri'nin açılış sayfasındaki «Bize Ulaşın» formunun yerine geçen kural tabanlı sohbet botu, talepleri saklayan API, talepleri Hasat CRM'e aktaran senkron işçisi ve satış ekibinin yönetici listesi. Üç haftadır Pelikan'ın kendi sunucusunda (kurum içi, internete kapalı) çalışıyor.

## Kurulum

Node.js 24 veya üstü yeterli. Çalışma zamanı bağımlılığı yoktur, `npm install` gerekmez, ağ bağlantısı istemez.

```sh
npm start          # API (http://localhost:3000) ve sahte Hasat CRM (http://localhost:4010) birlikte
npm test           # görünür testler (node:test)
npm run teslim     # teslim ZIP'ini kurar: teslim/teslim.zip
npm run api        # yalnız API;  npm run crm: yalnız sahte CRM
```

Açılış sayfası `http://localhost:3000/`, yönetici listesi `http://localhost:3000/admin.html`. Ortam değişkenleri ve uç noktalar `docs/sozlesme.md`'de; testlerde log'u `LOG_LEVEL=silent` kapatır.

## Mimari

| Yer | İçerik |
|---|---|
| `apps/api/src/main.ts` | Giriş noktası: ayarlar, veritabanı, HTTP sunucusu, senkron işçisi |
| `apps/api/src/http/server.ts` | Uç noktalar ve `apps/web/public` dosyalarının sunumu |
| `apps/api/src/leads/` | Talep alma (`intake.ts`), yanıt süresi (`business-hours.ts`), SQLite erişimi (`repository.ts`) |
| `apps/api/src/crm/` | Hasat istemcisi (`hasat-client.ts`), senkron işçisi (`sync-worker.ts`), webhook (`webhook.ts`) |
| `apps/api/src/shared/` | `Result` tipi, saat, log |
| `apps/web/public/` | Açılış sayfası ve sohbet (`index.html`, `chatbot.js`, `chat-widget.js`), yönetici listesi (`admin.html`, `admin.js`, `admin-sort.js`) |
| `mock-crm/` | Yerel sahte Hasat CRM (`docs/hasat-crm-api.md`, son bölüm) |
| `docs/` | İş kuralları, Hasat belgesi, sözleşme |
| `tests/` | Görünür testler |

Akış: sohbet botu `POST /api/leads` çağırır → talep SQLite'a yazılır (`crm_status = pending`) → işçi her `SYNC_INTERVAL_MS`'de bekleyen, rızası olan talepleri Hasat'a `POST /v1/leads` ile gönderir → Hasat kaydı oluşturunca `lead.created` olayını `POST /api/crm/webhook`'a yollar.

## Ev kuralları

1. **Modül sınırında hata fırlatılmaz.** `apps/api/src` altındaki modüllerin dışa açık fonksiyonları `Result` döner (`apps/api/src/shared/result.ts`: `{ ok: true, value } | { ok: false, error }`). Hata, HTTP katmanında duruma çevrilir.
2. **Saat yalnız `apps/api/src/shared/clock.ts` üzerinden okunur** (`now()`). Testler saati `NEXTREACH_NOW` ortam değişkeniyle (ISO zaman) sabitleyebilir.
3. **Telefon numarası log'a yazılmaz** (`docs/is-kurallari.md`).

## Çalışma düzeni

Depo `starter` etiketiyle gelir. Değişikliklerinizi bunun üstüne küçük, anlamlı commit'lerle yapın; `npm run teslim` yalnız `starter..HEAD` arasındaki commit'leri paketler. Sözleşmedeki uç noktaları ve dışa aktarılan adları değiştirmeyin. Kimlik doğrulama, yetkilendirme ve webhook imzası bu ödevin kapsamı dışındadır (`TALEPLER.md`, «Kapsam dışı»).
