# Qwaddle UI — "Aurora Light" direction

A light snowfield marketplace. White and ice surfaces, night-navy ink, aurora gradient used sparingly as the brand accent. The pixel penguins are the only "loud" thing on the page: they sit on clean white cards and do the talking. Pixel type appears only in small labels, so the interface reads like a modern marketplace with a pixel-art soul, not a retro game menu.

Files in this folder:

| File | What it is |
|---|---|
| `aurora.css` | The full token set and component CSS. Drop-in reference for `app/src/styles.css`. |
| `aurora.js` | Mockup helpers only: icon set, header, snowfall canvas, count-up, theme toggle. |
| `home.html` / `home.png` / `home-mobile.png` | Home: Genesis hero, launchpad rail, trending table, minting now, fresh listings. |
| `collection.html` / `collection.png` / `collection-dark.png` | Collection page (Genesis) with mint box, filters, grid, skeletons, tx toast. Dark mode preview. |
| `item.html` / `item.png` | Item page, visitor view. |
| `item-list-modal.html` / `.png` | Item page, owner view, List for sale modal open. |
| `item-buy-modal.html` / `.png` | Buy modal. |
| `studio-gated.html` / `.png` | Create page while the launchpad is closed. |
| `admin.html` / `admin.png` | Admin launch control. |
| `assets/` | Font files copied from @fontsource, 32×32 Genesis tiles cut from `brand/genesis/previews/grid-64.png`, cropped trait thumbnails from `brand/genesis/layers`, sample "other project" covers composed from Genesis background and item layers. |

All numbers in the mockups are sample data and every page carries a "Mockup · sample data" tag. Other projects (Snow Globe Society, Lantern Keepers, ...) are placeholders to show the layout after the launchpad opens.

---

## 1. Design principles

1. **Art first, chrome second.** Surfaces are white and quiet so 32×32 penguins pop. Colour in the UI is reserved for state (live, up/down, official) and for the one primary action per view.
2. **One obvious next step.** Each screen has a single aurora button (Mint, Buy now). Everything else is ink, outline or ghost. A user should find the action in under a second.
3. **Scan like a spreadsheet, feel like a toy.** Numbers are tabular, aligned right, labelled under the value (OpenSea pattern). Delight lives in motion and in the art, never in hard-to-read type.
4. **Pixel as seasoning.** Silkscreen pixel type only for eyebrows, badges, ranks and step numbers (≤ 12px, uppercase). Headlines are Bricolage Grotesque, body is Inter. Pixel art is always `image-rendering: pixelated` and scaled by whole multiples where possible.
5. **Honest trust.** Vault and PQ messaging is plain and specific ("approved with a hash-based (LMS) signature", "988 of 1,024 signatures left"). No "unhackable", "quantum-proof", "first" or "audited".

---

## 2. Colour tokens

Light theme is the default; `[data-theme="dark"]` swaps the same token names (secondary, toggled from the header moon button, remembered in `localStorage`, defaults to `prefers-color-scheme` only after the user has toggled once).

### Surfaces and ink (light)

| Token | Hex | Use | Contrast note |
|---|---|---|---|
| `--bg` | `#F5F8FC` | Page (snowfield) | — |
| `--surface` | `#FFFFFF` | Cards, header, modals | — |
| `--surface-2` | `#EEF3F9` | Ice: inputs at rest, table row hover, wells, KPI tiles | — |
| `--surface-3` | `#E2EAF3` | Pressed, skeleton base, disabled button, progress track | — |
| `--line` | `#DFE7F0` | Hairlines, card ring | — |
| `--line-strong` | `#C7D4E3` | Input / outline-button borders | 1.5:1, decorative only |
| `--ink` | `#0B1430` | Night navy: headings, body, primary button | 17.9:1 on white |
| `--ink-2` | `#33405E` | Secondary text, paragraph | 10.4:1 |
| `--ink-3` | `#5B6784` | Muted text, labels, table headers | 5.6:1 (AA body) |
| `--ink-4` | `#8C97AE` | Disabled, decorative icons | 3.0:1, never for text that matters |

### Brand and state

