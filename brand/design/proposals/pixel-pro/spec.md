# Qwaddle UI direction: pixel-pro

Committed pixel art, run like a serious marketplace. The brand lives in the art, the
display type, the stepped borders and the motion. Everything a person has to *read*
(prices, addresses, descriptions, form labels) is set in calm, plain type on a strict
4px grid with generous spacing.

Files in this folder:

| File | What it is |
|---|---|
| `pixel-pro.css` | The whole token set and every component below, as plain CSS custom properties. Port this into `app/src/styles.css`. |
| `mock.js` | Mockup helpers: 12×12 sprite icon set, shared header/footer, NFT card renderer. |
| `home.html` / `home.png` / `home-mobile.png` | Explore home, desktop and 390px mobile. |
| `collection.html` / `.png` | Qwaddle Genesis collection page. |
| `item.html` / `.png` | Item page, buyer view, with a transaction toast. |
| `item-list-modal.html` / `.png` | Item page, owner view, List-for-sale modal open. |
| `studio-gated.html` / `.png` | Create page while the studio is closed. |
| `admin.html` / `.png` | Admin launch control. |
| `assets/` | Genesis tokens rendered from `brand/genesis/traits.json` (x8, nearest neighbour), sample sprites for non-Genesis sample projects, sample data. |
| `fonts/` | woff2 files copied from the `@fontsource/*` npm packages named below. |

All numbers in the mockups are sample data and are marked "Mockup · sample data".
Other projects (Frost Sprites, Krill Club, ...) are placeholders to show the layout.

---

## 1. Principles

1. **Pixels for brand, plain type for facts.** Pixel display font only for headings,
   the wordmark and tiny uppercase eyebrows. Body copy is Inter, every number and
   address is JetBrains Mono with tabular figures. Nobody should squint at a price.
2. **Hard edges, no blur.** No border radius, no soft drop shadows, no gradients on
   controls. Depth is a 2px notched outline plus a solid offset "lip". Corners are
   notched (the corner pixel is left out), which reads as pixel art at any size.
3. **One grid.** 4px base unit, 8px rhythm, 1360px max content width, 32px gutters.
   Art is always shown at integer scale with `image-rendering: pixelated`.
4. **The house collection leads.** Qwaddle Genesis is always the largest and first
   thing on Explore, and carries the purple Official mark everywhere it appears.
   Purple (`--c-scarf`) is reserved for Official / admin, so it keeps its meaning.
5. **Motion moves in steps.** Animations use `steps()` timing so they feel like
   sprites, they are short (80 to 400ms), and every one has a job: confirm a press,
   show progress, reveal content, or give Qelvin a pulse.

## 2. Color tokens

Night surfaces with ice and aurora accents, all taken from the logo and hero palette.
Contrast ratios are against `--c-bg` unless noted (WCAG AA body text needs 4.5:1).

| Token | Hex | Use | Contrast |
|---|---|---|---|
| `--c-bg` | `#0a0f1f` | Page background | – |
| `--c-surface-1` | `#10172c` | Cards, panels, table wrapper | – |
| `--c-surface-2` | `#162040` | Inputs, hovered rows, secondary buttons | – |
| `--c-surface-3` | `#1e2a52` | Pressed / selected / track of progress | – |
| `--c-line` | `#243159` | Dividers, tab rails | – |
| `--c-line-2` | `#34437a` | Pixel outlines (default `--pb`) | 3.0:1 on surface-1 (UI component min) |
| `--c-shadow` | `#050812` | Button lip, elevation offset | – |
| `--c-text` | `#eef3ff` | Primary text | 16.9:1 |
| `--c-text-2` | `#a8b4d4` | Secondary text, labels | 8.6:1 (7.7:1 on surface-1) |
| `--c-text-3` | `#7686b0` | Meta, captions, column headers only | 5.0:1 (4.6:1 on surface-1) |
| `--c-ice` | `#7fd8ff` | Primary action, links, focus ring, selected | 11.6:1 |
| `--c-ice-hi` / `--c-ice-lo` | `#b3e9ff` / `#3b8fc4` | Primary hover / primary lip | – |
| `--c-on-ice` | `#06142a` | Text on ice | 11.8:1 on ice |
| `--c-scarf` | `#9b5cff` | Official badge, verified mark, admin, gated states | white on it 4.6:1 |
| `--c-scarf-hi` / `--c-scarf-lo` | `#b98cff` / `#6a34c9` | Hover / lip | – |
| `--c-aurora` | `#3ff0b4` | Live, mint progress, positive change, success | 11.9:1 |
| `--c-aurora-lo` | `#1a9c74` | Success outline, toggle on | – |
| `--c-feet` | `#ff9a3c` | Rare traits, top ranks, warnings, pending | 8.9:1 |
| `--c-danger` | `#ff5c7a` | Errors, negative change, irreversible actions | 6.1:1 |
| `--c-danger-lo` | `#b8304d` | Danger lip and outline | – |

