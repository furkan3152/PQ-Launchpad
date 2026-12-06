# Qwaddle Tasarım Sistemi — "Frost Glass" (final)

Durum: onaylanacak final yön · Tarih: 2026-12-06 · Kapsam: `app/` (React 19 + Vite)

Bu belge uygulanabilir tek kaynaktır. Görsel referans kazanan yön olan **Frost Glass** mockup'larıdır; diğer iki yönden (Pixel Pro, Aurora Light) alınan fikirler aşağıda "aşı" olarak işaretlendi. Mockup'lardaki tüm sayılar örnek veridir; üründe gerçek zincir verisi ya da iskelet (skeleton) gösterilir, asla uydurma sayı gösterilmez.

## 0. Görsel referanslar

| Sayfa | Referans (bu dosyaya göre göreli yol) | Pano |
| --- | --- | --- |
| Ana sayfa | `../brand/design/proposals/frost-glass/home.html` | `../brand/design/board-home.png` |
| Ana sayfa mobil | `../brand/design/proposals/frost-glass/home.html` (390px) | `../brand/design/board-mobile.png` |
| Koleksiyon | `../brand/design/proposals/frost-glass/collection.html` | `../brand/design/board-collection.png` |
| Item | `../brand/design/proposals/frost-glass/item.html` (`?as=owner`, `?modal=buy`) | `../brand/design/board-item.png`, `../brand/design/board-buy-modal.png` |
| Satışa koy modalı | `../brand/design/proposals/frost-glass/item-list-modal.html` | `../brand/design/board-list-modal.png` |
| Studio (kapalı) | `../brand/design/proposals/frost-glass/studio-gated.html` | `../brand/design/board-studio-gated.png` |
| Admin | `../brand/design/proposals/frost-glass/admin.html` | `../brand/design/board-admin.png` |
| Token/bileşen CSS'i | `../brand/design/proposals/frost-glass/frost.css` | — |

Aşı referansları: Studio illüstrasyonu ve admin kontrol listesi için `../brand/design/proposals/pixel-pro/studio-gated.png`, `../brand/design/proposals/pixel-pro/admin.png`; satın alma modalı ve "açılış öncesi" yan panel için `../brand/design/proposals/aurora-light/item-buy-modal.png`, `../brand/design/proposals/aurora-light/spec.md` §8.

## 1. İlkeler

1. **İçerik önde, arayüz sessiz.** Penguenler gürültülü piksel sanattır; çevresi koyu, tek vurgulu, 1px çizgili sakin yüzeylerdir. Çerçeve sanatla yarışıyorsa kaldırılır. Mevcut tasarımın kalın piksel kenarlıkları tamamen kalkar.
2. **Bir bakış, bir karar.** Her bölgede tek birincil eylem (buz mavisi): Mint, Buy now, List for sale, Review and sign. Karar sayıları (fiyat, floor, ilerleme) bloktaki en büyük metindir.
3. **Piksel bir baharattır.** Piksel yazı yalnızca marka anlarında: logo yazısı, büyük sayfa başlıkları, kicker etiketleri, rank çipleri, Official rozeti, adım numaraları. Gövde, buton, tablo, input daima Inter.
4. **Hareket durumu anlatır.** Animasyon geri bildirim, yükleme ve sayfa başına tek bir atmosfer anı (hero/banner aurora) içindir. Okuma alanlarında döngüsel hareket yok.
5. **Official tartışmasız.** Mor (scarf) yalnızca ev koleksiyonu (Qwaddle Genesis) ve admin içindir. Partner koleksiyonlar buz mavisi "verified" mühürü alır.
6. **Dürüst güven dili.** "first", "quantum-proof", "unhackable", "audited" asla yazılmaz. Davranış anlatılır: "Only your wallet plus your vault key can move them", "approved with a hash-based (LMS) signature".

## 2. Fontlar (self-host, CSP `font-src 'self'`)

```bash
npm i @fontsource-variable/inter @fontsource/pixelify-sans @fontsource/silkscreen @fontsource/jetbrains-mono
npm rm @fontsource/press-start-2p @fontsource/vt323
```

`main.tsx` içinde bir kez import edilir (yalnızca latin alt kümesi):

```ts
import "@fontsource-variable/inter/opsz.css";          // 100-900 + opsz ekseni (display için)
import "@fontsource/pixelify-sans/latin-600.css";
import "@fontsource/pixelify-sans/latin-700.css";
import "@fontsource/silkscreen/latin-400.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "@fontsource/jetbrains-mono/latin-500.css";
```

| Rol | Aile | Ağırlık | Nerede |
| --- | --- | --- | --- |
| UI + gövde, fiyat, istatistik | Inter (variable) | 400, 500, 600, 700 | Her şey; sayılarda `tabular-nums` |
| Başlık 24px+ | Inter Display (`opsz` 32) | 600, 700 | Bölüm başlıkları, modal/panel başlıkları |
| Marka başlığı (aşı: Pixel Pro) | Pixelify Sans | 600, 700 | Header'daki "Qwaddle" yazısı, ana sayfa hero başlığı, koleksiyon adı, Studio kapalı başlığı, boş durum başlıkları |
| Piksel etiket (aşı: Pixel Pro/Aurora) | Silkscreen | 400 | Kicker, Official rozeti, rank çipi, adım numarası. Daima büyük harf, 10–11px |
| Adres, hash, token id, onay ifadesi | JetBrains Mono | 400, 500 | `0x7a3…c91e`, `OPEN LAUNCHPAD` |