| Token | Hex | Use | Contrast note |
|---|---|---|---|
| `--violet` | `#7C4DFF` | Scarf purple: aurora button base, focus ring, selected trait | 5.0:1 on white, OK for ≥14px semibold |
| `--violet-ink` | `#5B2EE0` | Links, small violet text | 7.1:1 |
| `--violet-wash` | `#F1ECFF` | Selected filter row, "Upcoming" badge bg, focus halo | — |
| `--cyan` | `#13AEE0` | Verified tick, aurora middle stop | white tick on it 2.7:1, icon only |
| `--green` | `#18C48C` | Aurora start stop | — |
| `--feet` | `#FF8A1F` | Orange feet: "hot", pending, warnings bg accents | not for text on white |
| `--pos` | `#0B8A5C` | Positive change, live dot, success | 4.9:1 |
| `--neg` | `#D2343B` | Negative change, danger | 4.9:1 |
| `--warn` | `#B86200` | Warning text | 4.6:1 |
| `--aurora` | `linear-gradient(100deg,#18C48C,#13AEE0 45%,#7C4DFF)` | Official badge, progress fill, active nav underline, mint box top bar | white text only at ≥10px pixel caps on the violet half; keep text off the green stop |
| `--aurora-soft` | `linear-gradient(100deg,#E3F8F0,#E3F4FC 45%,#EEE8FF)` | Informational wells, vault explainer band | ink text 16:1 |

### Dark theme overrides

`--bg #0A1128`, `--surface #111A36`, `--surface-2 #18234A`, `--surface-3 #22305C`, `--line #22305A`, `--line-strong #33447A`, `--ink #F3F7FC`, `--ink-2 #C9D3E6`, `--ink-3 #93A0BD` (6.6:1 on surface), `--violet-ink #B79CFF`, `--pos #35D49B`, `--neg #FF6B70`. Toasts and the card quick-buy bar keep the fixed navy `#0B1430` / `#1B2650` in both themes.

Focus ring everywhere: `box-shadow: 0 0 0 3px var(--bg-or-white), 0 0 0 5px var(--violet)` (`--focus`). Inputs instead get a violet border + 4px `--violet-wash` halo.

---

## 3. Typography

| Role | Family (npm) | Weight | Notes |
|---|---|---|---|
| Display | Bricolage Grotesque — `@fontsource-variable/bricolage-grotesque` | 700–800 | Headlines, collection names, prices, stats. `letter-spacing: -0.02em` at ≥28px. |
| Body / UI | Inter — `@fontsource-variable/inter` | 400 / 500 / 600 / 650 | Everything else. `font-variant-numeric: tabular-nums` in tables and prices. |
| Pixel accent | Silkscreen — `@fontsource/silkscreen` | 400 | Eyebrows, badges, rank chips, step numbers. Always uppercase, 10–12px, `letter-spacing: .04–.06em`. Never for sentences. |
| Mono | JetBrains Mono — `@fontsource/jetbrains-mono` | 500 | Addresses, contract ids, confirmation phrases. |

All four are self-hosted through @fontsource packages (`import "@fontsource-variable/inter/wght.css"` etc.), so CSP `font-src 'self'` holds. Press Start 2P and VT323 are retired from the UI (keep them for marketing images if wanted).

### Scale

| Token | Size / line-height | Weight / family | Used for |
|---|---|---|---|
| `display` | 48–54 / 1.04 | 800 display | Home hero title, gate title (44) |
| `h1` | 40–44 / 1.05 | 800 display | Collection name, item name, admin title |
| `h2` | 28 / 1.15 | 750 display | Section titles ("Minting now"), modal titles (24) |
| `h3` | 18 / 1.3 | 700 display | Card and panel titles |
| `stat` | 22 / 1.1 | 750 display, tabular | Stat values |
| `price-xl` | 40 / 1 | 800 display | Item price panel |
| `body-lg` | 16 / 1.55 | 400 Inter | Lede paragraphs |
| `body` | 15 / 1.5 | 400 Inter | Default |
| `ui` | 14 / 1.4 | 600–650 Inter | Buttons (15), nav, table cells |
| `small` | 13 / 1.4 | 400–500 Inter | Meta, hints, labels |
| `micro` | 12 / 1.3 | 600 Inter | Badges, table headers |
| `pixel` | 10–12 / 1 | Silkscreen caps | Eyebrows, rank, official badge |

---

## 4. Spacing, radii, borders, elevation