Rules: green and red never carry meaning alone (always a sign `+`/`−` or a word);
`--c-text-3` is never used for anything a user must read to complete a task.

## 3. Typography

Self-hosted with `@fontsource` (CSP `font-src 'self'`):

```
npm i @fontsource/pixelify-sans @fontsource/silkscreen @fontsource/inter @fontsource/jetbrains-mono
```
Import only the weights listed (latin subset): `pixelify-sans/{600,700}.css`,
`silkscreen/{400,700}.css`, `inter/{400,500,600,700}.css`, `jetbrains-mono/{400,500,700}.css`.
These replace Press Start 2P and VT323 (both can be removed).

| Token | Family | Size / line-height | Weight | Use |
|---|---|---|---|---|
| `--t-display-xl` | Pixelify Sans | 56 / 1.0 (60 in home hero) | 700 | Home featured title |
| `--t-display-l` | Pixelify Sans | 40–48 / 1.05 | 700 | Page titles (collection, item, studio, admin) |
| `--t-display-m` | Pixelify Sans | 28 / 1.15 | 600 | Section headings |
| `--t-display-s` | Pixelify Sans | 20 / 1.2 | 600 | Card / modal headings |
| `--t-label` | Silkscreen | 10 / 1.2, uppercase, +0.08em | 400–700 | Eyebrows, badges only (never numbers longer than 2 digits) |
| `--t-body-l` | Inter | 16 / 1.55 | 400 | Ledes |
| `--t-body` | Inter | 14 / 1.5 | 400–600 | Default UI text, buttons (600) |
| `--t-body-s` | Inter | 13 / 1.45 | 400–500 | Secondary rows, hints |
| `--t-caption` | Inter | 12 / 1.4 | 400–500 | Meta, column headers |
| `--t-data-l` | JetBrains Mono | 20 (stats) – 34 (price) / 1.2 | 600 | Stats, prices |
| `--t-data` | JetBrains Mono | 14 / 1.4 | 500 | Table cells, addresses |
| `--t-data-s` | JetBrains Mono | 12 / 1.4 | 500 | Rank chips, counts |

All numeric text: `font-variant-numeric: tabular-nums` (`.num`). Addresses are always
shortened `0x7a3…c91e` with a copy icon.

## 4. Spacing, layout, borders, elevation

- Spacing scale (`--s-*`): 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80.
- Containers: `--container: 1360px`, side padding 32px (16px under 900px). Header 64px, sticky.
- Section rhythm: 56px between page sections (40px mobile), 18px from section heading to content.
- Radius: `--radius: 0`. Nothing is rounded.
- **Pixel border** `--pixel-border`: four 2px box-shadows (top, bottom, left, right)
  coloured by `--pb`. Because they don't overlap, each corner pixel stays empty and
  the box gets a notched pixel corner. Elements using it need `margin: 2px` so the
  outline isn't clipped. Change the outline colour by setting `--pb` (hover → `--c-ice`,
  Official → `--c-scarf`, danger → `--c-danger-lo`).
- Elevation (solid offsets only):
  - `--elev-1`: `0 4px 0 0 --c-shadow` (buttons, avatar)
  - `--elev-2`: `0 6px 0 0` + `6px 6px 0 0 rgba(5,8,18,.55)` (featured panels, toasts)
  - `--elev-3`: `0 8px 0 0` + `8px 8px 0 0 rgba(5,8,18,.6)` (modals)
- Background: page has a 16px dot grid at 4.5% ice ("graph paper"); it stays fixed.

