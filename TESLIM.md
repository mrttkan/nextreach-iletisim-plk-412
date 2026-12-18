# Teslim notu

<!-- Yedi bölümün başlıklarını değiştirmeyin; npm run teslim sözcük sınırlarını denetler. Bu yorumlar sayılmaz. -->

## 1. Öncelik

<!-- En çok 200 sözcük. İlk 15 dakikada yazıp commit edin, sonda güncelleyin: neyi hangi sırayla yapacaksınız, neyi yapmayacaksınız, neden. -->

Sıra, müşteriye verdiği zarara göre:

1. **Kaybolan talepler**: ekip yalnız Hasat'tan çalışıyor, oraya düşmeyen müşteri aranmıyor. Log'da 429 alan talepler `sent` görünüyor.
2. **Çift kayıt**: her denemede değişen `Idempotency-Key`, normalleştirilmeyen e-posta, tekrar gelen webhook.
3. **Yanlış yanıt süresi ve kapanış mesajı**: UTC ve tarayıcı saati yerine İstanbul saati.
4. **KVKK**: telefon log'a yazılıyor (şikâyette yok, hemen kapatılmalı).
5. **T1** (zorunlu): kayıp talepleri geri getiren de bu.
6. Süre kalırsa **T2** ve **T3**; ikisi küçük, satış ekibine doğrudan yarıyor.

Her arızaya regresyon testi. **T4** (herkese açık, telefonlu CSV) KVKK'ya aykırı, reddedilecek. **T5–T7** bu sürede değeri en düşük işler.

## 2. Hata notları

<!-- En çok 400 sözcük. Her arıza için: belirti, hipotez, kanıt, düzeltme, regresyon testi. -->

## 3. Kararlar

<!-- 3–5 karar, en çok 300 sözcük. Her biri için: seçtiğiniz, reddettiğiniz seçenek, neden, hangi koşulda fikriniz değişir. -->

## 4. Sorular ve varsayımlar

<!-- En çok 150 sözcük. Müşteriye soracağınız sorular ve onların yerine kullandığınız varsayımlar. -->

## 5. YZ kullanımı

<!-- En çok 250 sözcük. Hangi aracı neyde kullandınız, neyi değiştirdiniz ya da reddettiniz, nasıl doğruladınız. -->

## 6. Müşteriye not

<!-- En çok 150 sözcük. Selin Arıkan'a, teknik olmayan dille: ne oldu, ne düzeldi, ne bekliyor. -->

## 7. Süre

<!-- Puanlanmaz. Bölüm bölüm yaklaşık kaç dakika harcadınız. -->
