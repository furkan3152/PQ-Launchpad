# Qwaddle Tasarım Sistemi — "Polar Pixel" (Frost Glass yerleşimi üstüne kendi kimliğimiz)

Durum: onaylanacak final yön · Tarih: 2026-12-06 · Kapsam: `app/` (React 19 + Vite)

Bu belge uygulanabilir tek kaynaktır. Sayfa yerleşimleri kazanan yön olan **Frost Glass** mockup'larından gelir; renk, çerçeve, arka plan, maskot ve hareket ise 2026-12-06 geri bildirimiyle ("mor tonlar AI işi gibi duruyor, kendi paletimiz, maskotumuz, çerçeveli tuşlar, gözü yormayan piksel Antarktika arka planı") **Polar Pixel** kimliğine geçti (§3, §3a, §3b, §5, §7). Frost Glass'ın cam bulanıklığı, mor gradyanları ve parıltılı gölgeleri artık kullanılmaz; diğer iki yönden (Pixel Pro, Aurora Light) alınan fikirler aşağıda "aşı" olarak işaretlendi. Mockup'lardaki tüm sayılar örnek veridir; üründe gerçek zincir verisi ya da iskelet (skeleton) gösterilir, asla uydurma sayı gösterilmez.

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

1. **İçerik önde, arayüz el yapımı ama sakin.** Penguenler gürültülü piksel sanattır; çevresi düz lacivert gece yüzeyleri, 2px çentikli piksel çerçeveler ve bulanıksız sert gölgelerdir. Cam (backdrop blur), neon gradyan ve parıltı yok.
2. **Bir bakış, bir karar.** Her bölgede tek birincil eylem (Qelvin turuncusu): Mint, Buy now, List for sale, Review and sign. Karar sayıları (fiyat, floor, ilerleme) bloktaki en büyük metindir.
3. **Piksel kimliği taşır, Inter okutur.** Pixelify Sans: başlıklar, butonlar, nav, sekmeler, panel/modal başlıkları. Silkscreen: kicker, rozetler, rank, tablo başlıkları. Gövde metni, input ve tüm sayılar (fiyat, istatistik, bakiye) Inter: piksel rakamlarda 5/S ve 0/O küçük boyda karışıyor.
4. **Hareket durumu anlatır.** Animasyon geri bildirim, yükleme ve sayfa başına tek bir atmosfer anı (hero/banner aurora) içindir. Okuma alanlarında döngüsel hareket yok.
5. **Official tartışmasız.** Altın yalnızca ev koleksiyonu (Qwaddle Genesis), nadir trait ve admin içindir. Partner koleksiyonlar buz mavisi "verified" mühürü alır. Mor arayüz rengi değildir. Marka ana dosyaları (`brand/logo/`, `brand/mascot/`) moru korur; uygulamada sunulan kopyalarda (`app/public/` altındaki logo, favicon, küçük Qelvin ve tüm UI sprite'ları) atkı ve halka altına çevrilir. Mor yalnızca NFT sanatının içinde kalır.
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

**Ligatür yok.** Pixelify Sans "fi" çiftini "A" gibi okunan tek bir glife birleştirir ("ConArm purchase"). `base.css` `body` üzerinde `font-variant-ligatures: none` verir; başlıklar, `.btn`, `.tab`, nav linkleri, `.kicker` ve `.modal-title` ayrıca `font-feature-settings: "liga" 0, "clig" 0, "calt" 0` alır. Sayfa düzeyinde ayrı bir kural gerekmez.

Neden değişti: Frost mockup'ında Press Start 2P 7–9px'te okunmuyor (header'daki wordmark "Q.WADDLE" gibi görünüyor). Silkscreen aynı piksel karakteri bu boyutta okunur tutar; Pixelify Sans büyük başlıklarda markayı taşır. Header'da metin yerine gerçek logo görseli `app/public/qwaddle-mark.png` (32px, `image-rendering: pixelated`) + Pixelify Sans 700 20px "Qwaddle" kullanılır.

## 3. Palet ve tokenlar (`app/src/styles/tokens.css`)

Tüm renkler marka piksel paletinden gelir (`brand/src/qpix.py` → `PAL`). Token dosyası tek kaynaktır; sayfa CSS'inde ham renk yazılmaz. Eski adlar (`--bg-*`, `--scarf*`, `--feet*`, `--grad-*`, `--glass*`) sayfalar kırılmasın diye takma ad olarak duruyor ve yeni değerlere bağlı: `--scarf` artık altın, `--glass*` düz lacivert, `--grad-*` düz dolgu.

**Gece yüzeyleri (lacivert, asla mor):**

| Token | Hex | Kullanım |
| --- | --- | --- |
| `--night-0` | `#070a1c` (s0) | Sayfa zemini, arka plan sahnesinin taban rengi |
| `--night-1` | `#0a0e24` (K) | Gömük alan: input, footer, header, kuyular |
| `--night-2` | `#0f1736` | Panel, kart, modal, toast |
| `--night-3` | `#152048` | Yükseltilmiş: çip, secondary buton, görsel kuyusu |
| `--night-4` | `#1c2b5e` (N) | Aktif segment, seçili satır, menü hover |
| `--ink` | `#02040c` | Çerçevelerin altındaki sert gölge |

**Çerçeveler:** `--frame-1` `#22336a` (panel ve kart, dekoratif), `--frame-2` `#3a6cc0` (kontroller; `--night-2` üstünde 3.4:1, `--night-3` üstünde 3.1:1, WCAG 1.4.11), `--frame-3` `#6cb4ec` (hover, seçili, odak içi).

**Metin:** `--text` `#f5fbff` (kar; `--night-0` 18.8:1, `--night-2` 16.8:1), `--text-2` `#b4c6e2` (11.3 / 10.1:1), `--text-3` `#8497c2` (6.7 / 6.0:1; `--night-4` üstünde 4.6:1), `--text-inv` `#0a0e24` (mürekkep; turuncu 9.0, altın 13.2, kırmızı 5.9, buz 8.5, aurora 14.6:1).

**Vurgular ve anlamları:**

| Token | Hex | Anlam |
| --- | --- | --- |
| `--qelvin` / `-hi` / `-lo` | `#ff9a3c` / `#ffb466` / `#d4601a` (O / o) | Qelvin'in ayak ve gaga turuncusu: **yalnız birincil eylem**, aktif sekme ve nav çubuğu, menü hover işareti |
| `--ice` / `--ice-2` / `--ice-3` | `#6cb4ec` / `#2d5aa8` / `#cfe9fb` (b / B / w) | Link, bilgi, seçim, checkbox, ilerleme (`ice` varyantı) |
| `--aurora` | `#2bffb0` (a1) | Canlı, başarı, PQ vault aktif, mint ilerlemesi, pozitif değişim |
| `--gold` / `--gold-2` | `#ffd24a` / `#b8891e` (Y / y) | Official, nadir, top-10 rank, admin |
| `--danger` / `--danger-btn` | `#ff6f88` / `#ff4d6d` (R) | Hata, yıkıcı eylem, negatif değişim (metin için açık ton, dolgu için R) |
| `--cyan` (`--focus`) | `#3ff0ff` (C) | Klavye odak halkası |

Her vurgunun bir `-wash` (düşük opaklıkta dolgu) ve `-edge` (koyu çerçeve) eşi vardır. Yeşil/kırmızı tek başına anlam taşımaz: daima `+`/`−` işareti ya da kelime. `--text-3` görsel üstünde kullanılmaz. Beyaz metin renkli dolgu üstünde kullanılmaz: turuncu, altın, kırmızı ve buz dolgu üstünde her zaman `--text-inv`.

**Yarıçap:** bütün `--r-*` tokenları 0. Köşe yumuşaklığı CSS yarıçapından değil, piksel çerçevenin çentiğinden gelir. Yuvarlak kalan tek şey özellikle `.round` verilen avatarlar.

**Gölge:** `--e-1/2/3` = 2/4/6px bulanıksız, ofsetli `--ink` gölge. Glow yok.

## 3a. Piksel çerçeve (`components.css` başı)

Çerçeveli her öğe 2px kenarı dört ayrı `box-shadow` ile çizer; köşe pikselleri boş kalır, böylece kenar sprite konturu gibi **basamaklı (çentikli)** görünür. Gölge olduğu için öğenin kendi `overflow: hidden`'ı çerçeveyi kesmez ve yerleşim alanı kaplamaz (çerçeveli öğeler arasında en az 4px boşluk bırakın). Bileşenler `box-shadow` yazmaz, değişken ayarlar:

| Değişken | Anlam |
| --- | --- |
| `--fr` | Çerçeve rengi |
| `--frt` | Üst ve sol çerçeve rengi (varsayılan `--fr`; input, arama, stepper, progress izi gibi gömük kontrollerde daha koyu: içe basık bevel) |
| `--eh` / `--edge` | Alt çerçevenin altındaki sert kenarın yüksekliği / rengi |
| `--hl` | 2px iç üst ışık |
| `--sh` / `--shh` | İç alt bevel rengi / yüksekliği (buton buna basar) |

Çerçeveyi alan sınıflar: `.btn`, `.icon-btn`, `.chip`, `.badge`, `.official`, `.rank`, `.panel`, `.card`, `.callout`, `.kv`, `.input`, `.select select`, `.stepper`, `.seg`, `.search`, `.acct`, `.menu`, `.tip`, `.modal`, `.sheet`, `.toast`, `.check input`, `.toggle .track`, `.kbd`, `.cavatar`, `.thumb`, `.progress` ve her yerde kullanılabilen `.px-frame` (`.px-frame.raised` = panel zemini + 4px kenar). Sayfa CSS'indeki kendi kutular (ör. admin KPI kartları, Studio adım kartları) şimdilik 1px `--line` kenarla kalıyor; yenilenirken `px-frame` sınıfı eklenmeli.

**Butonlar:** `primary` = turuncu dolgu, mürekkep metin, koyu (K) sprite konturu, 2px açık üst ışık, 4px koyu turuncu alt bevel. `secondary` = `--night-3` üstünde buz çerçeve. `ghost` = hover'a kadar çerçevesiz. `gold` = altın dolgu, yalnız ev koleksiyonu/admin eylemi. `danger` = kırmızı dolgu + mürekkep metin; `danger-ghost` = kırmızı çerçeve. Hover: 2 adımda 2px yukarı, alt kenar 2→4px uzar, çerçeve `--frame-3`. Active: 2px aşağı, kenar 0, bevel 1px'e iner (basılma hissi, 60ms). Disabled: düz `--night-2`, `--text-3`, çerçeve `--frame-1`, hareket yok. Buton yazısı Pixelify Sans 600 15px (`sm` 14, `lg` 16).

**Diğerleri:** input/arama gömük (koyu üst-sol, açık alt-sağ çerçeve), odakta `--frame-3` + 4px dışarıda camgöbeği halka; checkbox 16px kare, işaretliyken buz dolgu + piksel tik; toggle kare topuz 2 adımda kayar, açıkken aurora; sekme aktifliği 4px turuncu çubuk; menü ve tablo satırı hover'ı solda 4px turuncu işaret; tooltip açık buz kartı + mürekkep metin; modal başlık şeridi `--night-3`, scrim bulanıklık yerine 2×2 ordered dither.

**Official rozeti:** altın çerçeve, koyu zemin, 12×12 piksel altın mühür (sekizgen rozet + basamaklı mürekkep tik, `Icon.tsx` → `SEAL_PX`), Silkscreen "OFFICIAL" ve 12 adımlı piksel ışık geçişi. Verified mühür aynı çizimin buz tonlu hâli.

## 3b. Piksel Antarktika arka planı (`components/Backdrop.tsx`, `layout.css` → `.backdrop`)

Uygulamanın arkasında `position: fixed` bir sahne: çok sönük yıldızlar, ince bir aurora şeridi, uzak buz dağları silueti, küçük bir buzdağı ve buz sahanlığı ufku. Görseller `python3 brand/src/make_ui_backdrop.py` ile çizilir ve `app/public/ui/` altına yazılır: `bg-sky.png` (320×180, iki yönde tekrar), `bg-aurora.png` (320×48, yatay tekrar), `bg-mountains.png` (320×84, yatay tekrar, alta yaslı), `icicles.png` (header altındaki buz sarkıtları). Hero ve afiş görselleri ayrı betikten gelir (bkz. 3c).

- Tüm katmanlar taban rengin (`#070a1c`) birkaç adım üstündedir: en parlak sırt/sahanlık pikseli tabana göre 1.25–1.36:1, aurora 1.27:1 (yalnız iki küçük çapraz yıldız 2.6:1). Metin hiçbir zaman sahnenin kontrastıyla yarışmaz; okuma alanları yine de düz lacivert panellerdedir.
- Ölçek tam sayıdır: `--px` = 2 (<640px), 3 (masaüstü), 4 (≥1700px); `image-rendering: pixelated`.
- Paralaks: kaydırmada yıldızlar 0.02, aurora 0.04 hızla yukarı, dağlar en fazla 48px aşağı kayar (rAF, `--sy`).
- Kar: native çözünürlükte küçük bir canvas, en fazla 26 tane, 1px, 20 fps, sekme gizliyken durur.
- Aurora şeridi 120s×`--px` sürede adım adım (steps) sola kayar.
- Reduced-motion: paralaks, kar ve aurora kayması hiç başlamaz; sahne statik kalır.
- 1440×900 ve 390×844'te kontrol edildi: sahne yalnızca kenarlarda ve sayfa altında hissedilir.

## 3c. Hero ve afişler (`python3 brand/src/make_ui_banners.py`)

Hepsi native çözünürlükte çizilir ve 3x büyütülerek yazılır. Kar ay ışığında mavi-gri (`#5c7cb4`), beyaz değil: geniş alanlar gözü yormaz, penguenlerin beyaz göğsü yine öne çıkar. Aurora yalnızca 2–3 satırlık, a1 yeşilin %30'u kadar ince bir şerittir. Bayrak ve mor yok.

| Dosya | Boyut | Kullanım |
| --- | --- | --- |
| `app/public/hero.png` | 500×166 → 1500×498 | Ana sayfa Genesis hero. CSS görseli sağa yaslar (`100% 100% / auto 100%`); dört Genesis penguen sağ çeyrekte durur, mint kutusu hiçbirini örtmez. Önlerindeki kar "Just minted" şeridine ayrılır. Animasyonlu Qelvin (buz deliği) içerik sütununun hemen sağında (`left: 552px`). |
| `app/public/ui/genesis-banner.png` | 500×100 → 1500×300 | Genesis koleksiyon afişi: buz sahanlığında yan yana sekiz tam boy Genesis penguen. Sol %18 boş bırakılır (avatar oraya biner). |
| `app/public/ui/shelf-strip.png` | 160×20, yatay tekrar | Partner afişlerinde tokenların durduğu buz sahanlığı. |
| `app/public/ui/snow-ledge.png` | 32×6, yatay tekrar (2x) | Afişin alt kenarındaki kar seti (dikey çevrilmiş). |

**Koleksiyon afişi** (`CollectionPage.tsx` → `Banner`): sabit 5:1 kutu (`aspect-ratio: 5 / 1`, en fazla 300px, en az 160px), yüklenirken ve yüklendikten sonra aynı yükseklik, yani başlık zıplamaz. Official: `genesis-banner.png`. Partner: `bg-sky` gökyüzü + ince aurora + buz sahanlığı üstünde tek sıra gerçek mint edilmiş token (masaüstü 7, tablet 5, telefon 4; çerçeveli). Hiç mint yoksa kapak tekrarlanmaz: ortada uyuyan Qelvin + turuncu çerçeveli levha ("Opens Dec 9" / "Nothing minted yet").

## 4. Tip ölçeği

| Sınıf | Aile | Boyut / satır | Ağırlık | Kullanım |
| --- | --- | --- | --- | --- |
| `.t-brand-xl` | Pixelify Sans | 48 / 1.05 (mobil 32) | 700 | Ana sayfa Genesis başlığı |
| `.t-brand-lg` | Pixelify Sans | 36 / 1.1 (mobil 26) | 700 | Koleksiyon adı, Studio kapalı başlığı |
| `.h-lg` | Pixelify Sans | 32 / 1.12 (mobil 24) | 700 | Item adı, admin başlığı, vault başlığı |
| `.h-md` | Pixelify Sans | 24 / 1.2 | 700 | Bölüm başlıkları (tüm `h1`–`h5` Pixelify) |
| `.h-sm` | Inter | 18 / 1.3 | 600 | Panel ve modal başlıkları |
| `.price-xl` | Inter Display | 34 / 1 | 700, tabular | Item fiyatı |
| `.stat` | Inter | 20 / 1.2 | 700, tabular | İstatistik değeri; birim 13px 600 `--text-2`; değer değişince `tick` |
| `.body-lg` | Inter | 15 / 1.55 | 400 | Hero açıklamaları |
| `.body` | Inter | 14 / 1.5 | 400–500 | Varsayılan |
| `.label` | Inter | 12 / 1.4 | 500, +0.01em | İstatistik anahtarı, tablo başlığı |
| `.btn`, nav, `.tab` | Pixelify Sans | 15 (sm 14, lg 16); nav/sekme 16 | 600 | Butonlar, header nav, sekmeler, panel/modal başlıkları |
| `.kicker` | Silkscreen | 11 / 1, büyük harf | 400, +0.06em | 6px piksel elmas + etiket |
| `.badge`, `.tbl th` | Silkscreen | 10 / 1, büyük harf | 400, +0.04em | Durum rozetleri, tablo başlıkları |
| `.rank` / `.official` | Silkscreen | 10 / 1, büyük harf | 400 | Rank çipi, Official rozeti |
| `.mono` | JetBrains Mono | 0.92em | 400–500 | Adres, hash |

Tüm değişken sayılarda `font-variant-numeric: tabular-nums`; body'de `font-feature-settings: "cv11", "ss01"`.

## 5. İkonlar, piksel sanat ve Qelvin

- UI ikonları: lucide tarzı çizgi ikonlar, 24 grid, 1.75 stroke, 18px (küçük 14, büyük 22), `currentColor`.
- Dolu ikon yalnızca mühürler: **Official** (altın piksel mühür) ve **Verified** (buz piksel mühür), `shape-rendering: crispEdges`. İsimden sonra 18px, sayfa başlığında 26px.
- Tüm piksel sanat: `image-rendering: pixelated`, tam sayı ölçek. Kartlar kare, sanat kare; yüz kesen `object-fit: cover` yok.

**Qelvin sprite seti (`app/public/ui/qelvin/`, `python3 brand/src/make_ui_sprites.py`).** Her poz tek satırlık bir sheet; kare 40×40 (32×32 maskot x=4, y=8'de; üstte zıplama, Zzz, düşünce noktaları ve konfeti için yer). Önizleme: `brand/mascot/qelvin-ui-sprites-preview.png`.

| Poz | Kare / döngü | Ne yapar | Nerede |
| --- | --- | --- | --- |
| `idle` | 8 / 1.6s | nefes + göz kırpma | genel, vault başlığı |
| `wave` | 2 / 0.7s | yüzgeç sallar | karşılama, "henüz yok" boş durumları |
| `happy` | 6 / 0.9s | küçük zıplama | olumlu boş durumlar |
| `walk` | 4 / 0.64s | yerinde paytak yürüyüş | `<Loading/>`, bekleyen toast, footer |
| `sleep` | 4 / 2.4s | gözler kapalı, Zzz yükselir | `EmptyState` varsayılanı |
| `think` | 4 / 2.2s | yukarı bakar, düşünce noktaları | 404, arama sonucu yok |
| `shield` | 4 / 1.0s | kalkanda ışık gezinir | güvenlik, anahtar, recovery ekranları |
| `celebrate` | 8 / 0.96s | zıplama + kar/konfeti patlaması | başarılı toast, mint başarısı |
| `sad` | 4 / 2.0s | aşağı bakar, ter damlası | hata toast'u, okuma hatası |

Bileşen API'si (`components/Qelvin.tsx`, `ui.tsx` üzerinden):

```tsx
<Qelvin pose="idle|wave|happy|walk|sleep|think|shield|celebrate|sad" size={80} bob once still label="…" />
<Loading label="Loading vault" inline? />          // içerik alanı yükleniyor: yürüyen Qelvin + Silkscreen etiket
<Celebrate qelvin size={80}>{önizleme}</Celebrate> // mint başarısı: kar/konfeti patlaması (+ zıplayan Qelvin)
<Backdrop />                                       // App.tsx'te bir kez
```

`size` 40'ın tam katına yuvarlanır (piksel kare kalsın; 72→80, 112→120). `once` döngüyü bir kez oynatıp son karede durur. Varsayılan olarak dekoratiftir (`aria-hidden`); anlam taşıyorsa `label` verin. Eski `pose="blink"` idle döngüsünü oynatır. Reduced-motion'da ilk kare sabit görünür.

Paylaşılan yerlerde kullanılanlar: `EmptyState` (varsayılan `sleep`; `pose="idle"` da uyuyan Qelvin'e döner), `Toast` (pending `walk`, ok `celebrate` bir kez, err `sad`), footer'ın üst kenarında yürüyen Qelvin, 404 (`think`), admin kapısı yüklenirken `<Loading/>`, mint kutularında cüzdan limiti notu (`shield`, `WalletCapNote`), item fiyat panelinde eylem butonlarının solunda kar çıkıntısı üstünde 40px Qelvin, ana sayfa partner notunun üst kenarında düşünen Qelvin.

**Footer yürüyüşü:** Qelvin yalnız footer ekrana girdiğinde yürümeye başlar, soldan 24px ile sağdan 24px arasında gidip gelir (ekrandan taşmaz). Footer göründüğünde sayfada ekranda başka bir Qelvin varsa (boş durum, yükleniyor, 404) yürüyen Qelvin gizlenir; iki maskot aynı anda yarışmaz.

Sayfaların ekleyebileceği maskot anları (sayfa sahipleri için öneri):
- **Ana sayfa / Koleksiyon mint kutusu:** mint onaylanınca önizlemeyi `<Celebrate qelvin>` ile sarın (`key` değiştirerek tekrar oynatılır).
- **Vault başlığı:** avatar yoksa `pose="idle"`, Security sekmesi ve recovery akışında `pose="shield"`.
- **Studio kapalı ekranı:** mevcut `idle.png` + `blink.png` yerine `<Qelvin pose="idle" size={120} />`; launch başarısında `celebrate`.
- **Koleksiyon grid'i "sonuç yok":** `EmptyState pose="think"`.
- **Item sayfası satın alma başarısı:** `Celebrate`.
- **Admin "Open launchpad" onayı:** `pose="shield"`.

## 6. Bileşenler ve durumlar

React karşılıkları: `Button`, `IconButton`, `Badge`, `OfficialBadge`, `Seal`, `RankChip`, `NftCard`, `DropCard`, `Stat`, `Progress`, `Tabs`, `Seg`, `Input`, `PriceInput`, `Toggle`, `Checkbox`, `FilterSidebar`, `FilterChip`, `Toolbar`, `DataTable`, `Sparkline`, `Modal`, `Sheet`, `Toast`, `Skeleton`, `EmptyState`, `AccountPill`, `Header`, `BottomTabBar`.

**Button (`.btn`)** — boylar `sm` 32 / varsayılan 40 / `lg` 48; piksel çerçeve (§3a).
| Varyant | Görünüm |
| --- | --- |
| `primary` | Qelvin turuncusu, mürekkep metin, koyu kontur, alt bevel. Bölge başına bir tane. |
| `secondary` | `--night-3` üstünde buz çerçeve |
| `ghost` | yalnız metin `--text-2`, hover'da çerçeve |
| `gold` | altın dolgu, mürekkep metin; yalnız admin/ev koleksiyonu eylemi |
| `danger` / `danger-ghost` | kırmızı dolgu + mürekkep metin / kırmızı çerçeve; Open launchpad, Cancel listing, Remove |

Durumlar: hover (2 adımda 2px kalkar, alt kenar uzar, çerçeve `--frame-3`), active (2px basar, bevel incelir, 60ms), focus-visible (4px dışarıda 2px camgöbeği `outline`), loading (etiket korunur, solda üç bloklu piksel spinner, `aria-busy="true"`, tıklanamaz), disabled (düz `--night-2`, `--text-3`, hareket yok, `aria-disabled`, tooltip ile nedeni: "Not enough ETH").

**Input (`.input`)** — 44px (sm 36), `rgba(6,9,20,.55)` gömük zemin, `--line-2` kenar, `--r-md`. hover `--line-3`; focus buz kenar + `--focus-halo`; error kırmızı kenar + kırmızı hale + altında 12px `.hint.err`; disabled %50. Ön ikon ve son ek (`ETH`, mono). **PriceInput** 52px, 20px rakam, altında hızlı çipler (Floor, Last sale, Top trait) ve canlı ipucu ("36% above floor" aurora; "20% below floor" turuncu; floor'un 0.5×'inden az veya 3×'inden fazlaysa turuncu uyarı satırı — aşı: Pixel Pro).
Ayrıca: `Checkbox` 18px (açıkken buz), `Toggle` 36×20 yaylı topuz, `Seg` (Trending/Top, zaman aralığı, yoğunluk), `Select`.

**NftCard (`.card`)** — kare medya `--bg-3` zemin, `--r-lg`. Meta: ad (14/600) + sağda rank çipi (aşı: Aurora; görselin üstünde değil, meta satırında okunaklı), fiyat (15/700) veya "Not listed" (13/500 `--text-3`), son satış (12 `--text-3`). Overlay: favori (hover'da sağ üst).
Durumlar: varsayılan · hover/focus-within (`lift` + `zoom` + `quick-buy` çubuğu: "Buy now" + sepet ikonu) · seçili (`--glow-ice`, sağ üstte tik) · sahibi (quick-buy yerine "List") · listelenmemiş (quick-buy yok) · yükleniyor (skeleton: kare + 3 çubuk %60/40/70) · satın alındı-bekliyor (medya üstünde ince ilerleme). Yoğunluk: 5 sütun (varsayılan), 7 sütun (dense), liste satırları.

**DropCard** — 3 karo kapak (16:7), 40px avatar kapağa taşar, ad + mühür, yaratıcı, durum rozeti (Live / tarih), ince progress, Price / Minted satırı. Hover: `lift`.

**Stat** — değer 20/700 + küçük birim, altta 12/500 `--text-3` anahtar; ilk görünümde `ticker`.

**Badge** — 20px piksel çerçeveli etiket, Silkscreen büyük harf. `neutral`, `live` (aurora + yanıp sönen 4px piksel), `soon` (turuncu), `ice` (bilgi), `gold`, `danger`, `pq` (aurora, kalkan ikonu: "PQ vault active"). **OfficialBadge**: altın çerçeve, piksel altın mühür + Silkscreen "OFFICIAL" + adımlı piksel ışık geçişi. Ev koleksiyonu adının yanında; tablolarda ve item sayfasında yalnız seal. Kullanıcı ayarlayamaz; kontrat adresi ile sabitlenir. **RankChip**: koyu çerçeveli çip, Silkscreen "RANK 77", top-10 altın çerçeve. **FilterChip**: `Trait  Value  ×`.

**Tabs** — 15/600, sayı `--text-3`; aktif `--text` + 2px beyaz çubuk (header nav'da aurora gradyan çubuk). Klavye: ok tuşları ile gezinme, `role="tablist"`.

**DataTable (`.tbl`)** — sayısal sütunlar sağa, kimlik sütunları sola; başlık 12px; satır 12px dikey dolgu; yuvarlak hover satırları, zebra yok; `lined` varyantı (aktivite). Koleksiyon hücresi: sıra, 44px thumb, ad, mühür. Değişim sütunu aurora/kırmızı/`--text-3`. 7 gün sparkline 96×28, 1.6px, değişimle aynı renk. Mobilde düşük öncelikli sütunlar gizlenir (`.hide-m`).

**FilterSidebar** — 272px, tab çubuğunun altında sticky, kendi kaydırması. Bölümler `<details>`: Status (All items / Buy now karoları), Price (min–max + Apply), Traits (katman başına satır + değer sayısı; açık katmanda arama + checkbox satırları: 22px trait swatch, ad, adet, % — aşı: Pixel Pro). Aktif filtreler gridin üstünde çip + "Clear all". Toolbar'daki Filters butonu daraltır (grid +1 sütun, `width` 260ms `--ease-out`). <1100px: alttan açılan Sheet.

**Toolbar** — sticky (`--z-sticky-toolbar`): Filters (sayaçlı), canlı sonuç sayısı ("Live · 236 results"), token ID ile arama, sıralama (Price low→high, high→low, Recently listed, Rarity), yoğunluk seg.

**Modal** — 480px, `--night-2`, `--frame-2` çerçeve + 6px sert kenar. Başlık şeridi `--night-3` (Pixelify 20 + kapatma IconButton) · gövde · alt (Cancel secondary + primary, eşit genişlik). Scrim: bulanıklık yok, 2×2 ordered dither; açılış 4 adımda. Esc ve scrim tıklaması kapatır (imza beklerken scrim kapatmaz); odak hapsi; açılışta ilk odak fiyat inputu (list) veya birincil buton (buy); kapanınca odak tetikleyiciye döner. `role="dialog"`, `aria-modal`, `aria-labelledby`. Mobilde tam genişlik alt Sheet.

**Toast** — yalnız işlemler için (cüzdan bağlama, anahtar açma gibi tx'siz eylemler toast göstermez, header hapı güncellenir; 1.5s'den uzun süren PQ hazırlığı ve tüm hatalar yine görünür). Masaüstünde sağ üstte header'ın altında (`top: header + 16px`), içerik panellerinin alt köşesini örtmez; mobilde altta tam genişlik, bottom bar'ın üstünde, 360px, piksel çerçeveli `--night-2` (çerçeve türe göre buz/aurora/kırmızı), solda 40px Qelvin (pending `walk`, ok `celebrate`, err `sad`). Tipler: pending (spinner, buz; 3 parçalı adım ölçeri: Wallet → Submitted → Confirmed, Silkscreen 9px, tek satır), success (aurora tik, explorer linki, 6s `drain` ile kapanır), error (kırmızı, sade neden + Retry, kendiliğinden kapanmaz). Aynı tx toast'u yerinde güncellenir. İçerik alanını kapatmaz: header/ana CTA'nın üstüne gelmez. `aria-live="polite"` (error: `assertive`).

**Skeleton** — `--night-3` blok + 1.6s, 10 adımlı buz `shimmer`. Sayfa ya da panel çapında bekleme için `<Loading/>` (yürüyen Qelvin). 300ms'den uzun her ağ okuması için. İçerik alanında spinner yok. Tablolar 5 hayalet satır.

**EmptyState** — ortalı, 120px (compact 80px) Qelvin sprite'ı (varsayılan `sleep`), Pixelify Sans 20 başlık, tek satır yardım, tek eylem. Örnekler: "No penguins match these filters" → Clear filters; "Your vault is empty" → Mint Genesis; "No listings yet" → List an item.

**Progress** — 10px gömük çerçeveli iz, aurora dolgu üstünde adım adım kayan dikey piksel şeritler + 2px açık üst ışık, `fill` 4 adımda. `ice` varyantı (mint dışı ilerleme), `thin` 6px (yan panel), `pixel` 12px segmentli (Studio kapalı, adım sayısı `--ease-step-4` ile dolar). Altında meta: "1,284 / 2,048 minted" solda, yüzde sağda. `role="progressbar"` + `aria-valuenow/max`.

**AccountPill** — PQ durum noktası (aurora: aktif, turuncu: "PQ setup"), bakiye (tabular), Genesis avatarı. Tıklayınca menü: Vault, Copy address, Switch wallet, Disconnect.

## 7. Hareket kataloğu

İki hız var: arayüz geri bildirimi için hızlı ease-out (120–200ms), piksel anları için `steps()`. Döngüler yalnızca maskot, arka plan ve canlı rozetlerde; okuma alanlarında döngü yok.

| Ad | Tetik | Süre | Easing | Ne yapar | Reduced-motion |
| --- | --- | --- | --- | --- | --- |
| `press` | buton/ikon buton/hesap hapı `:active` | 60ms | — | 2px basar, alt kenar ve bevel incelir | renk kalır, hareket yok |
| `lift` | buton, kart hover/focus | 120ms | `steps(2)` | 2px kalkar, alt kenar 4→6px, çerçeve açılır | hareket yok |
| `page-in` | route değişimi | 200ms | ease-out | opacity + 6px yükselme | yalnız anında görünür |
| `rise` | bölüm/kart ilk görünümü | 320ms, 40ms stagger | ease-out | 8px yükselme | anında |
| `quick-buy` | kart hover/focus-within | 160ms | `steps(4)` | turuncu çubuk alttan kayar | anında görünür |
| `tick` | `Stat` değeri değişince | 240ms | `steps(4)` | değer 4px yukarıdan yerine oturur | yok |
| `ticker` | sayının ilk görünümü / güncellenmesi | 900ms | ease-out cubic (rAF) | sayılar yukarı sayar | son değer anında |
| `stripes` + `fill` | progress | şerit 1.6s döngü, dolum 600ms | `steps(8)` / `steps(4)` | dolum adım adım büyür, şeritler kayar | statik dolum |
| `tab-in` | aktif sekme çubuğu | 160ms | `steps(4)` | turuncu çubuk ortadan açılır | yok |
| `qv-play` | Qelvin sprite'ları | pozdan poza 0.64–2.4s | `steps(n)` | kare kare sprite animasyonu | ilk kare sabit |
| `waddle-across` | footer | 40s, gidip gelir | linear | Qelvin footer'ın üstünde 24px kenar boşlukları arasında yürür; footer görünmeden başlamaz | solda sabit durur |
| `official-shine` | OfficialBadge | 8s'de bir, 600ms | `steps(1)`, 6 konum | 2 sütunluk ışık çubuğu rozetin üstünden geçer; beklerken solda ve görünmez, metnin üstünde hiç durmaz | gizli |
| `drift` | arka plan + hero/banner `.aurora` | 120s×`--px` | `steps()` | aurora şeridi piksel piksel kayar | statik |
| snowfall (JS) | arka plan | 20 fps, ≤26 tane | — | 1px kar taneleri yavaşça düşer, sekme gizliyken durur | başlatılmaz |
| parallax (JS) | kaydırma | rAF | — | yıldız/aurora/dağ katmanları farklı hızda | kapalı |
| `glint-px` | Official rozeti | 4.8s döngü | `steps(12)` | 4px ışık çubuğu rozetten geçer | yok |
| `shimmer` | skeleton | 1.6s | `steps(10)` | buz şeridi geçer | statik blok |
| `blink-px` | Live rozeti, adım ölçerdeki aktif adım | 1–1.2s | `steps(1)` | piksel yanıp söner | statik |
| `pop` / `sheet-up` | modal / mobil sheet | 200ms | `steps(4)` | 8px yükselme / alttan kayma | yalnız opacity |
| `toast-in` / `drain` | toast | 320ms / 6s | `steps(4)` / `steps(30)` | giriş; 4px aurora çubuğu boşalır | yalnız görünür/kapanır |
| `just-minted` | yeni mint olayı | 480ms | `steps(4)` | yeni thumb büyüyerek oturur | anında |
| `success-burst` / `Celebrate` | mint/satın alma onayı | 720–900ms | `steps(6)` / `steps(9)` | önizleme çevresinde kar ve konfeti pikselleri saçılır (+ `celebrate` Qelvin) | gizli |
| `bob-px` | `bob` sınıfı | 2.4s | `steps(2)` | 4px iki adımda süzülme | statik |

Genel: `@media (prefers-reduced-motion: reduce)` tüm animasyon/geçişleri 1ms'ye indirir; ayrıca sprite döngüleri, aurora kayması, ışık geçişleri, şeritler ve kar/patlama açıkça kapatılır. JS tarafında `useReducedMotion()` ile `ticker`, snowfall ve parallax hiç başlatılmaz. Hiçbir bilgi yalnızca hareketle verilmez.

## 8. Global çerçeve

- **Header** (sticky, 64px, düz `--night-1`, altta 2px `--frame-1` + 2px `--ink` çizgi ve altından sarkan piksel buz sarkıtları `icicles.png`): logo (mark + Pixelify "Qwaddle") · arama (max 520px, `/` kısayolu, sonuçlar: Collections / Items / Accounts gruplu dropdown) · nav: Explore, Create (Studio kapalıyken kilit ikonu), Vault, Admin (yalnız admin cüzdanı) · bildirim · AccountPill. Aktif nav: 4px turuncu piksel çubuk; Admin linki altın.
- **Mobil (<640)**: logo mark + arama ikonu (tam ekran sheet açar) + avatar. Nav, alt tab çubuğuna taşınır (Explore, Create, Vault, Account; 64px, düz `--night-1`, aktif sekmede üstte 4px turuncu çubuk, `env(safe-area-inset-bottom)`).
- **Footer**: üst kenarında yürüyen Qelvin; logo, tek satır tanım ("Pixel penguins, held in a hash-based signature vault. Robinhood Chain testnet."), Docs / Contracts / Terms / X / Status.
- **Bağlı değil durumu**: AccountPill yerine "Connect wallet" primary sm buton.
- **Yanlış ağ**: header altında turuncu tam genişlik şerit "Switch to Robinhood Chain testnet" + buton.

## 9. Sayfa yerleşimleri

Not: aşağıdaki yerleşim notları Frost Glass döneminden kalmadır. "glass" geçen yerler artık düz `--night-2` piksel çerçeveli paneldir (`.panel` / `.px-frame.raised`), "mor" geçen yerler altındır; renk ve çerçeve için §3–§3a geçerlidir.

Kırılım noktaları: **masaüstü ≥1100**, **tablet 640–1099**, **mobil <640**; içerik max 1440, gutter 32/20/16. Bölümler arası 56px (mobil 40), bölüm başlığından içeriğe 20px.

### Ana sayfa (`/`)
1. **Satır 1**: `1fr | 384px`.
   - Sol, **Official Genesis hero** (468px yükseklik, `--r-2xl`): `hero.png` arka plan + `aurora` + soldan sağa koyulaşan gölge. Kicker "OFFICIAL COLLECTION", Pixelify başlık "Qwaddle Genesis", OfficialBadge + "by Qwaddle · 32×32 on-chain", 2 satır açıklama; glass **mint kutusu**: Mint price · Minted (ticker) · Per wallet, phase etiketi + progress + yüzde, miktar stepper + "Mint 2 · 0.02 ETH" (primary) + "View collection" (secondary). Sağ üst "Minting now" live rozeti; sağ alt "Just minted" şeridi penguenlerin önündeki karda (son 4 mint thumb, `just-minted`; yalnız en az bir mint varsa, thumb yüklenirken çerçeveli iskelet).
   - Sağ, **yan panel**: başlık "Partner drops" + See all. Satırlar: 48px thumb, ad + verified, yaratıcı · fiyat, durum rozeti, ince progress ya da başlangıç zamanı. Altta kilitli not: "Creator Studio opens to everyone after the Genesis mint."
   - **Açılış öncesi (henüz partner yok) durum** (aşı: Aurora/Pixel Pro): panel boş liste göstermez; Qelvin idle + "Community drops open after Genesis" + 3 adımlı mini zaman çizelgesi (Genesis mint [now] → Creator list → Open to everyone) + Genesis istatistikleri (Owners, Floor, Listed). Partner eklendikçe satırlar üstte belirir.
2. **Trending / Top tablosu**: Seg (Trending | Top) + zaman (1h, 6h, 24h, 7d, All) + View all. Tek tablo (bölünmüş iki tablo değil): #, Collection, Floor, 24h change, Volume, Owners, Items, Listed %, Last 7 days. Genesis satırında Official seal.
3. **Minting now**: 4 DropCard (Genesis dahil, Genesis ilk sırada).
4. **Freshly listed · Qwaddle Genesis**: 6 NftCard + Browse all.
5. **"Every item lives in your vault" bandı** (aşı: Aurora): Qelvin kalkan pozu + 3 numaralı adım (Mint or buy → Sign with your PQ key → Withdraw any time). Sade dil, iddia yok.
- Tablet: yan panel hero'nun altına, DropCard 2 sütun, listing 3 sütun. Mobil: hero yığılır (sanat üstte %40, içerik altta), mint butonu tam genişlik; yan panel tam genişlik; tablo yalnız Collection/Floor/24h; DropCard yatay snap karusel; listing 2 sütun.

### Koleksiyon (`/collection/:address`)
- Banner sabit 5:1 (en fazla 300px), mobil 160px; ayrıntı 3c. Kimlik banner'a her durumda 60px biner (mobil 40px), başlık satırı `align-items: start` (mint başarısı kutuyu uzatınca avatar kaymaz): 120px avatar (mobil 88), Pixelify ad + seal + OfficialBadge, meta satırı (By Qwaddle · Robinhood Chain · Fully on-chain art · Creator earnings X%), 3 satır açıklama + "See more".
- Sağda **mint kutusu** (yalnız mint canlıyken; glass, 340px): Minting now rozeti + phase, fiyat, progress, "You minted 1 / 5", stepper + "Mint N · X ETH", faz şeridi (Allowlist Ended / Public Live — aşı: Pixel Pro), not "Minted straight into your vault." Mint bitince kutu kalkar, istatistik satırı genişler.
- **İstatistik satırı**: Floor price · Total volume · Listed % · Owners (unique %) · Items · Creator earnings. Mint kutusu varken sol sütunda, açıklamanın altında 3×2; yoksa tam genişlik 6 sütun.
- **Cüzdan limiti**: limit dolunca stepper ve pasif buton yerine çökük çerçeveli not: kalkanlı Qelvin 40px + "You minted the max 3 per wallet" + "Open vault" (secondary). Ana sayfa mint kutusu aynı bileşeni (`WalletCapNote`) kullanır.
- **Yüzde**: tek biçimlendirici `mintedPct` (`components/core.tsx`): 0.1'in altı "<0.1%", üstü tek ondalık. Home, Collection, Admin ve Studio aynı değeri gösterir. `Progress` sıfırdan büyük her değere en az bir piksel hücresi (4px) dolgu verir.
- **Mobil**: tabs/toolbar çubuğu ekranın alt 200px'inden geçerken sticky mint çubuğu aşağı çekilir; altta en fazla iki sabit katman kalır.
- **Sticky çubuk**: tabs Items (sayı) / Activity / About + Toolbar.
- **Gövde**: `272px | 1fr` → FilterSidebar + aktif çipler + grid (5 sütun; sidebar kapalıyken 6; dense 7; liste modu tablo). Sonsuz kaydırma: alt satıra skeleton kartlar.
- **Activity tab**: düz `--night-2` panel içinde (arka plan satırların arkasından görünmez) `lined` tablo; "Cancelled" olayı nötr (kırmızı değil) (Event ikonu+adı, Item, Price, From, To, Time, explorer linki) + olay tipi çipleri (Sales, Listings, Transfers, Mints).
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
  - **Fiyat paneli düzeni**: başlık şeridinden hemen fiyat satırına (16px). Floor yoksa büyük fiyat yerine tek satır: "No active listings in this collection yet." Qelvin (40px) butonların solunda kar çıkıntısının üstünde durur.
  - **Traits**: 5 sütunlu karo (tablet 3, mobil 2): katman (12 `--text-3`), değer (14/600), "9.4% have this" + meter, trait floor (aşı: Aurora); %9 altı "Rare" altın etiket. Başlıkta "Rarity rank #77 of 2,048". **Erken mint kuralı** (`rarityReady`): en az 100 item ve arzın %10'u mint edilene kadar rank çipleri ve "Rare" etiketleri gizli, paylar "1 of 3 minted" biçiminde, başlıkta "Rarity settles as more mint".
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
3. **Teslimat** (aşı: Aurora): Delivered to "Your PQ account #12" · Paying from `0x3f2a…9c41 · 0.84 ETH` (mono).
4. Onay kutusu: "I understand on-chain purchases are final." (işaretlenmeden birincil pasif).
5. Ne olacak: 1 Confirm the payment in your wallet → 2 Item lands in your vault after 1 confirmation.
6. Alt: [Cancel, ghost] [**Confirm purchase**, primary, genişler]. Onay kutusu işaretlenmeden Confirm turuncu kalır (%45 opaklık, çerçeve var, kenar yok); hiyerarşi tersine dönmez. Tüm diyaloglarda aynı sıra.
- **Hesap adı**: her görüntüde tek biçim "PQ #N" (izleyicinin kendisiyse "your PQ #N"): vault başlığı "PQ #2", koleksiyon "By PQ #2", item "Owned by PQ #4", diyalog "Seller · PQ #4". "PQ account number" yalnız kendini açıklaması gereken form etiketinde kalır; `aria-label` açıklayıcıdır ("PQ account 2"). Yetersiz bakiye: buton "Not enough ETH" pasif + ipucunda eksik tutar. Fiyat değişmiş/satılmışsa: turuncu uyarı + yeni fiyat, onay tekrar istenir.

### Studio — kapalı (`/create`)
Görünürlük kuralı: bağlı cüzdan admin veya allowlist'teyse editör yüklenir; değilse bu kapı gösterilir; cüzdan bağlı değilse aynı kapı + "Connect wallet".
- Arka planda gerçek Studio düzeni bulanık ve etkileşimsiz hayalet olarak durur (Frost'taki gibi, ama okunur parlaklıkta: blur 6px, opaklık .55).
- Ortada 760px glass kapı kartı, iki sütun (aşı: Pixel Pro/Aurora):
  - Sol 300px illüstrasyon: aurora gökyüzü, buz duvarı + kilit, Qelvin (`qelvin-idle` + `bob`), `snowfall`.
  - Sağ: rozetler "Studio is closed" (scarf) + "Genesis minting" (live); Pixelify başlık **"The launchpad opens after the Genesis mint"**; tek satır neden ("We're minting our own collection before anyone else launches, so the marketplace, the vault and the fees are proven with real use."); `pixel` progress "1,284 / 2,048 minted"; 3 adımlı zaman çizelgesi (Genesis mint [Now] → Allowlisted creators [Allowlist, buz mavisi + kilit, "Running alongside"] → Open to everyone [Later]; yalnız bir adım "Now"); Mint Genesis (primary) + Browse the marketplace (secondary).
- Kartın altında **cüzdan durum satırı** (aşı: Pixel Pro): avatar + "Connected as 0x7a3…c91e · not on the creator allowlist yet" + Apply for the creator list + Switch wallet.
- Altında "Coming to Studio" 3 özellik kartı (Draw or upload layers · Set supply, price, earnings · Mint into vaults).
- Mobil: kart tam genişlik, illüstrasyon üstte 200px, zaman çizelgesi dikey.

### Admin (`/admin`, yalnız admin cüzdanı; diğerleri için route 404 gibi davranır, nav'da görünmez)
- `220px | 1fr`. Sol nav: Launch control, Genesis mint, Creators (sayı), Fees & treasury, Admin role (bekleyen sayısı).
- Başlık: kicker "ADMIN", "Launch control", "Every action here is an on-chain transaction from the admin wallet.", sağda admin cüzdan hapı (gold).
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
- **Odak**: her etkileşimli öğede `:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }` (camgöbeği `#3ff0ff`); çerçeveli kontrollerde halka çerçevenin dışında, 4px ofsetle; inputlarda `--frame-3` çerçeve + aynı halka. Odak asla yalnız renkle kaybolmaz; kart odaklanınca `lift` + quick-buy görünür.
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
