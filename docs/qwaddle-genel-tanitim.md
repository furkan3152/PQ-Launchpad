# Qwaddle: genel tanıtım

![Qwaddle](../brand/logo/x-banner-1500x500.png)

## Kısaca

Qwaddle, Robinhood Chain üzerinde çalışan bir **NFT launchpad + marketplace**. Herkes ilk günden kendi koleksiyonunu çıkarabilir, trait'lerini çizip yükleyebilir, mint açabilir ve satabilir. Fark şu: mint edilen ya da satın alınan her NFT, kullanıcının **post-kuantum kasasına (PQ vault)** düşer ve oradan yalnızca hash tabanlı bir imzayla (LMS, NIST SP 800-208) hareket ettirilebilir.

Maskotumuz Qelvin, mutlak sıfırdan (0 K) gelen bir penguen. Arayüz, koleksiyonlar ve bütün marka piksel sanatı.

Durum: denetlenmemiş beta, önce testnet.

## Neden

Bugün EVM'deki her cüzdan ECDSA ile korunuyor. Yeterince büyük bir kuantum bilgisayar, zincirde açık anahtarı görünen bir adresin özel anahtarını çıkarabilir. Bunun ne zaman olacağını kimse bilmiyor ama NFT'ler yıllarca tutulan varlıklar ve göç her zaman geç kalır.

Hash tabanlı imzalar (LMS) yalnızca SHA-256'nın güvenliğine dayanıyor, standartlaştırılmış durumda (RFC 8554, NIST SP 800-208) ve EVM'de mevcut SHA-256 precompile'ı ile doğrulanabiliyor. Zincirin kendisini değiştiremeyiz; ama varlıkların durduğu yeri değiştirebiliriz. Qwaddle'ın fikri bu: varlıklar PQ kasada, hareket için PQ imza.

## Kullanıcı ne yapabilir

| Ekran | Ne var |
|---|---|
| **Explore** | Öne çıkan koleksiyon, "Minting now" şeridi, hacim ve yeni sırasına göre koleksiyon tablosu, arama. Cüzdan bağlamadan gezilebilir |
| **Koleksiyon** | Token'lardan oluşan banner, avatar, açıklama, floor / hacim / adet / listelenme oranı, mint kutusu (adet seçici, ilerleme çubuğu, açılış-kapanış), Items ve Activity sekmeleri. Items'ta trait filtreleri (her trait'in kaç token'da olduğu), "sadece satılık", token no arama, fiyata ve nadirliğe göre sıralama, kartın üstünde hızlı "Buy now" |
| **Item** | Büyük görsel (zincirde üretilen SVG), sahibi olan PQ hesap, fiyat, trait'ler ve her birinin çıkma şansı, item geçmişi. Sahibiyse: listele, ilanı iptal et, başka PQ hesaba gönder, cüzdana çıkar (unvault) |
| **Create** | Koleksiyon stüdyosu (aşağıda) |
| **Vault** | PQ hesabı aç / kilidi aç, Collected, Created, Listings, Activity, bakiye (yatır / çek), güvenlik (anahtar döndürme, cüzdan değiştirme, kurtarma) |

### Create: ilk günden kendi drop'un

1. **Detaylar:** isim, sembol, açıklama, arz, fiyat, cüzdan başı limit, royalty (en fazla %10), açılış ve kapanış zamanı. Mod seçimi:
   - **Zincir üstü piksel trait'ler** (varsayılan): sanat ve metadata tamamen kontratta.
   - **Barındırılan metadata:** sanatı ve JSON'ları IPFS'te hazır olanlar için `ipfs://CID/`.