## 5. Iconography

- 12×12 sprite icons drawn on a pixel grid (see `ICONS` in `mock.js`), rendered as SVG
  `<rect>`s with `shape-rendering: crispEdges` and `fill: currentColor`.
- Sizes are integer multiples only: 12, 24, 36 (and 10/14 for inline text where the
  1px rounding is acceptable). Never anti-aliased line icons.
- Current set: search, grid, dense, filter, lock, vault, bolt, tag, cart, check, ext,
  shield, clock, plus, eth, copy, activity, star, user, refresh, chev, snow.
- Verified mark: 8×8 purple pixel octagon with a white check (`.verified`), 16px default.
- Mascot: Qelvin sprite sheet `brand/mascot/qelvin-sheet-32.png` (8 frames: idle,
  blink, wave, wave-2, happy, shield, walk-1, walk-2), shown at 48/64/96/128px.

## 6. Motion

| Token | Value |
|---|---|
| `--d-tap` | 80ms (press) |
| `--d-fast` | 140ms (hover, tab, card lift) |
| `--d-base` | 220ms (toast, modal) |
| `--d-slow` | 400ms (page/section dissolve) |
| `--d-idle` | 1600ms (Qelvin idle loop) |
| `--e-step-2/3/4/6` | `steps(n, end)` – default for everything visual |
| `--e-out` | `cubic-bezier(.2,.8,.2,1)` – only for layout size changes (sidebar collapse) |

Named animations:

| Name | What it does | Where |
|---|---|---|
| `btn press` | `translateY(4px)` and lip collapses to 0, `steps(2)` 80ms | Every button `:active` |
| `card lift` | card `translateY(-4px)`, outline → ice, art scales 1.0625 (2 art pixels) in `steps(3)` | NFT cards, mint cards, project rail (slides 4px right) |
| `quick-buy` | Ice "Buy now" bar slides up from the card bottom, `steps(2)` | NFT card hover / focus-within |
| `px-bob` | sprite bob 4px up/down, `steps(2)` 480ms | Mascot and art on hover (`.bob`) |
| `qelvin-idle` | idle frame, blink at 80–90%, 1.6s loop | Qelvin anywhere |
| `qelvin-wave` / `qelvin-walk` | frames 2–3 / 6–7 | Empty states, gated cards, success |
| `px-dissolve-in` | content fades in 4 discrete steps (25/50/75/100%) over 400ms; in the app pair with a 4×4 ordered-dither mask that fills in the same 4 steps | Route change, image load, "just minted" reveal |
| `px-march` | progress bar stripes march 12px per 800ms in 4 steps | Mint progress, pending tx |
| `px-shimmer` | skeleton highlight moves in 6 steps, 1.2s | Skeleton loaders |
| `px-toast-in` | 24px slide + fade in 4 steps | Toasts |
| `px-pop` | modal scales .94 → 1 in 3 steps | Modals |
| `px-blink` | 2-step on/off | Live dot, current toast step |
| `px-spin` | 4-dot spinner, 4 steps | Loading button, pending toast |

Reduced motion (`prefers-reduced-motion: reduce`): all durations go to 1ms and run
once, Qelvin shows the idle frame, progress stripes stop, the "just minted" roll
does not cycle. State changes stay visible (colours, outlines), only movement goes.

## 7. Components and states

**Header** – sticky 64px, translucent night + 8px backdrop blur, 2px bottom rule.
Logo (mark 36px + "Qwaddle" Pixelify 22px), search (max 520px, `/` shortcut),
nav Explore / Create / Vault (+ Admin only for the admin wallet). Create shows a
lock sprite while the studio is closed. Active nav: 4px ice bar flush with the
header rule. Account pill: Genesis avatar, green PQ dot (vault active), short
address, balance. Under 900px: logo mark, search, avatar only; nav moves to a
bottom tab bar in the app.

**Buttons** (`.btn`) – 40px (sm 32, lg 52), Inter 600, 4px lip below.
- Variants: `primary` (ice, the one main action per view), default (surface-2),
  `brand` (purple, Official/admin only), `danger` (red, irreversible), `ghost`.