**Spacing (4px base):** `--s-1 4`, `--s-2 8`, `--s-3 12`, `--s-4 16`, `--s-5 20`, `--s-6 24`, `--s-8 32`, `--s-10 40`, `--s-12 48`, `--s-16 64`, `--s-20 80`. Section gap 64 desktop / 40 mobile. Card padding 20–24. Grid gutters 16 (cards), 24 (layout columns).

**Container:** max 1360px, side padding 40 / 24 (≤1100) / 16 (≤720).

**Radii:** `--r-xs 6` (kbd, rank chip), `--r-sm 10` (small buttons, icon buttons, table thumbs), `--r-md 14` (buttons, inputs, NFT cards), `--r-lg 20` (cards, panels), `--r-xl 28` (hero, banner, modal), `--r-pill`.

**Borders:** cards use a 1px ring via shadow (`0 0 0 1px var(--line)`) instead of borders so hover shadows blend. Real borders only on inputs/outline buttons (1px `--line-strong`) and the danger zone (1.5px neg @ 40%).

**Elevation (navy-tinted):**

| Token | Value | Use |
|---|---|---|
| `--e-1` | `0 1px 2px rgba(11,20,48,.06), ring` | Resting cards |
| `--e-2` | `0 6px 16px -6px rgba(11,20,48,.14), ring` | Raised panels, account pill hover |
| `--e-3` | `0 18px 40px -12px rgba(11,20,48,.22)` | Hovered cards, hero |
| `--e-4` | `0 32px 80px -16px rgba(11,20,48,.35)` | Modals, toasts |

---

## 5. Iconography

- UI icons: 24×24 grid, 1.8px stroke, round caps/joins, `currentColor`, rendered at 16 (`.sm`), 20 (default) or 24 (`.lg`). Style matches Lucide; in the app use `lucide-react` (search, compass, plus, lock, moon/sun, chevron, check, x, grid, list, filter, shopping-cart, tag, share, heart, refresh, external-link, shield-check, activity, zap, users, copy, info, triangle-alert, key, trash, clock, arrow-left-right, sparkles).
- Brand moments use **pixel icons** drawn on an 8×8 grid with `shape-rendering: crispEdges`: the check inside the Official badge, the snowfall flakes. Keep pixel icons to these brand spots.
- Collection/trait thumbnails are pixel art, never icons. Trait thumbnails are cropped to their bounding box and shown on an ice tile.

---

## 6. Motion

| Token | Value | Use |
|---|---|---|
| `--d-1` | 120ms | Press (scale .97) |
| `--d-2` | 200ms | Hover colour, border, opacity |
| `--d-3` | 320ms | Card lift, modal, toast, accordion chevron |
| `--d-4` | 560ms | Page enter, image zoom, aurora button sweep |
| `--ease-out` | `cubic-bezier(.2,.8,.2,1)` | Default for enters |
| `--ease-spring` | `cubic-bezier(.34,1.56,.64,1)` | Card lift, toggle knob, modal pop, toast |
| `--ease-in-out` | `cubic-bezier(.65,0,.35,1)` | Loops (float, glint, drift) |

Named animations:

| Name | What | Where |
|---|---|---|
| `snowfall` | Canvas of 2–3px square flakes drifting down with a sine sway, ~70–90 flakes, rAF, paused off-screen | Home hero, collection banner, studio gate illustration |
| `card-lift` | `translateY(-4px)` + `--e-3`, spring 320ms; art zooms to 1.06 over 560ms | NFT and collection cards |
| `quick-buy` | Buy now + cart bar slides up 14px and fades in over the art on hover/focus | NFT cards |
| `shimmer` | White highlight sweeping across the progress fill every 2.2s; fill grows from 0 on mount (`grow` 1.2s) | All progress bars |
| `glint` | Light streak crosses the Official badge every 4.5s | Official badge |
| `pulse` | Live dot ring expands 0→7px | "Live" badges |
| `page-in` | Fade + 10px rise, 560ms, on route change. Children with `.reveal` stagger 60ms | Every page |
| `modal-pop` | Scrim fades 320ms; modal from `translateY(12px) scale(.96)` with spring | Modals |
| `toast-in` | From `translateY(16px) scale(.96)`, spring; indeterminate aurora bar while pending | Tx toasts |
| `count-up` | Numbers ease from 0 to value over 900ms (ease-out cubic) on first view | Hero mint counter, stats |
| `float` | 10px bob, 6s loop | Qelvin on the studio gate |
| `drift` | Background-position pan on aurora gradients, 6–9s alternate | Mint box top bar, gate aurora glow |
| `aurora-sweep` | Aurora button gradient slides on hover (560ms) | `.btn-aurora` |
| `sweep` | Skeleton shine, 1.4s | Skeletons |

