# Qelvin — Qwaddle maskotu

![Qelvin](qelvin-512.png)

## Kim?

**Qelvin**, mutlak sıfırdan (0 Kelvin) gelen küçük bir penguen. Adı *Q* (quantum) ile *Kelvin*'in birleşimi.

- Başında buz kristalinden bir taç (crest) var. Güneşte erimez, sadece aurora altında parlar.
- Boynunda mor bir atkı, atkıda da **Bloch küresi amuleti** asılı. Amulet, kubit durumunu gösteren camgöbeği bir küre. Qelvin onu "kasanın anahtarlığı" diye çağırır.
- Sakin, meraklı ve biraz inatçı. Hızlı yürüyemez (waddle), ama hiçbir adımı da atlamaz: hash zincirindeki her halkayı tek tek sayar.
- En sevdiği iş kasayı (vault) korumak. Klasik bir anahtar tek başına kapıyı açmaya çalışınca onu dondurur; kapıyı açan, hash tabanlı (LMS) imzadır.
- Selamlaşması her zaman aynı: **"gm, I'm Qelvin."**

Kısa bio (X / profil için):

> Qelvin — a tiny penguin from absolute zero. Guards the Qwaddle vault, counts every hash in the chain, and says gm to everyone.

## Dosyalar

| Dosya | Açıklama |
|---|---|
| `qelvin-32.png` | Orijinal 32x32 sprite, şeffaf arka plan |
| `qelvin-512-transparent.png`, `qelvin-1024-transparent.png` | Nearest-neighbor büyütme (x16, x32), şeffaf |
| `qelvin-512.png`, `qelvin-1024.png` | Aurora ve buz zeminli kart (128x128 native, x4 / x8) |
| `qelvin-card-128.png` | Kartın native hâli |
| `qelvin-sheet-32.png` | Sprite sheet, 8 kare x 32x32 (soldan sağa: idle, blink, wave, wave-2, happy, shield, walk-1, walk-2) |
| `qelvin-sheet-256.png` | Aynı sheet x8 |
| `qelvin-poses-sheet.png` | Etiketli poz tablosu (sunum için) |
| `poses/qelvin-<poz>-512.png` | Her poz ayrı ayrı, 512px, şeffaf |

## Palet

Tüm marka varlıkları bu sınırlı paleti kullanır (kaynak: `brand/src/qpix.py`).

| Kod | Hex | Kullanım |
|---|---|---|
| K | `#0a0e24` | Kontur, en koyu lacivert |
| N | `#1c2b5e` | Sırt (lacivert) |
| B | `#2d5aa8` | Sırt parlaması, orta mavi |
| b | `#6cb4ec` | Buz mavisi |
| w | `#cfe9fb` | Buz gölgesi |
| W | `#f5fbff` | Kar beyazı (göbek, yüz) |
| O | `#ff9a3c` | Gaga ve ayak (turuncu) |
| o | `#d4601a` | Koyu turuncu |
| P | `#9b5cff` | Kuantum moru (atkı) |
| p | `#5b2fc0` | Koyu mor |
| C | `#3ff0ff` | Kubit camgöbeği (parıltı) |
| c | `#b8fdff` | Açık camgöbeği |
| s0–s3 | `#070a1c` `#0e1438` `#1a1650` `#2a1d6b` | Gece gökyüzü bantları |
| a1–a3 | `#2bffb0` `#29c7ff` `#b06bff` | Aurora |
| Y / y | `#ffd24a` / `#b8891e` | Klasik (ECDSA) anahtar altını |
| G / g | `#8a93b8` / `#4b5378` | Çelik gri (pasif öğeler) |
| R | `#ff4d6d` | "Engellendi" kırmızısı |

## Kullanım kuralları

1. **Sadece nearest-neighbor büyütme.** Bilinear/bicubic büyütme pikselleri bulandırır. Büyütme katsayısı tam sayı olmalı (x2, x4, x8, x16...).
2. **Oranı bozma, döndürme, eğme.** Sprite'ı yatay aynalamak serbest; dikey çevirmek ve serbest açıyla döndürmek yasak.
3. **Renkleri değiştirme.** Yalnızca yukarıdaki palet. Atkı mor, amulet camgöbeği, gaga ve ayaklar turuncu kalır.
4. **Kontur kalır.** Koyu arka plan üzerinde de `K` konturu silinmez; açık arka planda en az 1 piksel boşluk bırakılır.
5. **Minimum boyut:** ekranda en az 64x64 px (x2).
6. **Abartılı iddia yok.** Qelvin'in yanında "kuantuma tamamen dayanıklı", "quantum-proof", "ilk PQ launchpad" gibi ifadeler kullanılmaz. Doğru anlatım: kasadaki (vault) varlıklar yalnızca post-kuantum (NIST SP 800-208 LMS, hash tabanlı) imzayla hareket ettirilebilir; zincir, normal cüzdanlar ve kasa dışındaki varlıklar klasik kalır; kod denetlenmemiş beta sürümüdür.
7. Qelvin; başka bir markanın, token'ın veya projenin maskotuymuş gibi gösterilmez, başka karakterlerle "crossover" yapılmaz.

## Yeniden üretme

```
cd brand/src
python3 make_mascot.py
```

Tüm sprite'lar kodla çizilir (`qpix.py` içindeki `_HALF` ızgarası ve poz fonksiyonları). Harici görsel veya font kullanılmaz.
