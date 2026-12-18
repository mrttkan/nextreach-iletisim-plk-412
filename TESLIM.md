# Teslim notu

## 1. Öncelik

Zarara göre sıra:
1. **Kaybolan talepler**: ekip yalnız Hasat'tan çalışıyor.
2. **Çift kayıt**: rastgele `Idempotency-Key`, normalleştirilmeyen e-posta, tekrar webhook.
3. **Saat dilimi**: yanıt süresi (UTC) ve kapanış mesajı (tarayıcı saati) → İstanbul saati.
4. **KVKK**: telefon log'a yazılıyor.
5. **T1** (zorunlu): CRM durumu, «Yeniden dene» ve mutabakat.
6. **T2, T3, T5, T7**: acil/mesai dışı üstte, anlık aktarım, arama/filtre, koyu sohbet teması.

**T4** (telefonlu açık CSV) KVKK'ya aykırı, reddedildi; **T6** (temsilci adı/telefonu) veri/onay eksikliği nedeniyle ertelendi.

## 2. Hata notları

1. **Kaybolan talepler.** 10:00'da (ERP, aynı anahtar) dört `429 crm_id=-`; `pushLead` <500'ü başarı sayıp `crm_id`'siz `sent` yapıyor. `SQLITE_BUSY` neden değil (`busy_timeout`/WAL eklendi). Düzeltme: yalnız 200/201+id; 429'da `Retry-After` kapısı, `pending`. Test: `crm-sync`.
2. **Çift kayıt.** `ld_8e3a7c05b1d9` → `hl_10449`/`hl_10450`; anahtar rastgeleydi. Düzeltme: anahtar=`lead.id`, zaman aşımı 10 sn. Test: kopan cevap.
3. **Büyük harf e-posta.** `Hakan.Ozturk@MarmaraBoya` iki talep açtı. Düzeltme: küçük harf+kırpma (eski satırlar dahil).
4. **Tekrar webhook.** `evt_7788` `UNIQUE` → `failed`/500. Düzeltme: `INSERT OR IGNORE`, 200. Test: `webhook.test.ts`.
5. **Yanıt süresi.** UTC mesaisi Cuma 18:30 için «20:30» üretiyordu. Düzeltme: İstanbul saati; ekran eski kayıtları da İstanbul'a göre gösterir.
6. **Kapanış mesajı.** `closingMessage` tarayıcı saatindeydi (Berlin'de yanlış). Düzeltme/test: İstanbul saati, `TZ=Europe/Berlin`.
7. **KVKK.** `lead.received` telefonu log'luyordu. Test: log'da kişisel veri yok.

## 3. Kararlar

1. **`Idempotency-Key = lead.id`**; ön arama yok (hız sınırını yer). 24 saatten eski kayıplar mutabakatla yakalanır; anahtar ömrü kısalırsa ön kontrol eklerim.
2. **429'da `Retry-After` kapısı**, üstel bekleme değil (ERP'ye ayrı anahtar açılırsa sadeleşir).
3. **«CRM'de» = `sent`+`crm_id`.** Liste eksikse durum değişmez. T3 yeni rızalı talebi arka planda gönderir (yanıtı bloke etmez; senkron garanti istenirse await edilir).
4. **T4 reddedildi** (KVKK); **T6 ertelendi** (temsilci verisi ve onay gelirse eklenir).

## 4. Sorular ve varsayımlar

- ERP'ye ayrı Hasat anahtarı açılabilir mi? (Varsayım: hayır)
- Pazartesi çift kayıtlarından hangisi kalacak? (Varsayım: ilki)
- Hasat'a gitmiş talebe gelen ek mesaj Hasat'a da yazılsın mı? (Varsayım: hayır)
- Eski log'lardaki telefonlar silinsin mi? (Pelikan BT onayı)
- T6 için temsilci listesi ve telefon paylaşım onayı verilecek mi?

## 5. YZ kullanımı

Çoklu-ajan aracım **Kovan** ile **Claude Code (Opus 5.5)**, **Gemini 4 Neon** ve **Codex (GPT-6.3 Astra)** yönettim: biri kod/test yazarken diğerleri diff denetimi yaptı. Öncelik, T4 reddi ve T6 ertelemesi bana ait; her retry'da tam liste okuma önerisini reddettim. Kırmızı testle düzeltilenler: ilk sayfa 429, `crm_id`'li `failed`, eşzamanlı retry. Doğrulama: 29 test, 65 kaos talebi ve canlı tarayıcı testi.

## 6. Müşteriye not

Selin Hanım merhaba,

Pazartesi kampanyasında Hasat sınırı dolunca sistem reddi başarı sanıp bazı talepleri kaybetti; yavaş cevaplarda çift kayıt, büyük harfli e-postada ayrı talep oluştu; yanıt süreleri ve bot mesajı İstanbul saatinde değildi. Hepsi düzeltildi. Yönetici ekranına CRM durumu, «Yeniden dene», arama/filtre ve acil/mesai dışı önceliği eklendi; yeni talepler beklemeden Hasat'a gidiyor, sohbet penceresi koyu temada.

Sizden: çift kayıtların birleştirilmesi. Telefonlu açık CSV'yi KVKK nedeniyle yapmadık; kişisel verisiz özet önerebiliriz. Fiyat sorusunda temsilci için liste ve onayınızı bekliyoruz.

## 7. Süre

Kurulum 15, arızalar/T1 35, T2/T3/T5/T7 25, Kovan 15, kendi okuma/doğrulama 30 dk; toplam ~120 dk (2 sa).