2. **Trait'ler:** katmanlar alttan üste sıralanır (Background, Body, Hat...). Her katmana:
   - PNG yükle (çoklu seçim veya sürükle-bırak; 32x32 ya da herhangi bir boyut, her hücreden bir piksel örneklenir),
   - ya da yerleşik **piksel editörüyle** çiz: kalem, silgi, kova, damlalık, ayna modu, geri al, renk seçici ve koleksiyon paleti. Editör, diğer katmanları soluk olarak altta ve üstte gösterir; şapka tam kafaya oturacak şekilde çizilir.
   - "None" (boş) trait ekle, kopyala, sil, adlandır, ağırlık ver (her trait'in yüzdesi anında görünür).
   - Renk sayısı 255'i aşarsa "Reduce colours" en yakın renkleri birleştirir.
3. **Önizleme ve yayın:** ağırlıklara göre 12 rastgele mint önizlemesi, kontrol listesi (isim kuralları, limitler, boş katman, renk sınırı), tahmini işlem sayısı. **Launch** sırasıyla koleksiyonu oluşturur, paleti, katmanları ve trait'leri parti parti yükler ve mühürler. Herhangi bir adımda kesilirse zincirdeki durumu okuyup kaldığı yerden devam eder.

Taslak tarayıcıda otomatik kaydedilir; JSON olarak dışa/içe aktarılabilir.

## PQ kasa nasıl çalışıyor

- **PQ hesap:** Kullanıcı bir hesap açar. Tarayıcı 1.024 tek kullanımlık anahtardan oluşan bir LMS ağacı üretir (`LMS_SHA256_M32_H10` + `LMOTS_SHA256_N32_W4`). Ana sır parolayla şifrelenip (PBKDF2 600.000 tur + AES-256-GCM) tarayıcıda tutulur. Ayrı bir **kurtarma sırrı** bir kez gösterilir; kullanıcı kâğıda yazar.
- **Hibrit kural (beta):** Her işlem hem geçerli bir LMS imzası hem de hesaba bağlı cüzdandan gönderilmiş olmayı ister. ECDSA tek başına kasadan varlık çıkaramaz; kırılmış bir cüzdan anahtarı ise hesabın işlemlerini engelleyebilir, çıkış yolu kurtarmadır. Doğrulayıcıda bir hata çıksa bile `execute` yolunda cüzdan olmadan fon hareket etmez. Kurtarma tek faktörlüdür (yalnızca kurtarma anahtarı); kurtarma anahtarı `ROTATE_RECOVERY` ile değiştirilebilir.
- **Tek kullanımlık anahtarlar:** Her imza bir yaprak harcar; kontrat `nextLeaf` tutar, geriye dönüşe izin vermez. İmza doğrulandığı anda yaprak harcanır, işlem sonra başarısız olsa bile. 1.000'e yaklaşınca arayüz uyarır, anahtar döndürülür (yeni ağaç).
- **İmzalanan mesaj** zincir kimliği, kasa adresi, hesap, anahtar dönemi, yaprak, işlem ve son geçerlilik zamanını bağlar; başka zincirde, başka hesapta, başka işlemde ya da süresi geçtikten sonra kullanılamaz.
- **Kurtarma:** Cüzdan kaybolsa da kurtarma anahtarıyla yeni cüzdan ve yeni ana anahtar atanır. Bekleme süresi (varsayılan 3 gün) boyunca ana anahtar kurtarmayı iptal edebilir. Kurtarma bittiğinde eski ilanların hepsi geçersiz olur.
- **Kasada admin yok:** owner, upgrade, pause, rescue fonksiyonu yok. Ücretler ve tavanlar kurulumda sabitlenir. Fabrikadaki admin (ECDSA cüzdan) yalnızca launch kapısını yönetir ve fonlara dokunamaz.

## Launchpad: zincir üstü trait'ler

- Tuval 32x32, palet en fazla 255 renk, koleksiyon başına en fazla 16 katman ve katman başına 64 trait.
- Her katman RLE olarak kodlanır ve SSTORE2 ile kontrat koduna yazılır. Bozuk katman, olmayan renk ya da JSON'u bozabilecek isimler (tırnak, ters bölü, kontrol karakteri) kontrat tarafından reddedilir.
- `seal()` sonrası hiçbir şey değişemez; mint ancak mühürden sonra açılır.
- Her token'ın tohumu mint anında sabitlenir; trait'ler ağırlıklı olarak bu tohumdan seçilir.
- `tokenURI` ve `imageOf` görseli zincirde SVG olarak üretir (`QwaddleRenderer`). En kötü durum (16 tamamen gürültülü katman, 255 renk) yaklaşık 5,5 milyon gaz tutar; bu bir view çağrısı ve RPC sınırlarının çok altında.
- Mint edilen NFT doğrudan alıcının PQ hesabına yazılır. Mint geliri kasada tutulmaz (kontratlar denetlenmedi): platform payı (%2,5) protokol cüzdanına, kalanı koleksiyonun ödeme cüzdanına (varsayılan: yaratıcının cüzdanı, Genesis için sahibin cüzdanı) aynı işlemde doğrudan gider.

## Marketplace

- İlan, iptal, transfer ve unvault PQ imzalı; satın alma tek işlem.
- Satış: platform ücreti (varsayılan %1) protokol cüzdanına, royalty koleksiyonun ödeme cüzdanına aynı işlemde doğrudan gider; kalan tutar satıcının PQ bakiyesine yazılır. Ödeme cüzdanı ETH'yi reddederse o pay satıcıya yazılır, satış engellenemez.
- Activity akışı kasanın olaylarından okunur: mint, ilan, satış, transfer, unvault.
- Kasadan çıkan NFT normal bir ERC-721 olur ve `everLeft` işareti kalıcıdır. Arayüz, hiç kasadan çıkmamış token'larda "PQ-only history" rozetini gösterir.

## Qwaddle Genesis

İlk koleksiyon, hazine hesabı tarafından herkesin kullandığı aynı launchpad ile çıkarılır. 10 katman, 104 elle çizilmiş trait: Antarktika penguen türleri, kutup istasyonu ekipmanı ve projeye göndermeler (Merkle Tattoo, Hash Chain, Qubit Halo, Frost Crown...). Ayrıntı: [`../brand/genesis/README.md`](../brand/genesis/README.md).

![Genesis](../brand/genesis/previews/grid-64.png)

## Ne PQ, ne klasik

| Bileşen | Durum |
|---|---|
| Kasadaki NFT'ler, PQ bakiyeler (yatırılan ETH, satıcı payı) | PQ (beta'da PQ **ve** cüzdan) |
| Mint geliri, royalty, platform ücretleri (kasada tutulmaz, normal cüzdanlara gider) | Klasik |
| Anahtar döndürme, kurtarma | PQ |
| Zincir üstündeki sanat ve metadata (trait modu) | Değiştirilemez, kimsenin anahtarı yok |
| Kullanıcının normal cüzdanı, kasaya giren ödemeler | Klasik |
| Kasadan çıkmış NFT ve çekilmiş ETH | Klasik |
| Robinhood Chain sequencer'ı ve köprüsü | Klasik, bizim kontrolümüzde değil |
| Web arayüzünün dağıtımı (DNS, TLS, npm paketleri) | Klasik |

