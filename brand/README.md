# Qwaddle marka varlıkları

Tüm görseller piksel sanatıdır ve `src/` içindeki Python betikleriyle (logo ve X görselleri: `src/make_identity.py`) kodla çizilir (Pillow + ffmpeg). Harici görsel veya font yoktur; 5x7 piksel font ve QWADDLE yazı tipi de kodda tanımlıdır.

```
bash brand/src/build_all.sh
```

## İçerik

### `mascot/` — Qelvin
Ayrıntılar, palet ve kullanım kuralları: [`mascot/README.md`](mascot/README.md).

### `logo/`
| Dosya | Boyut | Not |
|---|---|---|
| `qwaddle-mark-native.png` | 44x47 native | Ana logo "Vault Crest": altıgen buz kasası, içinde Qelvin, alt kenarda kilit kadranı. Şeffaf |
| `qwaddle-mark-64/128/256/512/1024.png` | kare | Aynı logo, 64x64 şeffaf tuval üzerinde ortalanmış; x1/x2/x4/x8/x16 nearest-neighbor |
| `qwaddle-lockup-horizontal-4x.png` | 736x180 | Yatay lockup: logo + QWADDLE wordmark, şeffaf |
| `favicon-16.png`, `favicon-32.png` | 16x16, 32x32 | Logonun küçük boyut için ayrı çizilmiş hâli (16 native, 32 = x2) |
| `qwaddle-wordmark-1x/2x/4x/8x/16x.png` | 68x15 native | Şeffaf piksel wordmark |
| `qwaddle-lockup-4x.png`, `-8x.png` | | Qelvin (tam boy) + wordmark, şeffaf |
| `x-avatar-400.png` | 400x400 | X profil fotoğrafı: gece gökyüzü ışıması üstünde Vault Crest (50x50 native, x8). Daire kırpmaya göre ortalı |
| `x-banner-1500x500.png` | 1500x500 | X kapak görseli (375x125 native, x4): solda logo, sağda wordmark + metin, altta LMS hash zinciri. Sol alt köşe profil fotoğrafına bırakıldı |

X profil seti (bio, isim, yükleme adımları, kullanım kuralları): [`x-profil.md`](x-profil.md).

### `animations/`
| Dosya | Özellik |
|---|---|
| `hello.gif` / `hello.mp4` / `hello-poster.png` | Giriş: Qelvin aurora altında buzda yürür, el sallar, "GM, I'M QELVIN" der; balon patlar, Qelvin gökyüzüne bakar ve aurora piksellerini dökerek QWADDLE logosunu oluşturur; Qelvin zıplar ve "NFTS IN A PQ VAULT" der. 11 sn, döngü |
| `tech.gif` / `tech.mp4` / `tech-poster.png` | Teknik: NFT doğrudan kasaya mint edilir, kasa kilitlenir; cüzdanın ECDSA anahtarı tek başına buz kalkanında engellenip donar; Qelvin hash zincirini blok blok yakar ve bir LMS anahtarı oluşur; beta kuralı gereği LMS imzası ile bağlı cüzdan birlikte gelince kasa açılır ve NFT sahibine döner. Kapanış kartı okunacak kadar ekranda kalır. 15 sn, döngü |

- Native çözünürlük 128x72, x8 nearest-neighbor → **1024x576 (16:9)**.
- Kare hızı 10 fps (MP4'te her kare 3 kez tekrarlanarak 30 fps'e çıkarıldı; X yüklemesi için H.264, yuv420p, faststart).
- GIF'ler tek, sabit marka paletini kullanır (her biri ~1,5–3 MB; X sınırı 15 MB).
- Döngü geçişi koyu bir dither solmasıdır; dosyalar temiz bir sahneyle başlar (ilk kare = önizleme), solma kareleri sona alınmıştır, döngü yine kesintisizdir.

## Metinlerde dikkat

Görsellerde ve paylaşımlarda kullanılan anlatım:

- Kasadaki (vault) varlıklar yalnızca post-kuantum imzayla (NIST SP 800-208 LMS, hash tabanlı) hareket ettirilebilir.
- Zincir, normal cüzdanlar ve kasa dışındaki varlıklar klasik kalır.
- Beta'da her işlem LMS imzası **ve** bağlı cüzdanı birlikte ister; ECDSA tek başına hiçbir şey yapamaz.
- Kod denetlenmemiş beta sürümüdür.

Kullanılmayacak ifadeler: "ilk PQ launchpad", "quantum-proof", "tamamen kuantuma dayanıklı".

## Alt metin önerileri (X)

- **hello:** "Pixel art: a small navy-and-white penguin with an ice-crystal crest and a purple scarf waddles across snowy ice under an aurora, waves, and says 'gm, I'm Qelvin'. The aurora pours its pixels down into the QWADDLE logo, and the penguin says 'NFTs in a PQ vault'."
- **tech:** "Pixel art: an NFT gem is minted into an ice vault and an ice shield rises. A gold wallet key labelled ECDSA hits the shield alone and freezes. The penguin Qelvin lights up a chain of five hash blocks and a cyan LMS key forms; the LMS key and the thawed wallet key go in together and the vault opens. End card: post-quantum vault, NIST SP 800-208 LMS, unaudited beta."
