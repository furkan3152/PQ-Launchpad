# Qwaddle — X profil seti

Profil fotoğrafı, kapak görseli, isim, bio ve yükleme adımları. Bütün görseller `src/make_identity.py` ile kodla çizilir (`bash brand/src/build_all.sh`).

---

## 1. Logo: "Vault Crest"

![Qwaddle Vault Crest logosu](logo/qwaddle-mark-512.png)

**Ne anlatıyor?**

- **Altıgen buz kasası.** Düz üstlü altıgen hem hash örgüsüne (hash lattice) hem de Qelvin'in "shield" pozunda tuttuğu altıgen kalkana gönderme yapar. Çerçeve, wordmark'taki buz renk rampasıyla (açık camgöbeği, buz mavisi, orta mavi) sol üstten ışık alan 3 basamaklı bir pah (bevel) olarak çizildi; dışta ve içte koyu lacivert kontur var.
- **Qelvin kasanın penceresinde.** Büyük gözler, turuncu gaga, mor yanaklar, öne doğru hafif sarkan mor atkı ve sağ tarafta küçük bir düğüm. Göğsündeki camgöbeği Bloch küresi amuleti kubiti temsil eder.
- **Buz kristali tacı çerçeveyi delip geçer.** Siluet "taçlı bir altıgen" olur; 32 px'te bile sıradan yuvarlak bir PFP'den ayrılır.
- **Alt kenarda kilit kadranı.** Çelik grisi, yuvarlak bir kadran ve ortasında parlayan camgöbeği anahtar deliği. Logo "çerçeveli portre" değil, **kasa** olarak okunur: içerideki varlıklar ancak hash tabanlı imzayla (LMS) açılır.
- İç zemin iki düz ton: başın arkası buz mavisi, gövdenin arkası orta mavi. Böylece lacivert baş ve beyaz gövde küçük boyutta da net ayrılır.

Ana konsept **Vault Crest**. Kapakta kullanılan iki fikir öbür taslaklardan geldi: **Q Porthole** taslağından harcanmış/canlı LMS anahtarlarını gösteren hash zinciri, **Aurora Market** taslağından kasa kapısının yuvarlak kadranı ve sakin aurora şeridi.

### Dosyalar

| Dosya | Kullanım |
|---|---|
| `logo/qwaddle-mark-native.png` | 44x47 native, şeffaf (kaynak piksel hâli) |
| `logo/qwaddle-mark-64.png` … `-1024.png` | Kare, şeffaf, ortalanmış (64 / 128 / 256 / 512 / 1024) |
| `logo/qwaddle-lockup-horizontal-4x.png` | Logo + QWADDLE wordmark, yatay, şeffaf |
| `logo/favicon-16.png`, `logo/favicon-32.png` | Sekme ikonu; küçük boyut için ayrı sadeleştirilmiş çizim |
| `logo/x-avatar-400.png` | X profil fotoğrafı |
| `logo/x-banner-1500x500.png` | X kapak görseli |

![Yatay lockup](logo/qwaddle-lockup-horizontal-4x.png)

### Kullanım kuralları

