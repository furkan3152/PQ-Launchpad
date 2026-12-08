# Partner koleksiyonları (testnet)

Qwaddle'dan bağımsız, hayali iki yaratıcının testnet'teki ücretsiz koleksiyonları. Herkesin kullandığı launchpad ile, zincir üstü trait modunda çıkarılırlar; Qwaddle'ın resmi koleksiyonu değildirler.

| | Frostbite Crabs (FCRAB) | Aurora Seals (ASEAL) |
|---|---|---|
| Arz | 555 | 444 |
| Fiyat | 0 (free mint) | 0 (free mint) |
| Cüzdan başı | 5 | 5 |
| Royalty | %5 | %5 |
| Katmanlar | Background, Shell, Markings, Mouth, Eyes, Claws, Topper | Sky, Ground, Fur, Eyes, Snout, Headwear, Cozy |
| Trait | 71 | 64 |
| Palet | 158 renk | 173 renk |

![Frostbite Crabs](frostbite-crabs-preview.png)
![Aurora Seals](aurora-seals-preview.png)

## Dosyalar

| Dosya | İçerik |
|---|---|
| `frostbite-crabs.json`, `aurora-seals.json` | Zincire yüklenen veri, `brand/genesis/traits.json` ile birebir aynı format (palet + RLE katmanlar, ad, ağırlık) |
| `*-draft.json` | Aynı koleksiyon Studio taslağı olarak: Create ekranında "Import draft" ile açılır, ayarlar dolu gelir |
| `config.json` | Arz, fiyat, cüzdan limiti, royalty |
| `gen.py` | Üretici: JSON, taslak ve önizlemeleri yazar, sonra kontrat sınırlarını kontrol eder |
| `crabs.py`, `seals.py` | Çizimler |
| `*-preview.png` | 16 rastgele token, 8x |

`python3 brand/partners/gen.py` her şeyi yeniden üretir (çıktı deterministik). Bir sınır aşılırsa sıfırdan farklı kodla çıkar.

## Çıkarırken

- Ev hesabı (vault hesabı 1) dışında bir yaratıcı hesabından oluşturulmalı: böylece "official" işaretlenmez ve reserve alamaz (kontrat zaten sadece hesap 1'e izin verir).
- `baseURI` boş bırakılır (zincir üstü mod), sonra palet, kategoriler ve trait'ler yüklenir ve `seal()` çağrılır. Studio taslağı bu adımları kendisi yapar.
