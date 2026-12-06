# Qwaddle X profil seti

Profil fotoğrafı, kapak, isim, bio ve yükleme adımları. Görseller kodla çizilir: `bash brand/src/build_all.sh`.

## 1. Logo: "Ice Hole"

![Qwaddle logosu](logo/qwaddle-mark-512.png)

Qelvin deniz buzuna açılmış yuvarlak bir delikten başını çıkarıyor. Deliğin kar kenarı Q harfinin halkası, sağ alta, buzun kenarına kadar uzanan mor atkısı da Q'nun kuyruğu. Yani logo hem bir Q, hem de Antarktika'dan bir an.

Neden bu?
- Yazı yok, tek bakışta okunuyor. 32 px'te bile halka + penguen + mor kuyruk seçiliyor.
- Kasa fikri sessizce içinde: Qelvin bir şeyin içinden, korunan bir yerden çıkıyor.
- Uygulamadaki NFT'ler, banner ve animasyonlar aynı palet ve aynı penguenlerle çizildi; logo ile koleksiyon birbirinden kopuk durmuyor.

| Dosya | Kullanım |
|---|---|
| `logo/qwaddle-mark-native.png` | 38x38 kaynak piksel hâli, şeffaf |
| `logo/qwaddle-mark-64.png` … `-1024.png` | Kare, şeffaf, ortalı |
| `logo/qwaddle-lockup-4x.png`, `-8x.png` | Logo + QWADDLE yazısı (kar blok harfler, Q'nun kuyruğu yine atkı) |
| `logo/qwaddle-wordmark-4x.png` | Yalnızca yazı |
| `logo/favicon-16.png`, `favicon-32.png` | Sekme ikonu |
| `logo/x-avatar-400.png` | X profil fotoğrafı |
| `logo/x-banner-1500x500.png` | X kapak görseli |

Kurallar: yalnızca tam sayı katlarla ve nearest-neighbor büyütün; renkleri, gölgeyi, oranı değiştirmeyin; logonun yanına "audited", "quantum-proof", "unhackable" yazmayın. Önceki "Vault Crest" taslağı `proposals/vault-crest/` altında arşivde.

![Lockup](logo/qwaddle-lockup-4x.png)

## 2. Kapak (banner)

![X kapak görseli](logo/x-banner-1500x500.png)

Yazı yok. Aurora altında bir buz sahanlığı, arkada sivri dağlar ve açık su, suda iki buzdağı. Ortada Qelvin buzdaki delikten çıkıyor, yanında mor bayrak. Çevresinde Genesis koleksiyonundan beş penguen duruyor, her biri farklı trait'lerle (bere, bandana, kulaklık, fener, kakao...). Bunlar zincire yüklenen trait katmanlarının aynısıyla çizildi; kapaktaki her penguen gerçekten mint edilebilecek bir kombinasyon.

Sol alt köşe (profil fotoğrafının oturduğu yer) boş bırakıldı, ana sahne ortada ve sağda. 300x100 native, x5.

## 3. Profil fotoğrafı

![Profil fotoğrafı](logo/x-avatar-400.png)

Gece mavisi zemin, birkaç kar tanesi, ortada Ice Hole logosu. Atkının ucu buzun kenarında biter, hiçbir parça dairenin dışına taşmaz; logo daire kırpmaya göre ortalıdır; 48 px önizleme: `logo/x-avatar-preview-48.png`.

## 4. Profil bilgileri

**Görünen ad:** `Qwaddle` (alternatif: `Qwaddle | PQ NFT market`)

**Handle fikirleri** (müsaitlik kontrol edilmedi): `@qwaddle`, `@qwaddle_xyz`, `@qwaddlenft`, `@qelvin_qwaddle`

**Bio (seçilen, 138 karakter):**

> Launch, mint and trade pixel NFTs on Robinhood Chain. Every NFT waits in a post-quantum vault, guarded by Qelvin. Testnet beta, unaudited.

Türkçesi: Robinhood Chain'de piksel NFT'ler çıkar, mint et, al sat. Her NFT, Qelvin'in koruduğu post-kuantum bir kasada bekler. Testnet beta, denetlenmemiş.

**Alternatif (kısa, 88 karakter):**

> Pixel NFT launchpad + marketplace. Your NFTs live in a post-quantum vault. Testnet beta.

**Alternatif (oyunbaz, 137 karakter):**

> gm from 0 Kelvin. Make a drop with your own pixel traits, mint it, trade it. Vault moves need a hash-based LMS signature. Unaudited beta.

Karakter sayıları boşluk dahil. Bio'ya link koymayın, "Website" alanını kullanın.

**Konum:** `Antarctica, 0 K` · **Web sitesi:** uygulamanın adresi (yoksa GitHub).

**Sabitlenecek post:** [`x-posts.md`](x-posts.md) içindeki Post 1 (colony animasyonu).

## 5. Yükleme

1. Profil → **Edit profile** → profil fotoğrafı → `logo/x-avatar-400.png`. Yakınlaştırmadan **Apply**.
2. Kapak → `logo/x-banner-1500x500.png`. Yakınlaştırmayı en düşükte bırakın, kaydırmayın.
3. Kaydedip telefonda ve masaüstünde kontrol edin: Qelvin ve delik profil fotoğrafının altında kalmamalı.

PNG olarak yükleyin; JPG'ye çevirmek pikselleri bulandırır.

## 6. Alt metinler (EN)

- **Logo:** "Pixel art logo: a navy-and-white penguin with an ice-crystal crest pokes out of a round hole in the sea ice. The snowy rim of the hole forms the letter Q and his purple scarf trails out as the tail of the Q."
- **Kapak:** "Pixel art banner: a green and violet aurora over snowy mountains and dark water. On the ice, a penguin pops out of an ice-fishing hole next to a small purple flag, surrounded by five penguins wearing beanies, scarves, headphones and goggles."