- **Minimum boyut:** Ana logo en az **64 px** (native x1 tuval). Daha küçük yerlerde (sekme ikonu, 16–32 px) yalnızca `favicon-16/32.png` kullanılır.
- **Boşluk:** Logonun çevresinde en az **taç yüksekliği kadar** (logo yüksekliğinin ~1/6'sı) boş alan bırakın. Lockup'ta wordmark ile logo arasındaki mesafe sabittir; ayrı ayrı yerleştirmeyin.
- **Büyütme:** Sadece tam sayı katlarla ve nearest-neighbor. Bulanık (bilinear/bicubic) büyütme yok.
- **Arka plan:** En iyi koyu lacivert/gece gökyüzü üstünde durur. Açık zeminde de okunur (koyu kontur sayesinde), ama düz kırmızı, altın veya desenli fotoğrafların üstüne koymayın.

**Yapın**
- Şeffaf PNG'leri kullanın, logoyu ortalı ve tek başına gösterin.
- Avatarda hazır `x-avatar-400.png`'yi kullanın (daire kırpmaya göre ayarlı).

**Yapmayın**
- Renkleri değiştirmeyin, gölge/parıltı/gradyan eklemeyin.
- Döndürmeyin, eğmeyin, oranını bozmayın; tacı veya kilit kadranını kırpmayın.
- Altıgenin içine Qelvin dışında bir karakter veya metin koymayın.
- Logonun yanına "audited", "quantum-proof", "unhackable" gibi ifadeler yazmayın.

---

## 2. Kapak görseli (banner)

![X kapak görseli](logo/x-banner-1500x500.png)

**Ne anlatıyor?** (soldan sağa)

- **Sol üst:** Sakin bir aurora şeridi ve hash örgüsü. Profil fotoğrafının üstündeki boşluğu doldurur, kalabalık yapmaz.
- **Logo (x8):** Vault Crest, mor bir ışıma ve ondan dışa doğru sönen bal peteği "hash lattice" içinde. Örgü üzerinde birkaç yanan hash düğümü var.
- **Metin bloğu:** QWADDLE wordmark; kalın beyaz başlık **NFT LAUNCHPAD + MARKETPLACE**; camgöbeği **POST-QUANTUM VAULT**; uygulamadaki butonlar gibi çizilmiş iki etiket: **NIST SP 800-208 LMS** (camgöbeği) ve **TESTNET BETA** (mor).
- **Alt şerit: LMS hash zinciri.** Sağdaki gri bloklar harcanmış tek kullanımlık anahtarlar, mavi bloklar henüz kullanılmamış anahtarlar, kasanın yanındaki parlayan blok sıradaki imza. LMS'in "her anahtar bir kez" mantığını kelimesiz anlatır.

**Güvenli alan:** Bütün önemli içerik y 60–440 bandında. Sol alttaki profil fotoğrafı alanı (yaklaşık x 20–330, y 330–500) ve üst/alt ~60 px kırpılabilir bantlarda yalnızca arka plan var. Telefonda (~600 px genişlik) wordmark, başlık ve etiketler okunur kalır.

---

## 3. Profil fotoğrafı (avatar)

![X profil fotoğrafı](logo/x-avatar-400.png)

50x50 native çizim, x8 = 400x400. Logo, ortası morumsu, kenarlara doğru koyulaşan bir gece gökyüzü ışımasının üstünde ve daire kırpmaya göre ortalı. 48 px'te ve 32 px'te taçlı altıgen, beyaz yüz, turuncu gaga, mor atkı ve camgöbeği amulet/anahtar deliği hâlâ okunur.

---

## 4. Profil bilgileri

### Görünen ad (en fazla 50 karakter)

- **Önerilen:** `Qwaddle | PQ NFT vault` — **22 karakter**
- Alternatif: `Qwaddle | Qelvin` — 16 karakter

### Kullanıcı adı (handle) fikirleri

Hiçbirinin müsaitliği kontrol edilmedi; X'te tek tek deneyin.

- `@qwaddle`
- `@qwaddle_xyz`
- `@qwaddlevault`
- `@qwaddle_nft`
- `@qelvin_qwaddle` (maskot hesabı gibi okunur)

### Bio (en fazla 160 karakter)

**Seçilen bio — 158 karakter**

> Qelvin guards the Qwaddle vault. Mint + trade NFTs on Robinhood Chain; vault moves need a NIST SP 800-208 LMS signature + your wallet. Unaudited testnet beta.

Türkçesi: Qelvin, Qwaddle kasasını korur. Robinhood Chain'de NFT mint edin ve alıp satın; kasadan çıkış için NIST SP 800-208 LMS imzası + cüzdanınız gerekir. Denetlenmemiş testnet beta.

**Alternatif 1 — 157 karakter**

> gm from absolute zero. Qelvin guards the vault: mint + trade NFTs on Robinhood Chain, moves need an LMS signature (NIST SP 800-208) + wallet. Unaudited beta.

Türkçesi: Mutlak sıfırdan gm. Qelvin kasayı korur: Robinhood Chain'de NFT mint edin ve alıp satın; hareket için LMS imzası (NIST SP 800-208) + cüzdan gerekir. Denetlenmemiş beta.

**Alternatif 2 — 153 karakter**

> gm, I'm Qelvin. Every NFT you mint here sits in a post-quantum vault that only moves with a hash-based LMS signature + your wallet. Robinhood Chain beta.

Türkçesi: gm, ben Qelvin. Burada mint ettiğin her NFT, yalnızca hash tabanlı bir LMS imzası + cüzdanınla hareket eden post-kuantum bir kasada durur. Robinhood Chain beta.

Karakter sayıları boşluklar ve noktalama dahil, harfi harfine sayıldı. Üç bio da "LMS imzası + cüzdan" ikilisini söyler ve beta durumunu belirtir; seçilen bio ile Alternatif 1 ayrıca kodun denetlenmemiş olduğunu da söyler. Bio'ya link eklemeyin; link için "Website" alanını kullanın.

### Konum ve web sitesi alanları

- **Konum (Location):** `Robinhood Chain testnet` veya `Absolute zero (0 K)` (marka sesine uygun, eğlenceli seçenek).
- **Web sitesi:** Uygulamanın yayındaki adresi. Henüz yoksa GitHub reposu veya docs sayfası; hiçbiri yoksa boş bırakın.

### Sabitlenmiş (pinned) post

Başlangıçta [`x-posts.md`](x-posts.md) içindeki **Post 1 — "gm, I'm Qelvin"** sabitlenmeli (`animations/hello.mp4`, maskot ve marka tanıtımı). Teknik thread (**Post 2**) daha çok etkileşim alırsa 1–2 hafta sonra onunla değiştirilebilir.

---

## 5. Yükleme adımları

**Profil fotoğrafı**
1. X'te profil sayfası → **Edit profile** (Profili düzenle).
2. Profil fotoğrafındaki kamera simgesi → `brand/logo/x-avatar-400.png`.
3. Kırpma ekranında **yakınlaştırmayın**; görsel zaten daireye göre ortalı. **Apply** → **Save**.

**Kapak görseli**
1. **Edit profile** → kapak alanındaki kamera simgesi → `brand/logo/x-banner-1500x500.png`.
2. Kırpma ekranında yakınlaştırmayı en düşükte bırakın ve görseli kaydırmayın. **Apply** → **Save**.
3. Kaydettikten sonra profili hem telefonda hem masaüstünde açıp metnin ve logonun profil fotoğrafının altında kalmadığını kontrol edin.

Not: X, yüklenen görselleri yeniden sıkıştırır. Piksel sanatı PNG olduğu için kayıp az olur; JPG'ye çevirip yüklemeyin.

---

## 6. Alt metinler (EN)

X profil ve kapak görsellerine alt metin alanı sunmaz; aşağıdaki metinleri logo veya kapak görseli bir postta paylaşılırken "Description" alanında kullanın.

- **Logo / avatar:** "Pixel art logo: a round navy-and-white penguin, Qelvin, stands inside a hexagonal ice vault. His three-point ice-crystal crest breaks through the top of the frame, he wears a purple scarf and a glowing cyan qubit amulet, and a steel lock dial with a cyan keyhole sits on the bottom rim."
- **Kapak:** "Pixel art header on a night sky with a soft aurora and a honeycomb hash lattice. Left: the Qwaddle vault logo with Qelvin the penguin. Right: QWADDLE, 'NFT launchpad + marketplace', 'post-quantum vault', and two tags: 'NIST SP 800-208 LMS' and 'testnet beta'. Along the bottom runs a hash chain: grey spent one-time-key blocks, blue live blocks and a glowing head block next to the vault."