Bu yüzden iletişimde "quantum-proof", "tamamen kuantuma dayanıklı", "ilk", "audited" demiyoruz.

## Güvenlik ve bilinen sınırlar

- Kod **denetlenmedi**. Mainnet öncesinde bağımsız denetim gerekiyor.
- Beta tavanları: hesap başına 5 ETH, toplam 100 ETH (kurulumda değiştirilebilir, sonra sabit). Tavanlar yalnızca ETH yatırmaya uygulanır; satıcı payları tavana takılmaz, böylece biri TVL'yi doldurarak satışları durduramaz.
- Fabrika admini bir ECDSA cüzdandır; kuantum saldırgan bu rolü ele geçirip launch kapısını açabilir. Kasadaki fonlara dokunamaz; protokol ödeme cüzdanını yalnızca 48 saatlik açık zaman kilidiyle değiştirebilir; "resmi" işaretini yalnızca hesap #1 adına (o hesabın cosigner'ı olarak) oluşturduğu koleksiyonlara verebilir.
- **Trait seçimi:** commit-reveal kullanılıyor. Mint bir taahhüt kaydeder; trait'ler mint'ten sonraki bloğun hash'iyle belirlenir, yani mint eden işlem kendi çekilişini göremez ve buna göre geri dönemez. Blok hash'ini zincirin sequencer'ı üretir; sequencer'ın hash'i öğütmeyeceğine güvenilir.
- Anahtar dosyası tarayıcıda. Yedek indirilmeli; kurtarma kodu kaybolursa ve cüzdan da kaybolursa hesap kurtarılamaz.
- Barındırılan metadata modundaki görseller yalnızca `ipfs://`, `https://` ve `data:image` olarak gösterilir; script çalıştırılmaz.
- Arayüz Content-Security-Policy ile yayınlanmalı (bkz. `app/vite.config.ts`).

