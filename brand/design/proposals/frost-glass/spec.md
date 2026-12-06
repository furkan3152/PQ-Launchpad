# Qwaddle UI direction: Frost Glass

A clean, scan-first marketplace (OpenSea / Magic Eden clarity) dressed in a polar-night identity.
Pixel art is the *content* and the *brand accent*; everything that you read or operate is crisp sans-serif.

Files in this folder

| File | What it shows |
| --- | --- |
| `frost.css` | The whole token set + component styles as plain CSS custom properties (drop-in starting point for `app/src/styles.css`). |
| `frost.js` | Mockup helpers only: icon sprite, header/footer, number ticker. |
| `home.html` / `home.png` / `home-mobile.png` | Home: Official Genesis hero, partner-drop rail, trending table, minting now, fresh listings, tx toast. |
| `collection.html` / `collection.png` | Collection page: banner, identity, mint box, stats, sticky tabs + toolbar, filter sidebar, grid with hover quick-buy and skeletons. |
| `item.html` / `item.png` | Item page (visitor view; `?as=owner` for the owner view; `?modal=buy` opens the buy modal, see `item-modal-buy.png`). |
| `item-list-modal.html` / `item-list-modal.png` | Owner view with the List-for-sale modal open. |
| `studio-gated.html` / `studio-gated.png` | Create while the launchpad is closed. |
| `admin.html` / `admin.png` | Admin launch control. |
| `assets/` | Sample Genesis renders produced with `brand/genesis/genesis.py` (`random_token`) and sample partner-collection tiles cropped from trait layers. All numbers in mockups are sample data and are labelled as such in the footer. |

---

## 1. Design principles

1. **Content first, chrome quiet.** Penguins are loud pixel art; the UI around them is calm: dark neutral surfaces, one accent, thin 1px lines. If a frame competes with the art, remove it.
2. **One glance, one decision.** Every screen has a single primary action in ice blue (Mint, Buy now, List for sale, Review and sign). Everything else is secondary or ghost. Numbers that drive decisions (price, floor, progress) are the largest text in their block.
3. **Pixel is a spice, not the meal.** Press Start 2P appears only in brand moments: logo, section kickers, rank chips, the Official badge, step numbers. Never in body copy, buttons, tables or inputs.
4. **Motion explains state.** Animation is used for feedback (lift, press, progress fill, ticker), loading (shimmer) and atmosphere in exactly one place per page (aurora on the hero/banner). No looping motion inside reading areas.
5. **Official is unmistakable.** The house collection gets the violet "scarf" seal and the Official pill everywhere it appears; partner collections get the ice "verified" seal. Nothing else uses violet as a fill.

---

## 2. Color tokens