**Reduced motion** (`prefers-reduced-motion: reduce`): all durations become 1ms and loops run once, the snow canvas is not started, hover lifts are removed (colour/shadow change only), count-up renders the final value immediately. Nothing conveys information only through motion.

---

## 7. Components

Each lists states. Class names match `aurora.css`.

**Buttons** `.btn` + variant, sizes `sm` 34 / default 44 / `lg` 54.
- `btn-aurora` (one per view: Mint, Buy now, Confirm purchase). Rest: violet with aurora sweep at 100%; hover: sweep to 0%, lift 1px; active: scale .97; loading: spinner + label ("Confirming…"); disabled: `--surface-3` / `--ink-4`.
- `btn-primary` (ink): secondary-important actions (Review & sign, Withdraw proceeds, Add).
- `btn-secondary` (white, outline): Add to cart, View collection, Cancel.
- `btn-ghost`: toolbar and tertiary.
- `btn-danger` / `btn-danger-ghost`: Cancel listing, Cancel handover, Open launchpad permanently.
- `btn-glass`: secondary on dark hero only.
- `icon-btn` 40×40: theme toggle, close, filter toggle, remove row.

**Input** `.input` 46px: rest `--line-strong`; hover `--ink-4`; focus violet border + 4px wash; error neg border + 12% neg halo + `.hint.err` text; disabled `--surface-2` bg. `.input-group` for price entry (56px, 24px display numerals, unit suffix). Search: ice filled at rest, white with violet ring on focus, `/` shortcut kbd.

**Checkbox / toggle / chip / segmented**: checkbox 18px, filled ink when on (violet inside trait filters). Toggle 40×24, green when on, spring knob. Chip 34px pill, `.on` = ink filled; removable chips show ×. Segmented control `.seg` for Trending/Top, time range, grid density.

**NFT card** `.nft`: art square (ice placeholder bg), name + rank chip, price (bold) or "Not listed" (muted), last sale. States: rest, hover (lift + zoom + quick-buy bar + select checkbox), selected (violet ring 2px), loading (skeleton card), owned (small "You" chip top-left instead of select), sold-out/unlisted (muted price).

**Collection card** `.coll`: 16:10 cover, overlapping 52px avatar, name + badge, creator, thin progress (minting) or floor/volume (secondary market). Hover lift.

**Stat** `.stat`: value on top (22px display), label below (13px muted), optional delta (`.up`/`.down`).

**Badges**
- **Official** `.badge-official`: aurora pill, pixel check, Silkscreen "OFFICIAL", periodic glint. Only for collections deployed by the house treasury (Genesis). Never user-settable.
- Verified creator: 20px cyan circle with check after the creator name.
- State: `badge-live` (green + pulsing dot), `badge-soon` (violet wash), `badge-ended` (ice), `badge-hot` (feet wash, orange text).
- `pq-dot`: green "PQ" in the account pill when the vault account has an active LMS key; turns orange "PQ setup" when not yet registered.

**Tabs** `.tabs`: 15px semibold, muted → ink; active has 2px ink underline; optional count pill.

**Table** `.table`: header 12px muted right-aligned (first column left), 12px cell padding, row hover ice, rank in pixel font, 44px rounded thumbnail. Numeric columns tabular. Positive/negative change coloured. On mobile hide low-priority columns (`.hide-m`) and let the card scroll horizontally.

**Filter sidebar** `.filters` 280px, sticky below header, own scroll. Groups are `<details>`: Status (Buy now only toggle, Show my items), Price (min/max), Traits (one group per layer with count; open group shows a search field and trait rows with cropped thumbnail, name, count; selected rows get violet wash). Active filters repeat as removable chips above the grid with "Clear all". Toggle button in the toolbar collapses the sidebar (grid gains a column).

**Toolbar** sticky under header: filter toggle, search by id/trait, sort select (Price low→high, high→low, Recently listed, Rarity), density seg (large grid / dense grid / list), result count.

**Modal** `.modal` 520px, radius 28, header (title + close), body (18px gaps), footer on `--bg` with Cancel + primary. Esc and scrim click close; focus trapped; returns focus to trigger.

