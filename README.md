# NextReach İletişim — PLK-412 çözümü

Algoria Ventures'ın **Forward Deployed Engineer** teknik ödevine verdiğim çözüm. Kurgusal müşteri Pelikan Endüstri'nin sohbet botunda bildirilen arızaları (şikâyet **PLK-412**) kök nedenleriyle düzelttim; zorunlu **T1** ile birlikte **T2, T3, T5 ve T7** taleplerini ekledim.

- Başlangıç deposu: [berkaygeldec/nextreach-iletisim](https://github.com/berkaygeldec/nextreach-iletisim) (`starter` etiketi)
- Ödevin kendi README'si: [`docs/BASLANGIC-README.md`](docs/BASLANGIC-README.md)
- Teslim notu (öncelik, hata notları, kararlar, sorular, YZ kullanımı, müşteriye not): [`TESLIM.md`](TESLIM.md)

```bash
npm test     # 29 test, hepsi geçer (Node 24+, bağımlılık yok)
npm start    # site http://localhost:3000/ · yönetici http://localhost:3000/admin.html · sahte Hasat CRM :4010
```

## Arızalar ve düzeltmeler

| # | Belirti | Kök neden (kanıt) | Düzeltme | Commit |
|---|---|---|---|---|
| 1 | Kampanya günü talepler kayboldu | `logs/ornek.log`: 10:00'da dört `429 crm_id=-` (ERP aynı anahtar). Kod <500'ü başarı sayıyordu | Yalnız 200/201 + kimlik başarı; 429'da `Retry-After` kapısı, talep `pending`; `busy_timeout`/WAL | `9926165` |
| 2 | Aynı müşteri Hasat'ta iki kez | Zaman aşımı + her denemede rastgele `Idempotency-Key` (`ld_8e3a7c05b1d9` → `hl_10449`/`hl_10450`) | Anahtar = `lead.id`; zaman aşımı 10 sn | `9926165` |
| 3 | Büyük harfli e-posta ikinci talep | E-posta normalleştirilmiyordu | Girişte ve sorguda `trim` + küçük harf; 24 saat sınırı `>` | `77c0438` |
| 4 | Tekrar webhook talebi `failed` yapıyor | `UNIQUE` hatası talebi bozup 500 dönüyordu | `INSERT OR IGNORE`; tekrar sessizce 200 | `3b5598a` |
| 5 | Cuma 18:30 acil talebe «20:30'a kadar» | Mesai sunucunun UTC saatine göre hesaplanıyordu | İstanbul saati (UTC+3); ekran eski kayıtları da İstanbul'a göre gösterir | `77c0438` |
| 6 | Almanya bayisine gece «mesai içindeyiz» | `closingMessage` tarayıcı yerel saatini kullanıyordu | İstanbul'a kaydırılmış zaman + UTC okuyucuları | `77c0438` |
| 7 | (Şikâyette yok) telefon log'da | `lead.received` formun tamamını yazıyordu — KVKK | Log'a yalnız `urgent` ve `consent`; Hasat ham hata metni log'a düşmez | `77c0438` |

## Yeni özellikler (T1, T2, T3, T5, T7) ve kapsam kararları

- **T1 (zorunlu):** Yönetici ekranında CRM durumu, son hata, «Yeniden dene» (`POST /api/leads/:id/retry`) ve «Hasat ile eşitle» (`POST /api/crm/reconcile`). Açılışta mutabakat; ilk sayfa 429 koruması; `updated_at <= startedAt` yarış koruması; `crm_id`'li `failed` onarımı; eşzamanlı retry'da tek istek (`inFlight` Map).
- **T2:** Acil ve mesai dışında (İstanbul saati) gelen talepler rozetle işaretlenir ve listede üstte sıralanır (aynı düzeyde yanıt süresi sırası korunur).
- **T3:** Rızalı yeni talep kaydedildiğinde yanıtı bloke etmeden arka planda hemen Hasat'a gönderilir; rızasız talep asla gitmez.
- **T5:** Yönetici ekranında firma/e-posta araması, «Yalnız acil» ve İstanbul tarih aralığı filtresi (`filterLeads`).
- **T7:** Sohbet penceresi koyu marka temasında.
- **T4 (reddedildi):** Telefon numaralı, şifresiz, herkese açık CSV KVKK'ya aykırıdır; yerine kişisel veri içermeyen özet önerildi.
- **T6 (ertelendi):** Depoda satış temsilcisi adı/telefonu yok; çalışan telefonunu halka açık bota koymak için Pelikan onayı gerekir (`TESLIM.md` §4'te soruldu).

## Yapay zekâ kullanımı

- **Kovan (kendi çoklu-ajan aracım) ile Claude Code (Opus 5.5), Gemini 4 Neon ve Codex (GPT-6.3 Astra):** Bir ajan kod ve test taslağını yazarken diğerleri salt-okunur bağımsız diff denetimi yaptı. Öncelik, kapsam, T4 KVKK reddi ve T6 ertelemesi bana ait; her retry'da tüm Hasat listesini okuma önerisini hız sınırı nedeniyle reddettim.
- **Denetimle düzeltilenler:** İlk sayfa 429'da mutabakat hatası, `crm_id`'li `failed` onarımı, eşzamanlı retry'da güncel sonuç, `createApp({ db })` geriye dönük uyumluluğu ve 24 saat sınırı (her biri kırmızı testle doğrulandı).
- **Doğrulama:** 29/29 test yeşil; kaos modundaki sahte Hasat'ta 65 talebin rızalı 63'ü tek kez Hasat'ta, rızasız gitmedi, log'da telefon yok; yerel sunucuda canlı tarayıcı ve sohbet botu testi yapıldı.
- **Toplam süre:** ~120 dakika (2 saat; bunun 30 dakikası kodu kendi başıma okuma ve doğrulama).

## Commit'ler

```
2d4a56f PLK-412: teslim notunda öncelik sırası
77c0438 PLK-412: e-posta normalleştirme, KVKK log ve İstanbul saati
3b5598a PLK-412: tekrar webhook olayı talebi failed yapmasın
9926165 PLK-412: Hasat 429/Idempotency-Key, T1 mutabakat/retry, T3 anlık aktarım ve WAL
96a7b4e PLK-412: T1/T2/T5 yönetici ekranı ve T7 sohbet koyu tema
2cd73d8 PLK-412: teslim notu
```