- States: hover (lighter fill), active (press down, lip gone), focus-visible
  (2px ice outline, 4px offset), disabled (surface-2, text-3, no lip change),
  loading (`.is-loading`, 4-dot sprite spinner after label, label kept).

**Inputs** (`.input`) – 44px, surface-2, notched outline; focus outline ice; error
outline red + message in `--c-danger` 12px under it; unit suffix (`ETH`) in mono.
Select is the same box with a pixel chevron. Checkbox 16px notched, checked = ice
with a 6px dark centre pixel. Toggle 40×20, knob moves in 3 steps.

**Card – NFT** (`.nft`) – square art at integer scale, rank chip top-left
(`Rank 12`, top 5 in orange), name, price in mono + `ETH`, last sale caption.
States: default, hover/focus (lift, ice outline, art zoom, quick-buy bar), unlisted
("Not listed" in text-3, no quick-buy), owned (quick bar becomes "List"),
selected (ice outline stays + check sprite top-right), skeleton.

**Card – project / mint** – cover strip of 3 art tiles, status badge, name, progress
and price/minted row. The project rail variant is horizontal (76px thumb).

**Stat** – value in mono 20/600 (+ small unit), label Inter 12 text-3. Rows use 40px
gaps; in admin they get 2px dividers.

**Badges** – 22px, Silkscreen 10 uppercase. `official` (purple + pixel check),
`live` (aurora, blinking dot), `rare` (orange), `pq` (ice, shield sprite), neutral,
`sample` (outlined). Badges with long numbers switch to the mono face.

**Tabs** – Inter 15/600 with mono counts; active = text colour + 4px bar on the 2px rail.
Segmented control (`.seg`) for time ranges and Trending/Top.

**Table** – header Inter 12 text-3, right-aligned numeric columns, mono 14 cells,
1px row rules, row hover surface-2. Collection cell: index, 44px thumb with pixel
outline, name, verified. Change column: `+` aurora / `−` red / `—` text-3. Home
splits ranks 1–5 and 6–10 into two side-by-side tables (one on mobile).

**Filter sidebar** – 272px, sticky under the toolbar, collapsible (`Filters` button
toggles; collapse uses `--e-out` 220ms width). Sections are `<details>`: Status
(All / Buy now pills), Price (min–max ETH + Apply), then one section per trait
layer with trait count. Open trait section: search field, checkbox rows with
`count` and `%`, "Show N more". Active filters appear as removable chips above the
grid with "Clear all". Mobile: sidebar becomes a bottom sheet.

**Modal** – 520px, notched outline, `--elev-3`, header / body / footer separated by
2px rules, dotted dark scrim. Footer has Cancel + primary. Esc and scrim click close;
focus is trapped and returns to the trigger.

**Toast** – 340px, top-right under the header on desktop (bottom, full width on
mobile), icon tile, title, one-line detail with tx link, close. Types: pending
(spinner, 3-segment step meter: approve → sign → confirmed, current step blinks),
success (aurora tile), error (red tile, "Try again"). Auto-dismiss success at 6s;
pending never auto-dismisses.

**Skeleton** – same box as the real component, surface-2 with stepped shimmer.
Grid appends 5 skeleton cards while the next page loads.

**Empty state** – Qelvin sprite (wave or idle) 96px, Pixelify 20 title, one line of
Inter text-2, one button. Examples: "No items match these filters" → Clear filters;
"Your vault is empty" → Explore Genesis.

**Progress bar** – 12px (8px compact, 16px hero), notched track surface-3, aurora fill
with 2px dark stripes every 12px marching in steps. `brand` variant (purple) for
gated/launch progress.

## 8. Page layouts

**Home** (`home.html`) – row 1: 12-col grid, featured Genesis panel (fills, min 460px
tall) + 360px side rail. Featured panel: hero banner background darkened from the
left, Official + Minting now badges, 60px title, lede, mint box (progress, qty
stepper, primary "Mint 2 · 0.040 ETH", price / limit / time), and on the right a
280px "Just minted" frame that cycles real mints with a pixel dissolve while Qelvin
stands on top of it. Side rail: "Also on Qwaddle" project cards, then a gated
"Want to launch here?" card (at launch, while no other projects exist, the rail
shows only this card plus Genesis stats). Then: Minting now (4 cards), Trending /
Top tables with time range, Fresh Genesis listings (6 cards).
Responsive: ≤1180px rail drops under the hero as 3 columns; ≤900px single column,
banner art shows at top of the hero, the reveal frame hides, minting cards 2-up,
one table with Floor / Volume only, listings 2-up.