**Toast** `.toast`: navy card bottom-right (bottom on mobile, full width minus 16). Pending: spinner + title + "Waiting for confirmation on Robinhood Chain…" + indeterminate aurora bar. Success: green check tile, explorer link. Error: neg tile, plain-language reason + Retry. Auto-dismiss success after 6s; pending/error stay.

**Skeleton** `.skel`: `--surface-3` blocks with sweep; NFT skeleton = square + two bars. Use for any network read longer than 300ms.

**Empty state** `.empty`: dashed ice border, 96px Qelvin pose (idle/blink), title, one sentence, one action ("No listings match these filters" → Clear filters).

**Progress** `.progress` 10px (6px `.thin`): aurora fill grows on mount + shimmer; meta row "1,393 / 2,048 minted" left, percentage right.

---

## 8. Page layouts

Breakpoints: desktop ≥ 1101, tablet 721–1100, mobile ≤ 720.

**Global header** (sticky, 68px, white 86% + blur, hairline bottom): mark + "Qwaddle" wordmark · search (520 max) · nav Explore / Create (lock icon while gated) / Vault / Admin (admin wallet only) · theme toggle · account pill (Genesis avatar, short address, PQ dot). Active nav item has a 3px aurora underline sitting on the header edge. Mobile: 60px, logo · search icon · account avatar · menu (sheet with nav).

**Home**
- Row 1: two columns `1fr 380px`. Left: Genesis feature card (520px tall, navy; left half text on navy with soft aurora glows, right half `hero.png` fading in; snowfall over the whole card). Content: Official + Minting now badges, pixel eyebrow, title, one-line lede, four key values (price, supply, per wallet, ends in), progress with live count-up, Mint Genesis (aurora) + View collection (glass). Top-right "128 minted in the last hour" pill with stacked avatars. Right: Launchpad rail card (Live/Upcoming seg, 4 project rows with thumb, creator, status badge, price, thin progress or start date, note about the creator list). **Before the launchpad opens** the rail shows the same card with Qelvin idle, "Community drops open after Genesis" and the gate milestone progress instead of project rows.
- Row 2: Trending/Top + time range seg, single table (rank, collection, floor, 24h change, volume, owners, items, listed %, 7-day sparkline). Genesis carries the Official badge in-row.
- Row 3: Minting now — 4 collection cards with live badge and thin progress.
- Row 4: Fresh Genesis listings — 6-up NFT grid.
- Row 5: "Every item lives in your vault" explainer band on aurora-soft with Qelvin shield pose and three numbered steps.
- Tablet: rail drops under the hero; mint row 2-up; listings 3-up. Mobile: hero becomes a stacked card (art top 40%, content below on navy, buttons 50/50), rail full width, table keeps collection/floor/change, minting row becomes a horizontal snap carousel, listings 2-up, explainer single column.

**Collection**
- Banner 260px (radius 28, snow). Avatar 128px overlapping the banner bottom-left with a white 5px frame.
- Header grid `1fr 400px`: name + Official badge, creator line (verified tick, chain, created, royalty), description, stats row (Floor + delta, Total volume, Listed %, Owners + unique %, Items). Right: **Mint box** only while minting is live (phase badge, countdown, price, per-wallet info, progress, quantity stepper + "Mint 2 · 0.02 ETH", phase list). After mint-out the box is removed and the stats row widens.
- Tabs: Items (count) / Activity / Traits / About.
- Sticky toolbar, then `280px sidebar + grid`. Grid 5-up (6-up when sidebar hidden, 8-up in dense mode, table in list mode). Infinite scroll with a row of skeletons while loading.
- Activity tab: same table component (event icon, item, price, from, to, time, explorer link) with event-type chips.
- Tablet: grid 3-up, mint box under header. Mobile: banner 160px, avatar 92px, stats wrap 2 per row, sidebar becomes a bottom sheet from the filter button, grid 2-up, mint box becomes a sticky bottom bar ("0.01 ETH · Mint") that opens a sheet.