## Mimari

```
packages/pq-signer   LMS imzalayıcı/doğrulayıcı (TypeScript), anahtar türetme, digest, çevrimdışı keygen
contracts/           LMSVerifier, QwaddleVault, QwaddleFactory, QwaddleCollection, QwaddleRenderer, PixelLayers
app/                 Vite + React + viem. PQ imzalama Web Worker içinde
brand/               Logo, banner, animasyonlar, Genesis trait'leri, maskot
docs/                Araştırma, tasarım, MVP spesifikasyonu, ekip bilgilendirmesi
```

Kontrat boyutları 24 KB sınırının altında (Factory ~21,5 KB, Vault ~20 KB, Collection ~16 KB, Renderer ~3,3 KB). Test kapsamı: RFC 8554 resmi vektörleri (TS ve Solidity), TS ↔ Solidity diferansiyel testler, kasa kuralları (cosigner, yaprak tekrarı, PoP, tavanlar, reentrancy, satış muhasebesi, anahtar döndürme, kurtarma) ve trait modu (yetki, mühür, bozuk katman, JSON güvenliği, ağırlıklı dağılım, en kötü durum render gazı). Arayüz uçtan uca tarayıcı testiyle denendi: hesap açma, mint, ilan, ikinci hesaptan satın alma, stüdyoda PNG yükleme + çizim + yayın + mint.

## Çalıştırma

```bash
npm install
npm test                                  # imzalayıcı + kontratlar

npm run node -w contracts                 # 1. terminal
npm run build -w packages/pq-signer
npm run deploy:local -w contracts         # kasa + fabrika + Genesis (trait'ler yüklenip mühürlenir)
npm run dev -w app                        # http://localhost:5173
```

Cüzdana `http://127.0.0.1:8545` (chain id 31337) ağını ve bir Hardhat test hesabını ekleyin. Arayüz cüzdansız da gezilebilir (`VITE_CHAIN_ID`, `VITE_RPC_URL`).

## Yol haritası

1. **Testnet:** Robinhood Chain testnet dağıtımı, Genesis mint'i, topluluk geri bildirimi, ilk dış yaratıcılar.
2. **Sağlamlaştırma:** bağımsız denetim, trait çekilişi için commit-reveal, teklif (offer) ve koleksiyon teklifleri, daha iyi indeksleme.
3. **Mainnet:** tavanlar korunarak açılış.
4. **Sonrası:** başka EVM zincirleri (aynı kontratlar, zincire bağlı imzalar), SLH-DSA seçeneği, cüzdansız PQ hesap (ECDSA'sız mod) değerlendirmesi.

## Marka

Logo "Ice Hole": Qelvin buzdaki yuvarlak delikten çıkıyor, deliğin kenarı Q'nun halkası, mor atkısı Q'nun kuyruğu. X profil seti ve bio: [`../brand/x-profil.md`](../brand/x-profil.md). İlk iki X postu ve animasyonları: [`../brand/x-posts.md`](../brand/x-posts.md).