All values are in `:root` in `frost.css`. Contrast ratios measured against `--bg-0` (#060914) unless stated.

### Surfaces (polar night)

| Token | Hex | Use |
| --- | --- | --- |
| `--bg-0` | `#060914` | Page background |
| `--bg-1` | `#0b1022` | Sunken areas, footer |
| `--bg-2` | `#10172e` | Cards, panels |
| `--bg-3` | `#172140` | Raised: chips, selected nav, image placeholders |
| `--bg-4` | `#1e2a50` | Active segment, highest raise |
| `--glass` | `rgba(16,23,46,.62)` + `backdrop-filter: blur(16px) saturate(130%)` | Frosted panels over imagery (mint box, header, toasts) |
| `--line` / `--line-2` / `--line-3` | `rgba(160,200,255,.09/.16/.28)` | Hairlines: default / hover & inputs / focus-adjacent |

Panels use a subtle vertical gradient `rgba(23,33,64,.55) -> rgba(16,23,46,.55)` so they read as ice slabs rather than flat boxes.

### Text

| Token | Hex | Contrast | Use |
| --- | --- | --- | --- |
| `--text` | `#eef4ff` | 18.0 (16.1 on bg-2) | Primary text, numbers |
| `--text-2` | `#a8b5d4` | 9.7 (8.6 on bg-2) | Secondary copy, descriptions |
| `--text-3` | `#7a87aa` | 5.4 (4.96 on bg-2, 4.4 on bg-3) | Labels, meta, timestamps. On `--bg-3` use for 13px+ only. |
| `--text-inv` | `#051022` | 11.3 on `--ice` | Text on ice buttons |

### Brand accents (from the logo palette)

| Token | Hex | Contrast | Role |
| --- | --- | --- | --- |
| `--ice` | `#8ccfff` | 11.8 | Primary action, links, focus ring, selected states |
| `--ice-2` / `--ice-3` | `#5fb4f5` / `#2d7fd0` | | Toggle-on, meters, pressed |
| `--scarf` | `#a57bff` | 6.5 | Official / house brand only (seal, kicker, rare-trait meter) |
| `--scarf-2` | `#7c4dff` | | Gradient start for progress |
| `--aurora` | `#38f2c0` | 13.8 | Live, success, positive change, PQ vault status |
| `--aurora-2` | `#29c7ff` | | Gradient mid |
| `--feet` | `#ff9a3c` | 9.4 | "Soon", pending, warning |
| `--danger` | `#ff5f7e` | 6.8 | Errors, destructive, negative change |
| `--gold` | `#ffd24a` | | Top-10 rank chips only |

Each accent has a `*-wash` token (accent at 10-14% alpha) for badge and callout backgrounds.

Gradients:
- **Progress / aurora:** `linear-gradient(90deg, #7c4dff, #29c7ff 60%, #38f2c0)`.
- **Primary button:** `linear-gradient(180deg, #a9ddff, #7fc6ff)` with 1px white inner top highlight.
- **Official seal:** `#c3a6ff -> #8a5cff -> #5fb4f5` diagonal.

Rules: white on violet buttons uses `#8f63ff -> #7446e8` (5.5:1). White on danger uses `#e0506e -> #c93a5a` (5.0:1). Never place `--text-3` on imagery; use `--text` on a glass panel.

---

## 3. Typography

Packages (self-hosted, CSP `font-src 'self'`):

| Role | Family | npm | Weights |
| --- | --- | --- | --- |
| UI + body | Inter | `@fontsource-variable/inter` (5.x, verified with `npm view`) | 400-700 variable |
| Display (headings 24px+) | Inter Display (Inter's `opsz` axis) | same package (`font-variation-settings: "opsz" 32`) | 600, 700 |
| Addresses, hashes | JetBrains Mono | `@fontsource/jetbrains-mono` | 400, 500 |
| Brand moments | Press Start 2P | `@fontsource/press-start-2p` (already installed) | 400 |

VT323 is retired from the UI. Mockups load Inter / JetBrains Mono from locally installed system copies and Press Start 2P from `node_modules/@fontsource/press-start-2p`.

Enable `font-feature-settings: "cv11", "ss01"` (single-storey a, open digits) and `font-variant-numeric: tabular-nums` on every number that can change.

| Token | Size / line-height | Weight | Letter-spacing | Use |
| --- | --- | --- | --- | --- |
| `.h-xl` | 44 / 1.05 | 700 display | -0.02em | Home hero title (30 on mobile) |
| `.h-lg` | 32 / 1.12 | 700 display | -0.02em | Page titles (24 on mobile) |
| `.h-md` | 24 / 1.2 | 700 display | -0.02em | Section titles |
| `.h-sm` | 18 / 1.3 | 600 | -0.01em | Panel and modal titles |
| price-xl | 34 / 1 | 700 display | -0.02em | Item price |
| stat | 18-20 / 1.2 | 700 | -0.01em | Stat values; unit in 13px 600 `--text-2` |
| body | 14 / 1.5 | 400-500 | 0 | Default |
| body-lg | 15 / 1.55 | 400 | 0 | Hero descriptions |
| label | 12-13 / 1.4 | 500 | 0.01em | Stat keys, table headers |
| button | 14 (15 for lg) | 600 | -0.005em | |
| kicker (pixel) | 9 / 1 | 400 | 0.06em, uppercase | Section kickers with 6px glowing square |
| rank (pixel) | 8 / 1 | 400 | 0.02em | `#77` chips on cards |
| official (pixel) | 7.5 / 1 | 400 | 0.06em | Official pill |

---

## 4. Spacing, layout, radii, borders

- **Base unit 4px.** Scale: `--s-1` 4, `--s-2` 8, `--s-3` 12, `--s-4` 16, `--s-5` 20, `--s-6` 24, `--s-8` 32, `--s-10` 40, `--s-12` 48, `--s-16` 64.
- **Page:** max width 1440, gutters 32 (20 under 1100px, 16 under 640px). Sections are separated by 56px (40 mobile). Section header to content: 20px.
- **Grid gaps:** cards 14-16px, panels 20px.
- **Radii:** `--r-xs` 6 (skeleton bars, rank chips), `--r-sm` 8 (small buttons, filter options), `--r-md` 12 (buttons, inputs, table rows), `--r-lg` 16 (cards, panels), `--r-xl` 20 (modals), 24 (hero, art frame), pill 999 (badges, account pill).
- **Borders:** always 1px, always a `--line*` token. Focus: border `--ice` + `0 0 0 4px rgba(140,207,255,.14)` ring. Selected card: `--glow-ice`.

## 5. Elevation

| Token | Value | Use |
| --- | --- | --- |
| `--e-1` | inset top highlight + `0 1px 2px rgba(0,0,0,.35)` | Panels, segments |
| `--e-2` | `0 8px 24px -8px rgba(0,0,0,.55)` | Dropdowns, popovers |
| `--e-3` | `0 24px 60px -16px rgba(0,0,0,.7)` | Hero, modal, toast, art frame |
| card hover | `0 18px 40px -18px rgba(0,0,0,.9)` + 1px ice ring at 14% | Card lift |
| `--glow-ice` | 1px ice ring + soft ice glow | Selected / current step |

Depth is expressed by lighter surface + shadow, never by heavier borders.

## 6. Iconography

- **Line icons, 24px grid, 1.75 stroke, round caps/joins**, drawn at 18px (14 small, 22 large). Production: `lucide-react` (tree-shaken, same visual language as the sprite in `frost.js`).
- Icons are always `currentColor`; color comes from context (`--text-2` default, accent in callouts).
- **Seals are the only filled icons:** Official seal (violet gradient, white check) and Verified seal (ice gradient, navy check). 18px inline after names; 26px next to page titles.
- Pixel art is never used as UI icons. Qelvin poses appear only in empty / gated states.
- All pixel art: `image-rendering: pixelated`, scale by integer factors when possible, never `object-fit: cover` crops that cut faces in cards (cards are square, art is square).

---

## 7. Motion system

Durations: `--dur-1` 120ms (press, row hover), `--dur-2` 180ms (color, border, toggles), `--dur-3` 260ms (card lift, modal, quick-buy slide), `--dur-4` 420ms (image zoom, toast), `--dur-5` 700ms (page entrance, progress fill).
Easings: `--ease-out` `cubic-bezier(.22,1,.36,1)` default; `--ease-in-out` `cubic-bezier(.65,0,.35,1)` for loops; `--ease-spring` `cubic-bezier(.34,1.56,.64,1)` for toggles and toasts only.

| Name | What it does | Where | Spec |
| --- | --- | --- | --- |
| `rise` | fade + 12px up | Page sections, cards, table rows on first paint | 700ms ease-out, stagger 45ms via `--i` (cap stagger at 12 items) |
| `lift` | translateY(-4px), stronger shadow, ice ring | Cards, drop cards, traits (-2px) | 260ms ease-out on hover/focus-visible |
| `zoom` | image scale 1.06 | Card media on hover | 420ms ease-out, clipped by card |
| `quick-buy` | Buy now bar slides up from card bottom | NFT cards with a listing | 260ms ease-out |
| `aurora` | blurred green/cyan/violet bands drift and breathe | Home hero, collection banner only | 14-16s ease-in-out infinite, `mix-blend-mode: screen` |
| `heroIn` | banner settles from scale 1.06 | Hero/banner image | 1.4s ease-out once |
| `glint` | diagonal light sweep | Item art frame | 5s loop, 30% duty |
| `shimmer` | gradient sweep | Skeletons | 1.4s linear infinite |
| `fill` + `sheen` | progress bars grow from 0, then a light sheen passes | All progress bars | 700ms fill; sheen 2.6s loop |
| `ticker` | numbers count up with ease-out cubic | Mint counts, floor, volume, price | 900ms, JS `requestAnimationFrame`, tabular nums prevent jitter |
| `pulse` | dot opacity | `Live` badge dot | 1.6s loop |
| `pop` | modal fade + 10px up + scale .97 -> 1 | Modals (scrim fades 260ms) | 260ms ease-out |
| `toastIn` / `drain` | toast springs in; 2px bar drains to auto-dismiss | Toasts | 420ms spring; 6s drain |
| `bob` | 6px float | Qelvin on gated / empty states | 3-3.2s loop |
| press | translateY(1px) scale(.99) | All buttons | 120ms |

**Reduced motion** (`prefers-reduced-motion: reduce`): all animations collapse to 1ms and run once; no lift, no zoom, no aurora drift, no ticker (final value rendered immediately), shimmer becomes a static `--bg-3` block. Color/opacity state changes remain.

---

## 8. Component inventory

### Buttons (`.btn`)
| Variant | Look | States |
| --- | --- | --- |
| `primary` | Ice gradient, navy text, glow shadow | hover: lighter + bigger glow; active: press; focus-visible: 2px `--ice` outline offset 2px; loading: label hidden, 16px spinner; disabled: 42% opacity, no shadow |
| `secondary` | 6% white fill, `--line-2` border | hover: 10% fill, `--line-3` |
| `ghost` | text only `--text-2` | hover: 5% fill, `--text` |
| `violet` | Official actions (admin, house promos) | as primary |
| `danger` / `danger-ghost` | Destructive (Open launchpad, Cancel listing, Remove) | disabled until confirmation is satisfied |
Sizes: `sm` 32px, default 40px, `lg` 48px. One primary per view region.

### Inputs (`.input`)
44px (36 `sm`), sunken `rgba(6,9,20,.55)`, `--line-2` border, 12px radius. States: hover `--line-3`; focus ice border + 4px ring; error danger border + ring + `.hint.err`; disabled 50% opacity. Optional leading icon and trailing `.suffix` (ETH). Price inputs are 52px with quick-set chips (Floor, +x%, Last sale) under them.
Also: `.check` (18px rounded, ice when on), `.toggle` (36x20, spring knob), `.seg` segmented control (Trending/Top, 24h, grid density), `.select`.

### NFT card (`.card`)
Square media on `--bg-3`, 16px radius, meta block: name (14/600), price (15/700, or "Not listed" 13/500 `--text-3`), last sale (12 `--text-3`). Overlays: rank chip top-left (pixel font, gold for top-10), favorite top-right (appears on hover). States: default, hover (lift + zoom + quick-buy bar with Buy now + cart), selected (ice glow, for cart/bulk), loading skeleton, owned (small vault badge in place of quick-buy: "List"). Densities: 5 columns (default) / 7 columns (dense) / list rows.

### Stat (`.stat`)
Value 18-20/700 with unit in smaller `--text-2`; key 12/500 `--text-3` below. Values tick up on first view.

### Badges
- `.badge` neutral pill 22px.
- `.badge.live` aurora with pulsing dot. `.badge.soon` orange. `.badge.ice` info. `.badge.danger`.
- **Official badge** `.official`: violet-to-ice gradient pill, violet border, Official seal + "OFFICIAL" in pixel font 7.5px. Used next to the house collection name on hero, collection header, trending row (seal only), item page (seal only).
- **Verified seal**: ice seal after partner collection names.
- **Rank chip** `.rank`: glass chip, pixel digits.
- **Chip** `.chip`: removable active filter, `Trait  Value  x`.

### Tabs
Underline tabs (15/600) with count in `--text-3`; active = `--text` + 2px white bar. Header nav uses the same pattern with an aurora gradient bar. Segmented control for in-panel filters.

### Table (`.tbl`)
Right-aligned numeric columns, left-aligned identity columns, 12px header labels, 10-12px row padding, rounded hover rows (no zebra). `lined` variant adds hairlines for dense activity. Collection cell: index, 44px thumb, name, seal. Change column colored aurora / danger / `--text-3` for 0. 7-day sparkline 96x28, 1.6px stroke, same color as change.

### Filter sidebar
272px, sticky under the tab bar. Sections separated by hairlines, collapsible headers (chevron). Status: two-option tiles (All items / Buy now). Price: min-to-max inputs + Apply. Traits: category rows with count of values; expanded category shows search + checkbox rows with 22px trait swatch, name, count. Active filters are mirrored as chips above the grid with Clear all. Under 1100px the sidebar becomes a bottom sheet opened by the filter button.

### Modal
480px, 20px radius, gradient slab, `--e-3`. Header (title 18/600 + close icon button), body (item summary row, fields, fee list), footer (Cancel secondary + primary, equal widths). Scrim `rgba(3,5,12,.66)` + 6px blur. Esc and scrim click close; focus trapped; initial focus on the price input (list) or primary (buy).

**List for sale:** item summary with floor and last sale; price input (ETH) with quick chips and a live delta hint (`36% above floor` aurora, `below floor` orange); fee list: Listing price, Marketplace fee (1%), Creator earnings (collection royalty, read from contract), dashed divider, **You receive** (18/700). Vault note. Primary: "Review and sign".
**Buy:** item summary with price and rank; list: Item price, Network fee (est.), Delivered to (your vault + account), **You pay**; two numbered steps showing what happens next; primary "Confirm purchase".

### Toast
Bottom-right stack (full width bottom on mobile), 360px, glass, spring in, 2px drain bar. Types: pending (spinner, ice), success (check, aurora), error (alert, danger; no auto-dismiss, has Retry). Tx toasts carry a block-explorer link and update in place: Waiting for wallet -> Submitted -> Confirmed.

### Skeleton
`.sk` blocks with 1.4s shimmer. Cards render 1 media block + 3 bars (60/40/70% width). Tables render 5 ghost rows. Never show a spinner for content areas.

### Empty state
Centered, Qelvin pose (96px, bob), 18px title, one line of help, one action. Examples: "No penguins match these filters" + Clear filters; "Your vault is empty" + Mint Genesis.

### Progress bar
8px track `rgba(255,255,255,.07)`, aurora gradient fill, sheen loop. Variants: `thin` 4px (rail rows), `pixel` 10px segmented (brand moments: Studio gate).

---

## 9. Page layouts

Breakpoints: `>= 1100` desktop, `640-1099` tablet, `< 640` mobile. Header is sticky, 64px (56 mobile), glass. Header content: lockup, nav (Explore, Create with lock while gated, Vault, Admin for admin wallet only), search (`/` shortcut), notifications, account pill (PQ status dot, balance, avatar). On mobile: logo + icons; nav moves to a bottom tab bar (Explore, Create, Vault, Account); search becomes an icon that opens a full-screen sheet.

### Home (`home.html`)
- Row 1: `1fr | 384px`. Left: **Official Genesis hero** (468px, 24px radius): banner art, aurora overlay, left-to-right shade; kicker, title, Official pill + creator, description, glass mint box (price, minted ticker, per wallet, progress, Mint + View collection), "Minting now" badge, "Just minted" strip. Right: **Partner drops rail** (allowlisted creators) with status badges, mini progress, and the Studio-closed note.
- Trending / Top table with time range segments.
- Minting now: 4 drop cards (3-tile cover, avatar, verified, price, minted).
- Freshly listed Genesis: 6 cards.
- Tablet: rail drops below hero; drops 2 columns. Mobile: hero stacks (art top, content below), rail list full width, table hides volume/owners/items/sparkline, drop cards become a horizontal snap carousel, listings 2 columns.

### Collection (`collection.html`)
Banner 300px with aurora; identity overlaps banner by 96px: 120px avatar, name + seal + Official pill, meta line, description. Right: mint box (when minting is live: price, progress, quantity stepper, Mint N button, limit note). Stats row (Floor, Total volume, 24h volume, Listed %, Owners with unique %, Items). Sticky bar: tabs Items / Activity / About + toolbar (filter toggle, live result count, search by token ID, sort, density). Body `272px | 1fr`: sidebar + chips + grid. Infinite scroll appends skeleton cards. Activity tab: lined table with event filters. Mobile: mint box under identity, stats wrap 3x2, toolbar collapses to filter + sort buttons, grid 2 columns.

### Item (`item.html`)
`560px | 1fr`. Left (sticky): 24px-radius art frame with glint, rank chip, favorite + full-size buttons; Details panel (contract with copy, token ID, standard, chain, on-chain metadata, custody vault, creator earnings). Right: collection link + seal, title, owner/views/favorites, **price panel** (state header, price, actions, floor / last sale / top trait, vault note), traits grid (5 columns: category, value, % with meter, Rare tag in violet under 9%), activity table, then "More from this collection" row.
Price panel states: visitor + listed (Buy now, Add to cart); owner + listed (Edit price, Cancel listing); owner + not listed (List for sale, Transfer); visitor + not listed ("Not listed", Favorite). Mobile: single column, sticky bottom action bar with price + primary.

### List for sale modal (`item-list-modal.html`)
As section 8. On submit: modal stays open and turns into a 2-step progress (Sign with vault key -> Confirm in wallet), then a success state with the card preview and "View listing".

### Studio gated (`studio-gated.html`)
The real Studio layout is rendered as a blurred ghost behind a centered glass gate card (680px): Qelvin shield pose, violet kicker, headline "The launchpad opens after the Genesis mint", one-line reason, pixel progress bar with ticker, 3-step timeline (Genesis mint [now] -> Partner drops -> Open to everyone), Mint Genesis + Browse marketplace, and an allowlist hint. Below: three "Coming to Studio" feature tiles. If the connected wallet is the admin or allowlisted, the gate is not rendered and the editor loads. Mobile: card full width, timeline stacks.

### Admin (`admin.html`) - only rendered for the admin wallet
`220px | 1fr`. Side nav (Launch control, Genesis mint, Creators, Fees & treasury, Admin role). Header with admin wallet pill. KPI row: Genesis minted (progress, rate), mint revenue, market fees, gate state. Left column: **Launch gate** 3-state stepper (Closed -> Allowlist only -> Open, current state glowing); **Allowlisted creators** (address + label + Add; table with Remove). Right column: **Open launchpad to everyone** danger panel: irreversible warning, readiness checklist, type-to-confirm phrase, disabled danger button until matched, then a second wallet confirmation. **Admin handover**: two-step (propose -> new admin accepts), pending state with Cancel; current admin keeps rights until acceptance.

### Vault / Profile (layout spec; not mocked)
Header: avatar (owned Genesis), address with copy, **PQ account card** (glass): status (Active, aurora dot), account ID, LMS key usage meter ("used 37 of 1,024 signatures", orange under 10% remaining with a "Rotate key" action), last activity. Tabs: Collected (card grid with List quick action), Created (collections, gated until allowlisted), Listings (table: item, price, floor delta, Edit / Cancel), Activity (lined table), Wallet (ETH in vault, withdraw panel), Security (key rotation, recovery info, device list). Empty states use Qelvin poses. Mobile: PQ card collapses to a status row; tabs become a horizontal scroller.

---

## 10. Copy rules applied
English UI; no "first", "quantum-proof", "unhackable", "audited". Vault language describes behavior ("only your wallet plus your vault key can move them"), not guarantees. All numbers in these mockups are sample data; production shows real on-chain values or skeletons, never placeholders.

## 11. Implementation notes
- Copy the `:root` block of `frost.css` into `app/src/styles.css`; components map 1:1 to React components (`Button`, `Badge`, `OfficialBadge`, `Seal`, `NftCard`, `Stat`, `Progress`, `Tabs`, `Seg`, `FilterSidebar`, `Modal`, `Toast`, `Skeleton`, `EmptyState`).
- `npm i @fontsource-variable/inter @fontsource/jetbrains-mono` (Press Start 2P already present); import once in `main.tsx`. Remove VT323.
- `backdrop-filter` has a solid fallback: `@supports not (backdrop-filter: blur(1px)) { .glass { background: var(--glass-strong); } }`.
- Ticker: a 15-line hook using `requestAnimationFrame`; skip when `matchMedia('(prefers-reduced-motion: reduce)')` matches.