**Item**
- Breadcrumbs. Two columns `560px 1fr`, left sticky: art card (bar: "In vault · PQ-signed account", likes, share, explorer) with the 32×32 SVG scaled pixelated to 560; Details accordion (contract, token id, standard, chain, metadata "On-chain SVG · frozen", royalty, market fee).
- Right: collection link + Official badge, item name, owner + rarity rank chip, **price panel**: visitor → current price + floor comparison, Buy now (aurora) + Add to cart, note about vault delivery; owner unlisted → "List for sale" (aurora) + Withdraw; owner listed → Edit price (ink) + Cancel listing (danger ghost). Traits grid 2-up: layer (pixel caps), trait, % that have it, trait floor; traits under 3% get violet wash.
- Full width below: Activity table with filter seg, then "More from Genesis" 5-up.
- Mobile: single column, art first, price panel sticky at the bottom as a bar.

**List for sale modal** (owner): item row with floor; price input group with quick-fill chips (Floor, Last sale, Trait floor) and a live hint ("55% above floor"; warning in `--warn` when below floor: "This is 20% below floor"); fee breakdown (listing price, Market fee 1%, Creator royalty X%, dashed rule, **You receive**); LMS signature note with remaining signatures; footer Cancel + Review & sign. Review step swaps the body for a summary and "Sign with vault key" with a pending state. Errors inline under the input.

**Buy modal**: item row with price, totals (item price, fees paid by seller, network fee estimate, total), delivery target (vault account) and paying wallet with balance, "purchases are final" checkbox, Confirm in wallet (aurora). Insufficient balance turns the button into a disabled "Not enough ETH" with the shortfall in the hint.

**Studio, gated** (default for everyone except the admin and listed creators)
- One wide card: left 520px navy illustration (aurora glow, snowfall, Qelvin waving on an ice floor, "Studio opens soon" pixel sign); right: "Studio is closed" + "Genesis minting" badges, title "The launchpad opens after the Genesis mint", lede, 3-step milestone list (Genesis mint with live progress → Creator list goes first → Open to everyone), Mint Genesis + Apply for the creator list, "Connected as … · not on the creator list yet".
- Below: blurred, non-interactive peek of the Studio editor with a navy lock pill; then three feature cards.
- Listed creators and the admin see the real editor. Disconnected visitors see the same gate with "Connect wallet" in place of the connected-as line.

**Admin** (route hidden and redirected unless the connected wallet is the admin)
- Title "Launch control", admin chip with address.
- Left column: Genesis mint panel (progress, proceeds, holders, left, time; Pause mint, Withdraw proceeds). Launchpad gate panel: 3 stage tiles (current highlighted) and a **danger zone** for "Open launchpad to everyone": bullet list of consequences, type-to-confirm `OPEN LAUNCHPAD`, acknowledgement checkbox, button disabled until both are satisfied, then a final modal with the transaction summary.
- Right column: Creator list (address input + Add, table with avatar, name, address, added date, remove with confirm), Admin handover as a two-step card (1 Proposed → 2 Waiting for the new admin to accept; pending address with Cancel handover; note that the current admin keeps control until acceptance).
- Every write shows a pending toast, then success/error toast.
- Mobile: columns stack, danger zone stays last.

**Vault / Profile** (no mockup in this round; same components)
- Header card on aurora-soft: Genesis avatar, short address + copy, vault account number, **PQ account status** row (Key active · LMS H10/W4 · 988 of 1,024 signatures left · rotate key action; or "Set up your PQ key" CTA with warning badge).
- Tabs: Collected (grid with owner states) / Created / Listings (table with price, floor diff, Edit / Cancel) / Activity (table) / Wallet (ETH balance in vault, sale proceeds claimable, Withdraw) / Security (key details, signature counter progress bar in `--feet` once under 10%, export public key, recovery notes).
- Empty states per tab with a Qelvin pose and one action (e.g. "Nothing collected yet" → Explore Genesis).

---

## 9. Implementation notes

- Copy `:root` and `[data-theme="dark"]` blocks from `aurora.css` into `app/src/styles.css`; component classes map 1:1 to existing React components.
- Replace the font imports: remove Press Start 2P / VT323 from UI CSS, add `@fontsource-variable/bricolage-grotesque`, `@fontsource-variable/inter`, `@fontsource/silkscreen`, `@fontsource/jetbrains-mono`.
- Snowfall: one small `<Snow density={80}/>` canvas component with an IntersectionObserver to stop rAF off-screen and a reduced-motion guard.
- Page transitions: wrap route outlet in a keyed `<div className="page">`; CSS handles the enter animation, no library needed.
- Pixel art: always `image-rendering: pixelated`; render the on-chain SVG into an `<img>` at integer multiples of 32 where the layout allows (160, 192, 256, 512).
