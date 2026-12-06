# Qwaddle marka varlıkları

Hepsi piksel sanatı ve hepsi kodla çiziliyor (Python + Pillow, video için ffmpeg). Harici görsel ya da font yok.

```bash
bash brand/src/build_all.sh
```

## Klasörler

| Klasör | İçerik |
|---|---|
| `genesis/` | Qwaddle Genesis koleksiyonu: `traits.json` (zincire yüklenen veri), trait katmanları, önizlemeler. Ayrıntı: [`genesis/README.md`](genesis/README.md) |
| `logo/` | Ice Hole logosu, lockup, favicon, X profil fotoğrafı ve kapak |
| `animations/` | X animasyonları (MP4 + GIF + önizleme) |
| `mascot/` | Qelvin sprite'ları ve pozları ([`mascot/README.md`](mascot/README.md)) |
| `proposals/` | Seçilmeyen logo taslakları (Vault Crest dahil) |
| `src/` | Çizim betikleri |

## Betikler

| Betik | Ne yazar |
|---|---|
| `genesis/make_genesis.py` | `genesis/traits.json` ve `genesis/layers/*` |
| `genesis/previews.py` | `genesis/previews/*` |
| `genesis/verify_genesis.py` | Her RLE katmanının 1024 piksele oturduğunu ve PNG'lerle birebir aynı olduğunu kontrol eder |
| `src/make_logo_icehole.py` | `logo/` (logo, lockup, favicon, X avatar) |
| `src/make_antarctica.py` | `logo/x-banner-1500x500.png`, `animations/colony.*`, `animations/build.*` |
| `src/make_hello.py`, `src/make_tech.py` | İlk animasyon seti |

Banner ve animasyonlardaki penguenler `genesis/genesis.py` ile Genesis trait'lerinden üretiliyor; logo, X görselleri ve koleksiyon aynı paleti ve aynı karakterleri paylaşıyor.

## Animasyonlar

| Dosya | İçerik | Boyut |
|---|---|---|
| `colony.*` | Buz deliğinden Genesis penguenleri çıkıyor, en son Qelvin | 160x90 native, 1280x720, 10,6 sn |
| `build.*` | Bir koleksiyon 10 katmanda kuruluyor, mühürleniyor, mint ediliyor | 160x90 native, 1280x720, 11,8 sn |
| `hello.*` | Qelvin tanışma | 1024x576, 11 sn |
| `tech.*` | ECDSA tek başına kasayı açamıyor; LMS + cüzdan açıyor | 1024x576, 15 sn |

MP4'ler H.264, yuv420p, 30 fps, faststart. GIF'ler 4x ölçekte ve sabit paletle (her biri 2 MB civarı).

Paylaşım metinleri: [`x-posts.md`](x-posts.md). Profil seti ve bio: [`x-profil.md`](x-profil.md).
