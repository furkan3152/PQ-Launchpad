# Qwaddle Genesis

Qelvin'in geniş ailesi: 32x32 piksel Antarktika penguenleri. Hazine hesabı tarafından, herkesin kullanabildiği aynı launchpad ile çıkarılan ilk koleksiyon. Görseller ve metadata tamamen zincirde.

![64 rastgele Genesis](previews/grid-64.png)

## Trait'ler

10 katman, 104 trait, 47 renklik tek palet. Katmanlar alttan üste çizilir:

| Katman | Trait sayısı | Örnekler (en nadir sonda) |
|---|---|---|
| Background | 11 | Aurora Night, Polar Dawn, Blizzard, Ice Cave, Under the Ice, Inside the Vault, **Absolute Zero** |
| Body | 10 | Emperor, Adelie, Chinstrap, Gentoo, Rockhopper, Little Blue, Glacier, Obsidian, **Aurora**, **Starlit** |
| Belly | 10 | Plain, Freckles, Snowflake, Heart, Hash Mark, **Merkle Tattoo**, **Glow Core** |
| Feet | 10 | Orange, Pink, Snow Boots, Red Wellies, Ice Skates, Swim Fins, **Golden** |
| Neck | 9 | None, Quantum Scarf, Ice Scarf, Bow Tie, Fur Collar, **Hash Chain** |
| Charm | 9 | None, Qubit Amulet, Vault Key, Ice Gem, Compass, **Medal of Waddle** |
| Eyes | 11 | Bright, Happy, Sleepy, Side Eye, Wink, Night Shades, Monocle, **Qubit Glow** |
| Beak | 9 | Classic, Ink, Coral, Laughing, Frost Moustache, **Golden** |
| Headwear | 13 | None, Knit Beanie, Snow Pile, Ushanka, Headphones, Headlamp, Fish Hat, **Qubit Halo**, **Frost Crown** |
| Held Item | 12 | None, Fish, Snowball, Hot Cocoa, Ice Axe, Lantern, Qubit Balloon, Snow Globe, Mini Vault, **Merkle Kite** |

Ağırlıklar (1-10.000) her trait'in çıkma şansını belirler; en nadir trait Frost Crown (%0,3). Tam liste ve şanslar: `previews/rarity-sheet.png`.

Tema tutarlı: Antarktika türleri (imparator, adelie, chinstrap, gentoo, rockhopper, küçük mavi), kutup istasyonu ekipmanı ve projenin kendisinden göndermeler (Merkle, hash, qubit, vault). Hepsi aynı gövde iskeletine oturacak şekilde çizildi; şapkalar, atkılar ve eldeki eşyalar her vücut tipinde düzgün duruyor.

## Dosyalar

| Dosya | İçerik |
|---|---|
| `traits.json` | Zincire yüklenen veri: palet + her trait'in RLE katmanı, adı, ağırlığı |
| `layers/<katman>/<trait>.png` | Aynı katmanlar şeffaf 32x32 PNG olarak (Create ekranına doğrudan yüklenebilir) |
| `genesis.py` | Okuma ve birleştirme yardımcıları (banner/animasyonlar bunu kullanır) |
| `make_genesis.py` | Tüm trait'leri çizen betik |
| `verify_genesis.py` | Format kontrolü |
| `previews/` | 64'lük ızgara, nadirlik tablosu, vitrin görselleri |

## Zincirdeki format

32x32 tuval, en fazla 255 renk. Her katman (adet 1-255, renk indeksi) bayt çiftlerinden oluşan RLE; 0 indeksi şeffaf. Katmanlar SSTORE2 ile kontrat koduna yazılır, `seal()` sonrası değiştirilemez. Her token'ın trait'leri mint anında sabitlenen bir tohumdan ağırlıklı olarak seçilir; SVG'yi `QwaddleRenderer` zincir üstünde üretir.

Yerel dağıtımda `contracts/scripts/deploy.ts` bu koleksiyonu otomatik oluşturur, trait'leri yükler ve mühürler. Testnet'te `DEPLOY_GENESIS=1` ile aynı şey yapılır.