Neden değişti: Frost mockup'ında Press Start 2P 7–9px'te okunmuyor (header'daki wordmark "Q.WADDLE" gibi görünüyor). Silkscreen aynı piksel karakteri bu boyutta okunur tutar; Pixelify Sans büyük başlıklarda markayı taşır. Header'da metin yerine gerçek logo görseli `app/public/qwaddle-mark.png` (32px, `image-rendering: pixelated`) + Pixelify Sans 700 20px "Qwaddle" kullanılır.

## 3. Token bloğu (`app/src/styles.css` başına)

```css
:root {
  color-scheme: dark;

  /* yüzeyler: kutup gecesi */
  --bg-0: #060914;   /* sayfa */
  --bg-1: #0b1022;   /* gömük alan, footer */
  --bg-2: #10172e;   /* kart, panel */
  --bg-3: #172140;   /* yükseltilmiş: çip, seçili nav, görsel placeholder */
  --bg-4: #1e2a50;   /* aktif segment */
  --glass: rgba(16, 23, 46, 0.62);
  --glass-strong: rgba(11, 16, 34, 0.86);
  --scrim: rgba(3, 5, 12, 0.66);
  --line: rgba(160, 200, 255, 0.09);
  --line-2: rgba(160, 200, 255, 0.16);
  --line-3: rgba(160, 200, 255, 0.28);
  --panel-grad: linear-gradient(180deg, rgba(23,33,64,.55), rgba(16,23,46,.55));

  /* metin */
  --text: #eef4ff;     /* 18.0:1 bg-0 */
  --text-2: #a8b5d4;   /* 9.7:1 bg-0, 8.6:1 bg-2 */
  --text-3: #8592b5;   /* 6.4 bg-0, 5.7 bg-2, 5.1 bg-3, 4.5 bg-4 (Frost'taki #7a87aa bg-3'te 4.4 kalıyordu) */
  --text-inv: #051022; /* buz üstünde 11.3:1 */

  /* marka vurguları (logo paleti) */
  --ice: #8ccfff;   --ice-2: #5fb4f5;   --ice-3: #2d7fd0;   --ice-wash: rgba(140,207,255,.10);
  --scarf: #a57bff; --scarf-2: #7c4dff; --scarf-btn: #7446e8; --scarf-wash: rgba(165,123,255,.14);
  --aurora: #38f2c0; --aurora-2: #29c7ff; --aurora-wash: rgba(56,242,192,.12);
  --feet: #ff9a3c;  --feet-wash: rgba(255,154,60,.13);
  --danger: #ff5f7e; --danger-btn: #c93a5a; --danger-wash: rgba(255,95,126,.12);
  --gold: #ffd24a;  /* yalnızca top-10 rank çipi */

  --grad-progress: linear-gradient(90deg, #7c4dff, #29c7ff 60%, #38f2c0);
  --grad-primary: linear-gradient(180deg, #a9ddff, #7fc6ff);
  --grad-official: linear-gradient(135deg, #c3a6ff, #8a5cff 55%, #5fb4f5);
  --grad-violet-btn: linear-gradient(180deg, #8f63ff, #7446e8);
  --grad-danger-btn: linear-gradient(180deg, #e0506e, #c93a5a);

  /* tipografi */
  --font-sans: "Inter Variable", "Inter", ui-sans-serif, system-ui, sans-serif;
  --font-display: "Inter Variable", "Inter", ui-sans-serif, system-ui, sans-serif; /* + font-variation-settings: "opsz" 32 */
  --font-brand: "Pixelify Sans", var(--font-sans);
  --font-pixel: "Silkscreen", ui-monospace, monospace;
  --font-mono: "JetBrains Mono", ui-monospace, monospace;

  --fs-10: 10px; --fs-11: 11px; --fs-12: 12px; --fs-13: 13px; --fs-14: 14px; --fs-15: 15px;
  --fs-16: 16px; --fs-18: 18px; --fs-20: 20px; --fs-24: 24px; --fs-32: 32px; --fs-34: 34px; --fs-48: 48px;
  --lh-tight: 1.05; --lh-head: 1.2; --lh-body: 1.5;

  /* boşluk (4px taban) */
  --s-1: 4px; --s-2: 8px; --s-3: 12px; --s-4: 16px; --s-5: 20px; --s-6: 24px;
  --s-8: 32px; --s-10: 40px; --s-12: 48px; --s-14: 56px; --s-16: 64px;

  /* yerleşim */
  --page-max: 1440px;
  --gutter: 32px;          /* <1100: 20px, <640: 16px */
  --header-h: 64px;        /* <640: 56px */
  --bottom-bar-h: 64px;    /* yalnızca mobil */
  --sidebar-w: 272px;
  --rail-w: 384px;

  /* köşe yarıçapları */
  --r-xs: 6px; --r-sm: 8px; --r-md: 12px; --r-lg: 16px; --r-xl: 20px; --r-2xl: 24px; --r-pill: 999px;

  /* gölge / yükselti */
  --e-1: 0 1px 0 rgba(255,255,255,.03) inset, 0 1px 2px rgba(0,0,0,.35);
  --e-2: 0 1px 0 rgba(255,255,255,.04) inset, 0 8px 24px -8px rgba(0,0,0,.55);
  --e-3: 0 1px 0 rgba(255,255,255,.05) inset, 0 24px 60px -16px rgba(0,0,0,.7);
  --e-card-hover: 0 18px 40px -18px rgba(0,0,0,.9), 0 0 0 1px rgba(140,207,255,.14);
  --glow-ice: 0 0 0 1px rgba(140,207,255,.35), 0 10px 30px -10px rgba(95,180,245,.55);
  --focus-ring: 0 0 0 2px var(--bg-0), 0 0 0 4px var(--ice);
  --focus-halo: 0 0 0 4px rgba(140,207,255,.14);

  /* z-index */
  --z-base: 0; --z-raised: 10; --z-sticky-toolbar: 30; --z-header: 50; --z-bottom-bar: 55;
  --z-dropdown: 60; --z-sheet: 70; --z-scrim: 80; --z-modal: 90; --z-toast: 100; --z-tooltip: 110;

  /* hareket */
  --dur-1: 120ms;  /* basma, satır hover */
  --dur-2: 180ms;  /* renk, kenarlık, toggle */
  --dur-3: 260ms;  /* kart kalkışı, modal, quick-buy */
  --dur-4: 420ms;  /* görsel zoom, toast */
  --dur-5: 700ms;  /* sayfa girişi, progress dolumu */
  --dur-ticker: 900ms;
  --ease-out: cubic-bezier(.22, 1, .36, 1);
  --ease-in-out: cubic-bezier(.65, 0, .35, 1);
  --ease-spring: cubic-bezier(.34, 1.56, .64, 1);
  --ease-step-4: steps(4, end);  /* aşı: Pixel Pro, yalnızca piksel marka anları */
}

@media (max-width: 1099px) { :root { --gutter: 20px; } }
@media (max-width: 639px)  { :root { --gutter: 16px; --header-h: 56px; } }

@supports not (backdrop-filter: blur(1px)) {
  .glass { background: var(--glass-strong); }
}
```

Renk kuralları:
- Buz (`--ice`) = birincil eylem, link, odak, seçili. Mor (`--scarf`) = yalnızca Official ve admin. Aurora = canlı / başarı / pozitif değişim / PQ vault aktif. Turuncu (`--feet`) = yakında / bekleyen / uyarı. Kırmızı = hata, yıkıcı, negatif değişim.
- Yeşil/kırmızı tek başına anlam taşımaz: daima `+`/`−` işareti ya da kelime.
- `--text-3` bir görevi tamamlamak için okunması gereken metinde kullanılmaz; görsel üstünde hiç kullanılmaz (glass panel üstünde `--text`).
- Beyaz metin yalnızca `--grad-violet-btn` (5.5:1) ve `--grad-danger-btn` (5.0:1) üstünde.

## 4. Tip ölçeği

| Sınıf | Aile | Boyut / satır | Ağırlık | Kullanım |
| --- | --- | --- | --- | --- |
| `.t-brand-xl` | Pixelify Sans | 48 / 1.05 (mobil 32) | 700 | Ana sayfa Genesis başlığı |
| `.t-brand-lg` | Pixelify Sans | 36 / 1.1 (mobil 26) | 700 | Koleksiyon adı, Studio kapalı başlığı |
| `.h-lg` | Inter Display | 32 / 1.12 (mobil 24) | 700, -0.02em | Item adı, admin başlığı, vault başlığı |
| `.h-md` | Inter Display | 24 / 1.2 | 700, -0.02em | Bölüm başlıkları |
| `.h-sm` | Inter | 18 / 1.3 | 600 | Panel ve modal başlıkları |
| `.price-xl` | Inter Display | 34 / 1 | 700, tabular | Item fiyatı |
| `.stat` | Inter | 20 / 1.2 | 700, tabular | İstatistik değeri; birim 13px 600 `--text-2` |
| `.body-lg` | Inter | 15 / 1.55 | 400 | Hero açıklamaları |
| `.body` | Inter | 14 / 1.5 | 400–500 | Varsayılan |
| `.label` | Inter | 12 / 1.4 | 500, +0.01em | İstatistik anahtarı, tablo başlığı |
| `.btn` | Inter | 14 (lg 15) | 600 | Butonlar |
| `.kicker` | Silkscreen | 11 / 1, büyük harf | 400, +0.06em | 6px parlayan kare + etiket |
| `.rank` / `.official` | Silkscreen | 10 / 1, büyük harf | 400 | Rank çipi, Official rozeti |
| `.mono` | JetBrains Mono | 0.92em | 400–500 | Adres, hash |

Tüm değişken sayılarda `font-variant-numeric: tabular-nums`; body'de `font-feature-settings: "cv11", "ss01"`.

## 5. İkonlar ve piksel sanat

- UI ikonları: `lucide-react`, 24 grid, 1.75 stroke, 18px (küçük 14, büyük 22), `currentColor`.
- Dolu ikon yalnızca mühürler: **Official seal** (`--grad-official`, beyaz tik) ve **Verified seal** (buz gradyanı, lacivert tik). İsimden sonra 18px, sayfa başlığında 26px.
- Piksel sanat UI ikonu olarak kullanılmaz. Qelvin yalnızca boş durum, kapalı Studio ve başarı anlarında (`brand/mascot/qelvin-sheet-32.png`, `brand/mascot/poses/`).
- Tüm piksel sanat: `image-rendering: pixelated`, mümkünse 32'nin tam katı (64/128/160/256/512). Kartlar kare, sanat kare; yüz kesen `object-fit: cover` yok.

## 6. Bileşenler ve durumlar

React karşılıkları: `Button`, `IconButton`, `Badge`, `OfficialBadge`, `Seal`, `RankChip`, `NftCard`, `DropCard`, `Stat`, `Progress`, `Tabs`, `Seg`, `Input`, `PriceInput`, `Toggle`, `Checkbox`, `FilterSidebar`, `FilterChip`, `Toolbar`, `DataTable`, `Sparkline`, `Modal`, `Sheet`, `Toast`, `Skeleton`, `EmptyState`, `AccountPill`, `Header`, `BottomTabBar`.

**Button (`.btn`)** — boylar `sm` 32 / varsayılan 40 / `lg` 48; yarıçap `--r-md`.
| Varyant | Görünüm |
| --- | --- |
| `primary` | `--grad-primary`, `--text-inv` metin, buz parıltı gölgesi. Bölge başına bir tane. |
| `secondary` | %6 beyaz dolgu, `--line-2` kenar |
| `ghost` | yalnız metin `--text-2` |
| `violet` | `--grad-violet-btn`, beyaz metin; yalnız admin/ev koleksiyonu tanıtımı |
| `danger` / `danger-ghost` | `--grad-danger-btn` / kırmızı metin; Open launchpad, Cancel listing, Remove |

Durumlar: hover (daha açık + büyük parıltı / dolgu %10), active (`translateY(1px) scale(.99)`, 120ms), focus-visible (`--focus-ring`), loading (etiket korunur, solda 16px spinner, `aria-busy="true"`, tıklanamaz), disabled (%42 opaklık, gölge yok, `aria-disabled`, tooltip ile nedeni: "Not enough ETH").

**Input (`.input`)** — 44px (sm 36), `rgba(6,9,20,.55)` gömük zemin, `--line-2` kenar, `--r-md`. hover `--line-3`; focus buz kenar + `--focus-halo`; error kırmızı kenar + kırmızı hale + altında 12px `.hint.err`; disabled %50. Ön ikon ve son ek (`ETH`, mono). **PriceInput** 52px, 20px rakam, altında hızlı çipler (Floor, Last sale, Top trait) ve canlı ipucu ("36% above floor" aurora; "20% below floor" turuncu; floor'un 0.5×'inden az veya 3×'inden fazlaysa turuncu uyarı satırı — aşı: Pixel Pro).
Ayrıca: `Checkbox` 18px (açıkken buz), `Toggle` 36×20 yaylı topuz, `Seg` (Trending/Top, zaman aralığı, yoğunluk), `Select`.

**NftCard (`.card`)** — kare medya `--bg-3` zemin, `--r-lg`. Meta: ad (14/600) + sağda rank çipi (aşı: Aurora; görselin üstünde değil, meta satırında okunaklı), fiyat (15/700) veya "Not listed" (13/500 `--text-3`), son satış (12 `--text-3`). Overlay: favori (hover'da sağ üst).
Durumlar: varsayılan · hover/focus-within (`lift` + `zoom` + `quick-buy` çubuğu: "Buy now" + sepet ikonu) · seçili (`--glow-ice`, sağ üstte tik) · sahibi (quick-buy yerine "List") · listelenmemiş (quick-buy yok) · yükleniyor (skeleton: kare + 3 çubuk %60/40/70) · satın alındı-bekliyor (medya üstünde ince ilerleme). Yoğunluk: 5 sütun (varsayılan), 7 sütun (dense), liste satırları.

**DropCard** — 3 karo kapak (16:7), 40px avatar kapağa taşar, ad + mühür, yaratıcı, durum rozeti (Live / tarih), ince progress, Price / Minted satırı. Hover: `lift`.

**Stat** — değer 20/700 + küçük birim, altta 12/500 `--text-3` anahtar; ilk görünümde `ticker`.

**Badge** — 22px hap. `neutral`, `live` (aurora + `pulse` nokta), `soon` (turuncu), `ice` (bilgi), `danger`, `pq` (aurora, kalkan ikonu: "PQ vault active"). **OfficialBadge**: `--grad-official` hap, mor kenar, seal + Silkscreen "OFFICIAL" + `glint` (aşı: Aurora). Ev koleksiyonu adının yanında; tablolarda ve item sayfasında yalnız seal. Kullanıcı ayarlayamaz; kontrat adresi ile sabitlenir. **RankChip**: glass çip, Silkscreen "RANK 77", top-10 altın. **FilterChip**: `Trait  Value  ×`.

**Tabs** — 15/600, sayı `--text-3`; aktif `--text` + 2px beyaz çubuk (header nav'da aurora gradyan çubuk). Klavye: ok tuşları ile gezinme, `role="tablist"`.

**DataTable (`.tbl`)** — sayısal sütunlar sağa, kimlik sütunları sola; başlık 12px; satır 12px dikey dolgu; yuvarlak hover satırları, zebra yok; `lined` varyantı (aktivite). Koleksiyon hücresi: sıra, 44px thumb, ad, mühür. Değişim sütunu aurora/kırmızı/`--text-3`. 7 gün sparkline 96×28, 1.6px, değişimle aynı renk. Mobilde düşük öncelikli sütunlar gizlenir (`.hide-m`).

**FilterSidebar** — 272px, tab çubuğunun altında sticky, kendi kaydırması. Bölümler `<details>`: Status (All items / Buy now karoları), Price (min–max + Apply), Traits (katman başına satır + değer sayısı; açık katmanda arama + checkbox satırları: 22px trait swatch, ad, adet, % — aşı: Pixel Pro). Aktif filtreler gridin üstünde çip + "Clear all". Toolbar'daki Filters butonu daraltır (grid +1 sütun, `width` 260ms `--ease-out`). <1100px: alttan açılan Sheet.

**Toolbar** — sticky (`--z-sticky-toolbar`): Filters (sayaçlı), canlı sonuç sayısı ("Live · 236 results"), token ID ile arama, sıralama (Price low→high, high→low, Recently listed, Rarity), yoğunluk seg.

**Modal** — 480px, `--r-xl`, `--panel-grad`, `--e-3`. Başlık (18/600 + kapatma IconButton) · gövde · alt (Cancel secondary + primary, eşit genişlik). Scrim `--scrim` + 6px blur. Esc ve scrim tıklaması kapatır (imza beklerken scrim kapatmaz); odak hapsi; açılışta ilk odak fiyat inputu (list) veya birincil buton (buy); kapanınca odak tetikleyiciye döner. `role="dialog"`, `aria-modal`, `aria-labelledby`. Mobilde tam genişlik alt Sheet.

**Toast** — sağ alt yığın (mobilde altta tam genişlik, bottom bar'ın üstünde), 360px, glass. Tipler: pending (spinner, buz; 3 parçalı adım ölçeri: Waiting for wallet → Submitted → Confirmed — aşı: Pixel Pro), success (aurora tik, explorer linki, 6s `drain` ile kapanır), error (kırmızı, sade neden + Retry, kendiliğinden kapanmaz). Aynı tx toast'u yerinde güncellenir. İçerik alanını kapatmaz: header/ana CTA'nın üstüne gelmez. `aria-live="polite"` (error: `assertive`).

**Skeleton** — `--bg-3` blok + 1.4s `shimmer`. 300ms'den uzun her ağ okuması için. İçerik alanında spinner yok. Tablolar 5 hayalet satır.

**EmptyState** — ortalı, 96px Qelvin pozu (`bob`), Pixelify Sans 20 başlık, tek satır yardım, tek eylem. Örnekler: "No penguins match these filters" → Clear filters; "Your vault is empty" → Mint Genesis; "No listings yet" → List an item.

**Progress** — 8px iz `rgba(255,255,255,.07)`, `--grad-progress` dolgu, `fill` + `sheen`. `thin` 4px (yan panel), `pixel` 10px segmentli (Studio kapalı, adım sayısı `--ease-step-4` ile dolar). Altında meta: "1,284 / 2,048 minted" solda, yüzde sağda. `role="progressbar"` + `aria-valuenow/max`.

**AccountPill** — PQ durum noktası (aurora: aktif, turuncu: "PQ setup"), bakiye (tabular), Genesis avatarı. Tıklayınca menü: Vault, Copy address, Switch wallet, Disconnect.

## 7. Hareket kataloğu

| Ad | Tetik | Süre | Easing | Ne yapar | Reduced-motion |
| --- | --- | --- | --- | --- | --- |
| `press` | buton `:active` | 120ms | ease-out | `translateY(1px) scale(.99)` | yok (renk değişimi kalır) |
| `rise` | bölüm/kart/satırın ilk görünümü (IntersectionObserver, bir kez) | 700ms, stagger 45ms (en fazla 12 öğe) | ease-out | opacity 0→1, 12px yukarı | anında görünür |
| `page-in` | route değişimi | 420ms | ease-out | opacity + 8px yükselme | yalnız opacity, 1ms |
| `lift` | kart hover/focus-visible | 260ms | ease-out | `translateY(-4px)` + `--e-card-hover` (trait karosu -2px) | yalnız kenar/gölge rengi |
| `zoom` | kart medya hover | 420ms | ease-out | `scale(1.06)`, kartla kırpılır | yok |
| `quick-buy` | kart hover/focus-within | 260ms | ease-out | Buy now çubuğu alttan kayar | anında görünür (kayma yok) |
| `aurora` | sayfa yüklenince, döngü | 14–16s sonsuz | ease-in-out | bulanık yeşil/camgöbeği/mor bantlar süzülür, `mix-blend-mode: screen`; yalnız ana sayfa hero + koleksiyon banner; ekran dışında durur | statik kare |
| `hero-in` | hero/banner görseli yüklendi | 1.4s, bir kez | ease-out | `scale(1.06)→1` | yok |
| `just-minted` (aşı: Pixel Pro) | yeni mint olayı | 400ms | `--ease-step-4` | "Just minted" şeridine yeni thumb 4 adımda çözülerek girer | anında değişir |
| `glint` | Official rozeti ve item sanat çerçevesi | 5s döngü, %30 aktif | ease-in-out | çapraz ışık süpürmesi | yok |
| `shimmer` | skeleton | 1.4s sonsuz | linear | gradyan süpürme | statik `--bg-3` |
| `fill` + `sheen` | progress mount / değer değişimi | 700ms dolum; sheen 2.6s döngü | ease-out | soldan büyür, sonra ışık geçer | son değer anında, sheen yok |
| `ticker` | sayının ilk görünümü / güncellenmesi | 900ms | ease-out cubic (rAF) | sayılar yukarı sayar; tabular-nums titremeyi önler | son değer anında |
| `pulse` | Live rozet noktası | 1.6s döngü | ease-in-out | opacity 1↔.35 | statik nokta |
| `pop` | modal açılış | 260ms (scrim 260ms fade) | ease-out | opacity + 10px yukarı + `scale(.97→1)` | yalnız opacity |
| `sheet-up` | mobil sheet | 320ms | ease-out | alttan kayar | yalnız opacity |
| `toast-in` / `drain` | toast | 420ms / 6s | spring / linear | yaylı giriş; 2px çubuk boşalır | opacity; drain çubuğu yerine kalan süre metni yok, yalnız kapanır |
| `bob` | Qelvin boş durum / kapalı Studio | 3.2s döngü | ease-in-out | 6px süzülme | statik |
| `qelvin-idle` (aşı: Pixel Pro) | kapalı Studio illüstrasyonu | 1.6s döngü | `steps(1)` kare değişimi | sprite: idle + göz kırpma | idle karesi |
| `snowfall` (aşı: Aurora) | yalnız kapalı Studio illüstrasyonu | rAF, ~60 kare tanesi | — | 2–3px kare kar taneleri | başlatılmaz |
| `success-burst` | mint/satın alma onayı | 600ms | `--ease-step-4` | kart önizlemesi etrafında 8 piksel kıvılcım | yok |

Genel: `@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: 1ms !important; animation-iteration-count: 1 !important; transition-duration: 1ms !important; } }` + JS tarafında `matchMedia` ile `ticker`, `snowfall`, `aurora` hiç başlatılmaz. Hiçbir bilgi yalnızca hareketle verilmez.

## 8. Global çerçeve

- **Header** (sticky, 64px, glass, alt `--line`): logo (mark + Pixelify "Qwaddle") · arama (max 520px, `/` kısayolu, sonuçlar: Collections / Items / Accounts gruplu dropdown) · nav: Explore, Create (Studio kapalıyken kilit ikonu), Vault, Admin (yalnız admin cüzdanı) · bildirim · AccountPill. Aktif nav: 2px aurora gradyan çubuk.
- **Mobil (<640)**: logo mark + arama ikonu (tam ekran sheet açar) + avatar. Nav, alt tab çubuğuna taşınır (Explore, Create, Vault, Account; 64px, glass, `env(safe-area-inset-bottom)`).
- **Footer**: logo, tek satır tanım ("Pixel penguins, held in a hash-based signature vault. Robinhood Chain testnet."), Docs / Contracts / Terms / X / Status.
- **Bağlı değil durumu**: AccountPill yerine "Connect wallet" primary sm buton.
- **Yanlış ağ**: header altında turuncu tam genişlik şerit "Switch to Robinhood Chain testnet" + buton.

## 9. Sayfa yerleşimleri

Kırılım noktaları: **masaüstü ≥1100**, **tablet 640–1099**, **mobil <640**; içerik max 1440, gutter 32/20/16. Bölümler arası 56px (mobil 40), bölüm başlığından içeriğe 20px.

### Ana sayfa (`/`)
1. **Satır 1**: `1fr | 384px`.
   - Sol, **Official Genesis hero** (468px yükseklik, `--r-2xl`): `hero.png` arka plan + `aurora` + soldan sağa koyulaşan gölge. Kicker "OFFICIAL COLLECTION", Pixelify başlık "Qwaddle Genesis", OfficialBadge + "by Qwaddle · 32×32 on-chain", 2 satır açıklama; glass **mint kutusu**: Mint price · Minted (ticker) · Per wallet, phase etiketi + progress + yüzde, miktar stepper + "Mint 2 · 0.02 ETH" (primary) + "View collection" (secondary). Sağ üst "Minting now" live rozeti; sağ alt "Just minted" şeridi (son 5 mint thumb, `just-minted`).
   - Sağ, **yan panel**: başlık "Partner drops" + See all. Satırlar: 48px thumb, ad + verified, yaratıcı · fiyat, durum rozeti, ince progress ya da başlangıç zamanı. Altta kilitli not: "Creator Studio opens to everyone after the Genesis mint."
   - **Açılış öncesi (henüz partner yok) durum** (aşı: Aurora/Pixel Pro): panel boş liste göstermez; Qelvin idle + "Community drops open after Genesis" + 3 adımlı mini zaman çizelgesi (Genesis mint [now] → Creator list → Open to everyone) + Genesis istatistikleri (Owners, Floor, Listed). Partner eklendikçe satırlar üstte belirir.
2. **Trending / Top tablosu**: Seg (Trending | Top) + zaman (1h, 6h, 24h, 7d, All) + View all. Tek tablo (bölünmüş iki tablo değil): #, Collection, Floor, 24h change, Volume, Owners, Items, Listed %, Last 7 days. Genesis satırında Official seal.
3. **Minting now**: 4 DropCard (Genesis dahil, Genesis ilk sırada).
4. **Freshly listed · Qwaddle Genesis**: 6 NftCard + Browse all.
5. **"Every item lives in your vault" bandı** (aşı: Aurora): Qelvin kalkan pozu + 3 numaralı adım (Mint or buy → Sign with your PQ key → Withdraw any time). Sade dil, iddia yok.
- Tablet: yan panel hero'nun altına, DropCard 2 sütun, listing 3 sütun. Mobil: hero yığılır (sanat üstte %40, içerik altta), mint butonu tam genişlik; yan panel tam genişlik; tablo yalnız Collection/Floor/24h; DropCard yatay snap karusel; listing 2 sütun.

### Koleksiyon (`/collection/:address`)
- Banner 300px (`aurora` + `hero-in`), mobil 160px. Kimlik banner'a 96px biner: 120px avatar (mobil 88), Pixelify ad + seal + OfficialBadge, meta satırı (By Qwaddle · Robinhood Chain · Fully on-chain art · Creator earnings X%), 3 satır açıklama + "See more".
- Sağda **mint kutusu** (yalnız mint canlıyken; glass, 340px): Minting now rozeti + phase, fiyat, progress, "You minted 1 / 5", stepper + "Mint N · X ETH", faz şeridi (Allowlist Ended / Public Live — aşı: Pixel Pro), not "Minted straight into your vault." Mint bitince kutu kalkar, istatistik satırı genişler.
- **İstatistik satırı**: Floor price · Total volume · 24h volume · Listed % · Owners (unique %) · Items.
- **Sticky çubuk**: tabs Items (sayı) / Activity / About + Toolbar.
- **Gövde**: `272px | 1fr` → FilterSidebar + aktif çipler + grid (5 sütun; sidebar kapalıyken 6; dense 7; liste modu tablo). Sonsuz kaydırma: alt satıra skeleton kartlar.
- **Activity tab**: `lined` tablo (Event ikonu+adı, Item, Price, From, To, Time, explorer linki) + olay tipi çipleri (Sales, Listings, Transfers, Mints).
- Tablet: grid 3 sütun, mint kutusu kimliğin altında. Mobil: istatistikler 3×2, toolbar → Filters + Sort butonları, sidebar alt sheet, grid 2 sütun, mint kutusu sticky alt çubuk ("0.01 ETH · Mint") → sheet açar (aşı: Aurora).

### Item (`/item/:address/:id`)
- Breadcrumb. `560px | 1fr`.
- **Sol (sticky)**: `--r-2xl` sanat çerçevesi (`glint`), üst çubuk: "In vault" pq rozeti, Refresh metadata, Full size, Favorite; RankChip. Altında **Details** paneli: Contract (mono + kopyala), Token ID, Token standard, Chain, Metadata ("On-chain" rozeti + "32×32, 10 layers"), Custody (Qwaddle vault, LMS), Creator earnings, Market fee 1%.
- **Sağ**: koleksiyon linki + seal, `.h-lg` ad, "Owned by 0x…" + views + favorites.
  - **Fiyat paneli** durumları:
    - Ziyaretçi + listelenmiş: "Listed · no expiry" + Fixed price rozeti, `.price-xl`, Buy now (primary) + Add to cart; altında Floor · Last sale · Top trait; aurora not "Bought items go straight into your vault. Only your wallet plus your vault key can move them."
    - Sahip + listelenmemiş: Last sale, **List for sale** (primary) + Transfer + Withdraw to wallet.
    - Sahip + listelenmiş: fiyat, Edit price (secondary) + **Cancel listing** (danger-ghost).
    - Ziyaretçi + listelenmemiş: "Not listed" + Favorite.
    - Bekleyen tx: butonlar loading, panel üstünde ince ilerleme.
  - **Traits**: 5 sütunlu karo (tablet 3, mobil 2): katman (12 `--text-3`), değer (14/600), "9.4% have this" + meter, trait floor (aşı: Aurora); %9 altı "Rare" mor etiket. Başlıkta "Rarity rank #77 of 2,048".
  - **Activity**: seg (All, Sales, Listings, Transfers) + `lined` tablo.
- Tam genişlik: "More from this collection" 6 kart.
- Mobil: tek sütun, sanat önce; altta sticky eylem çubuğu (fiyat + birincil buton).

### Satışa koy modalı (List for sale)
1. Item özeti: 56px thumb, ad, koleksiyon + seal, sağda Floor ve Last sale.
2. **Price**: PriceInput (ETH), hızlı çipler Floor / +x% / Last sale / Top trait, canlı ipucu ("36% above floor"), uç değer uyarısı.
3. **Duration** select (1 day, 7 days, 30 days, No expiry — kontrat neyi destekliyorsa).
4. **Ücret dökümü**: Listing price · Marketplace fee (1%) · Creator earnings (X%, kontrattan okunur) · kesikli çizgi · **You receive** (18/700, aurora).
5. **Vault notu** (aşı: Aurora): "You'll approve this listing with a one-time LMS signature from your vault key. 988 of 1,024 signatures left." İmza kalanı %10'un altındaysa turuncu + "Rotate key" linki.
6. Alt: Cancel · **Review and sign**.
- Gönderimde modal açık kalır ve 2 adımlı ilerlemeye döner: Sign with vault key → Confirm in wallet; sonra başarı durumu (kart önizlemesi + `success-burst` + "View listing"). Hatalar inputun altında satır içi.

### Satın alma modalı (Buy)
1. Item özeti: thumb, ad, koleksiyon + seal, "Seller 0x…", fiyat, rank.
2. **Toplamlar**: Item price · Market fee & royalty: "Paid by seller" · Network fee (est.) · kesikli çizgi · **You pay** / Total.
3. **Teslimat** (aşı: Aurora): Delivered to "Your vault · account 12" · Paying from `0x3f2a…9c41 · 0.84 ETH` (mono).
4. Onay kutusu: "I understand on-chain purchases are final." (işaretlenmeden birincil pasif).
5. Ne olacak: 1 Confirm the payment in your wallet → 2 Item lands in your vault after 1 confirmation.
6. Alt: Cancel · **Confirm purchase**. Yetersiz bakiye: buton "Not enough ETH" pasif + ipucunda eksik tutar. Fiyat değişmiş/satılmışsa: turuncu uyarı + yeni fiyat, onay tekrar istenir.

### Studio — kapalı (`/create`)
Görünürlük kuralı: bağlı cüzdan admin veya allowlist'teyse editör yüklenir; değilse bu kapı gösterilir; cüzdan bağlı değilse aynı kapı + "Connect wallet".
- Arka planda gerçek Studio düzeni bulanık ve etkileşimsiz hayalet olarak durur (Frost'taki gibi, ama okunur parlaklıkta: blur 6px, opaklık .55).
- Ortada 760px glass kapı kartı, iki sütun (aşı: Pixel Pro/Aurora):
  - Sol 300px illüstrasyon: aurora gökyüzü, buz duvarı + kilit, Qelvin (`qelvin-idle` + `bob`), `snowfall`.
  - Sağ: rozetler "Studio is closed" (scarf) + "Genesis minting" (live); Pixelify başlık **"The launchpad opens after the Genesis mint"**; tek satır neden ("We're minting our own collection first, so the marketplace, the vault and the fees are proven with real use before other projects launch here."); `pixel` progress "1,284 / 2,048 minted"; 3 adımlı zaman çizelgesi (Genesis mint [Now] → Creator list goes first [Next] → Open to everyone [Later]); Mint Genesis (primary) + Browse the marketplace (secondary).
- Kartın altında **cüzdan durum satırı** (aşı: Pixel Pro): avatar + "Connected as 0x7a3…c91e · not on the creator allowlist yet" + Apply for the creator list + Switch wallet.
- Altında "Coming to Studio" 3 özellik kartı (Draw or upload layers · Set supply, price, earnings · Mint into vaults).
- Mobil: kart tam genişlik, illüstrasyon üstte 200px, zaman çizelgesi dikey.

### Admin (`/admin`, yalnız admin cüzdanı; diğerleri için route 404 gibi davranır, nav'da görünmez)
- `220px | 1fr`. Sol nav: Launch control, Genesis mint, Creators (sayı), Fees & treasury, Admin role (bekleyen sayısı).
- Başlık: kicker "ADMIN", "Launch control", "Every action here is an on-chain transaction from the admin wallet.", sağda admin cüzdan hapı (violet).
- **KPI satırı**: Genesis minted (progress + son saat hızı) · Mint revenue (withdrawable) · Market fees (1%) · Launch gate durumu.
- Sol sütun:
  - **Genesis mint** kartı (aşı: Pixel Pro/Aurora): progress, 4 stat, "Minting enabled" toggle (Pause), Treasury balance + Withdraw.
  - **Launch gate** 3 durumlu adım göstergesi: Closed → Allowlist only → Open; geçerli durum `--glow-ice`.
  - **Allowlisted creators**: address + label + Add creator (checksum doğrulaması satır içi ipucu), tablo (Wallet mono, Label, Collections, Added, Remove — onaylı).
- Sağ sütun:
  - **Open launchpad to everyone** tehlike paneli: kırmızı uyarı kutusu "This cannot be undone." + sonuç listesi (aşı: Aurora: any wallet can create; the creator list stops being checked; there is no function to close it again); **hazırlık kontrol listesi** — her madde gerçek duruma göre tik veya boş (aşı: Pixel Pro; Frost mockup'ındaki "Genesis mint complete" satırı mint bitmemişken tamam görünüyordu, bu yanlış); "Type OPEN LAUNCHPAD to confirm" (mono input) + onay kutusu "The Genesis mint is finished and I have reviewed the factory settings."; danger buton ikisi sağlanana kadar pasif; ardından cüzdan imzası.
  - **Admin handover** 2 adım: 1 Propose new admin (adres input + Propose) → 2 New admin accepts. Bekleyen durumda: Pending admin (turuncu mono), proposed time, "You stay admin until the new address accepts.", Cancel proposal; Accept butonu yalnız bekleyen cüzdan bağlıyken etkin.
- Her yazma işlemi: pending toast → success/error toast. Mobil: sütunlar yığılır, tehlike paneli en sonda.

### Vault / Profil (`/vault`, mockup yok; aynı bileşenler)
- Başlık bloğu: Genesis avatarı (yoksa Qelvin), adres + kopyala, **PQ hesap kartı** (glass): Status (Active, aurora nokta / "Set up your PQ key" turuncu + CTA), vault account id, LMS anahtar kullanımı meter ("37 of 1,024 signatures used"; %10 kala turuncu + Rotate key), son etkinlik.
- Tabs (mobilde yatay kaydırma): **Collected** (grid, sahip kart durumu "List") · **Created** (allowlist'te değilse kapalı Studio mini kartı) · **Listings** (tablo: item, price, floor farkı, Edit / Cancel) · **Activity** (`lined` tablo) · **Wallet** (vault'taki ETH, claimable satış gelirleri, Withdraw paneli) · **Security** (anahtar detayları, imza sayacı, public key dışa aktarma, kurtarma notları, anahtar rotasyonu danger kartı).
- Her sekmenin boş durumu Qelvin pozu + tek eylem.

## 10. Erişilebilirlik kuralları

- **Kontrast**: gövde metni ≥4.5:1, büyük metin ve UI bileşen sınırları ≥3:1 (WCAG 2.1 AA). Tablolardaki oranlar §3'te; yeni renk eklenirse ölçülür.
- **Odak**: her etkileşimli öğede `:focus-visible { box-shadow: var(--focus-ring); outline: none; }`; inputlarda buz kenar + `--focus-halo`. Odak asla yalnız renkle kaybolmaz; kart odaklanınca `lift` + quick-buy görünür.
- **Klavye**: tüm akışlar fareyle olduğu kadar klavyeyle tamamlanır. `/` aramayı odaklar; Esc modal/sheet/dropdown kapatır; tabs ve seg ok tuşlarıyla; filtre `<details>` Enter/Space; grid kartları tek tab durağı (kart linki), quick-buy butonu kartın içinde ikinci durak. "Skip to content" linki header'dan önce.
- **Modal/sheet**: odak hapsi, açılışta mantıklı ilk odak, kapanınca tetikleyiciye dönüş, arka plan `inert`.
- **Ekran okuyucu**: ikon butonlarda `aria-label`; değişim sütununda "+12.4%" metin olarak; progress `role="progressbar"`; toast `aria-live`; Official seal `aria-label="Official collection"`; piksel sanat `alt="Qwaddle Genesis #1203"`.
- **Dokunma hedefi**: mobilde min 44×44px.
- **Hareket**: §7 reduced-motion kuralları zorunlu; otomatik oynayan döngüler ekran dışında durur.
- **Metin**: %200 yakınlaştırmada yatay kaydırma yok (tablolar kendi kapsayıcısında kayar); sayılarda `tabular-nums`.

## 11. Metin kuralları

İngilizce UI, kısa cümleler, butonlarda sentence case ("Buy now", "List for sale", "Review and sign"). Yasak: "first", "quantum-proof", "unhackable", "audited", "fully quantum-safe". Vault dili davranışı anlatır, garanti vermez. Üründe örnek/sahte sayı yok: veri yoksa skeleton, sıfırsa "—".

## 12. Uygulama sırası

1. Fontlar + §3 token bloğu `styles.css`'e; Press Start 2P / VT323 ve eski kalın piksel kenarlıklar kaldırılır.
2. Temel bileşenler: Button, Badge/OfficialBadge/Seal, Input/PriceInput, Progress, Skeleton, Toast, Modal/Sheet, Tabs/Seg.
3. Header + BottomTabBar + footer.
4. Sayfalar: Home → Collection → Item + modallar → Studio kapısı → Admin → Vault.
5. Hareket: `rise`/`lift`/`quick-buy`/`ticker`/`fill` önce; `aurora`/`just-minted`/`snowfall` en son; reduced-motion testi her adımda.