**Collection** (`collection.html`) – 240px banner, 128px avatar overlapping it,
name 44px + verified + Official badge, creator / chain / royalty line, 2-line
description with More, 6 stats (floor, total volume, top offer, listed %, owners,
items). Mint panel on the right only while minting (price, progress, your mints,
qty + Mint, phase strip Allowlist / Public / Launchpad). Tabs Items / Activity /
Traits / About. Sticky toolbar: Filters toggle with count, live listed count,
search by id, sort select, grid density toggle. Body: 272px sidebar + grid of 5
(4 when collapsed sidebar is open at ≤1180, 6 when sidebar is collapsed, 2 on mobile).

**Item** (`item.html`) – breadcrumb; 560px art panel (tool bar: In PQ vault badge,
refresh metadata, full size, favourite) above a Details card (contract + copy,
token id, standard, chain, on-chain metadata badge, renderer, custody vault,
royalty). Right: collection link + verified, 48px name, owner + rank badge, price
panel (listing end time, floor, current price 34px mono, Buy now + Make offer,
vault delivery note). Owner view swaps to Last sale + List for sale / Transfer;
listed owner view shows Edit price / Cancel listing (danger ghost). Traits grid
3-up: layer eyebrow, trait name, rarity % (orange under 3%), count, rarity bar.
Activity table (event sprite + name, price, from, to, date). Full-width "More from
Qwaddle Genesis" row. Mobile: art first, then panel, traits 2-up.

**List-for-sale modal** (`item-list-modal.html`) – item summary (thumb, name,
collection, rank), price input (52px, mono 20) with quick picks Floor / Top trait /
Custom, duration select, warning row when price is under 0.5× or over 3× floor,
fee box: listing price, market fee 1%, creator royalty, **You receive** in aurora.
Footer Cancel / Sign & list. After signing → pending toast → success toast with
"View listing". Buy modal mirrors it: summary, price, fees paid by seller note,
total, "Confirm purchase".

**Studio – gated** (`studio-gated.html`) – one raised panel split 1fr / 460px:
left: "Creator studio · closed" badge, 48px headline "The launchpad opens after the
Genesis mint", lede, purple progress bar of Genesis mint with "Studio opens at
3,000", CTAs Mint Genesis / Read the creator guide. Right: aurora scene with an ice
wall and lock, Qelvin idling beside it, stepped snowfall. Below: connected wallet
status ("not on the early creator allowlist", Switch wallet). Then 3 cards
explaining the future flow (draw layers, set price & supply, seal on-chain).
Admin and allowlisted wallets skip this page and get the editor.

**Admin** (`admin.html`, admin wallet only; route returns the gated page otherwise)
– title "Launch control" with Admin wallet badge. Left column: Genesis mint card
(progress, 4 stats, pause toggle, treasury withdraw) and Creator allowlist (add
address + label, table with remove). Right column: Launch gate status (Closed ·
allowlist only, checklist of conditions), **Open to everyone** danger card
(irreversible badge, plain explanation, type-to-confirm "OPEN LAUNCHPAD", required
checkbox, red button disabled until both are satisfied, then a second wallet
signature), and Admin handover (two-step stepper Propose → Accept, current and
pending admin, cancel proposal; accept is only enabled for the pending wallet).

**Vault / profile** (not mocked; same system) – header block like a collection
(Genesis avatar, address + copy, PQ account status badge: "PQ vault active · 1,019
signatures left" in a `pq` badge with a small bar), tabs Collected / Created /
Listings / Activity / Wallet / Security. Collected uses the collection grid with
owned card state; Security shows LMS key usage, backup status and a danger card
for key rotation; empty tabs use the Qelvin empty state.

## 9. Copy rules used in the mockups

English UI, short sentences, sentence case for buttons ("Buy now", "List for sale",
"Sign & list"). Never "first", "quantum-proof", "unhackable" or "audited"; describe
what the product does instead ("held in an LMS-signed vault", "rendered on-chain").
