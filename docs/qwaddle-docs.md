# Qwaddle documentation

Qwaddle is an NFT marketplace and launchpad on Robinhood Chain. Items and sale proceeds sit in a vault that only moves them with a post-quantum signature (LMS, RFC 8554) plus your normal wallet.

> **Unaudited beta.** The contracts have not had an external security review. Only use amounts you can afford to lose. On the testnet (chain ID 46630), use test funds only.

This page is written for collectors first, then creators, then technical readers. Every number below comes from the contracts, the app code, or (for Pebbles) the Qwaddle server's rules. Where a value is set at deployment, the in-app version of this page also shows the value read live from the chain.

## Contents

1. [What Qwaddle is](#1-what-qwaddle-is)
2. [How it works in one picture](#2-how-it-works-in-one-picture)
3. [Getting started](#3-getting-started)
4. [Genesis](#4-genesis)
5. [Pebbles](#5-pebbles)
6. [Testnet](#6-testnet)
7. [Marketplace](#7-marketplace)
8. [Utility, treasury and launchpad](#8-utility-treasury-and-launchpad)
9. [Security model](#9-security-model)
10. [Technical reference](#10-technical-reference)
11. [FAQ](#11-faq)

## 1. What Qwaddle is

Qwaddle is a marketplace and launchpad for pixel-art NFTs on Robinhood Chain, an EVM chain. You can mint, list, buy and send items, and creators can launch their own collections (see [Launchpad status](#launchpad-status)).

**Why it exists.** Normal crypto wallets sign with ECDSA. A large enough quantum computer running Shor's algorithm could, in theory, work out an ECDSA private key from its public key, and every wallet that has sent a transaction has published its public key. Hash-based signatures such as LMS (RFC 8554) rest only on the security of a hash function (SHA-256 here). The best known quantum attack on hash functions, Grover's algorithm, gives only a limited (square-root) speed-up, which a 256-bit hash is sized to absorb. No system can promise protection against every future attack; LMS removes the specific weakness that Shor's algorithm targets.

**The hybrid design.** Qwaddle does not replace your wallet. Your wallet still sends transactions and pays gas, so everything stays compatible with normal EVM tools. On top of that, every action that moves an item or ETH out of your vault account also needs a one-time LMS signature made in your browser. During the beta, the vault requires both.

## 2. How it works in one picture

```text
  YOUR BROWSER             ROBINHOOD CHAIN
 +--------------+        +-----------------+
 | PQ key (LMS) |--sig-->|   QwaddleVault  |
 | 1,024 leaves |        |                 |
 +--------------+        |  PQ #N account  |
 +--------------+   tx   |  - NFTs         |
 | Wallet       |------->|  - ETH balance  |
 | (cosigner,   |        |  - listings     |
 |  pays gas)   |        +--------+--------+
 +--------------+                 |
                         mint/sale payouts
                                  v
                       payout wallets (fees,
                       mint revenue, royalty)
```

| Part | What it is | What it protects |
|---|---|---|
| **Wallet (cosigner)** | Your normal EVM wallet. It sends every transaction and pays gas. | It must send every vault action, so a stolen PQ key file alone cannot move anything. |
| **PQ key** | An LMS key (RFC 8554, H10/W4) built in your browser from a secret that is stored encrypted with your password. It has 1,024 one-time signing leaves. | It must sign every action that takes something out of your account, so a broken or stolen wallet key alone cannot move anything. |
| **Vault account (PQ #N)** | Your account inside the QwaddleVault contract, numbered PQ #1, PQ #2, and so on. | It holds your NFTs, your ETH balance (deposits and sale proceeds) and your listings. |
| **Recovery code** | A second LMS key, shown once as a 64-character code. | It can move the account to a new wallet and key after a waiting period, if you lose the wallet or the key. |

Buying, minting and depositing need only the wallet, because they only put things into the vault. Taking things out (listing, sending, withdrawing, burning) needs the PQ key as well.

## 3. Getting started

### Connect your wallet and add the network

1. Open the app and click **Connect wallet**. Any browser wallet that supports EVM chains works.
2. The app asks the wallet to switch to Robinhood Chain (chain ID 4663; the testnet is 46630). If the wallet does not know the network, the app asks it to add it with the public RPC (`https://rpc.mainnet.chain.robinhood.com`, testnet `https://rpc.testnet.chain.robinhood.com`).
3. You need a little ETH on Robinhood Chain for gas. On the testnet, get free test ETH from a faucet (see [Testnet](#6-testnet)).

### Create a PQ account

Open **Vault** and follow the three steps.

1. **Set a password** (10 characters or more). It encrypts your key in this browser with AES-256-GCM, using a key stretched from the password with PBKDF2-SHA256 (600,000 iterations). The password never leaves your browser and cannot be reset.
2. **Save the recovery code.** It is 64 hexadecimal characters in groups of four, shown **once** and stored nowhere. Write it on paper and keep it offline.
3. **Open the account.** The browser builds your LMS key (a few seconds), both keys sign a proof that you hold them, and your wallet sends one transaction. Your encrypted key file then downloads automatically. Keep that file as a backup.

Your PQ key is generated in the browser and is never sent to a server.

### Unlock and lock

- **Unlock:** open **Vault** and enter your password. The unlocked key lives only in this tab's memory.
- **Lock:** click **Lock vault**, disconnect the wallet, or reload the page. Switching accounts in your wallet also reloads the page.

### Use a second device

On the other device, connect the same wallet, open **Vault**, choose **Import key file**, pick your key file and enter its password. The key file carries a record of which one-time leaves were used. To stay safe when another device may have signed something that has not reached the chain yet, an imported record gets a margin of 16 leaves, and a device that has no record of a key (or finds that another device signed past it) picks a random leaf from a window of 128 leaves that starts 32 above the on-chain counter.

### What to keep safe

| Keep | Why |
|---|---|
| Wallet seed phrase | The wallet must send every vault action and pays for mints and purchases. |
| Key file and password | Together they unlock your PQ key. Neither works alone. |
| Recovery code (on paper, offline) | It is the only way back if you lose the key file, the password or the wallet. |

Never share the recovery code or the password, and never type them into any other site.

## 4. Genesis

Genesis (Qwaddle Genesis, symbol QWG) is the house collection: pixel penguins drawn on a 32x32 grid and stored fully on-chain.

<!-- live:genesis -->

| Rule | Value |
|---|---|
| Supply | 3,333 in total: a reserve of 333 (team + free mint) and 3,000 for the public mint, plus every free-mint spot not minted when the free mint ends |
| Reserve | 333 items, free: 111 for the team, 111 for the free mint of the testnet winners and 111 as an event budget (Genesis WL holders mint from it in the free mint; the rest stays with the team for later community events). See [Reserve and the free mint](#reserve-and-the-free-mint). |
| Price | 0.0014 ETH per item, fixed in ETH when the collection is created. Its USD value moves with the ETH price. The panel above shows the actual price read from the chain. |
| Limit | 3 per wallet for the public mint (counted per sending wallet address). A free mint does not count toward it. A single mint transaction can carry at most 20 items. |
| Royalty | 5% of every resale on the Qwaddle marketplace |
| Mint phases | Team, then Free mint · Testnet winners & WL (a fixed on-chain window), then Public from the collection's start time, no end time. See [Mainnet launch schedule](#mainnet-launch-schedule). |
| Official badge | Genesis is created by the factory admin for the house account (PQ #1), which marks it as official. |

Minted items go straight into your vault account, so you need a PQ account (and an unlocked vault) to mint.

### Mainnet launch schedule

Genesis mints in three phases on **Fri Dec 18**, like a mint page on OpenSea. All times are UTC. The free-mint window (13:30–14:30) and the public start (14:30) are written into the contract and cannot change once the free mint has started; the 13:00 team mint is the team's plan (the contract lets the house account's cosigner mint the reserve any time after the seal, until the free mint ends).

| Phase | When (UTC) | Supply | Price and limit |
|---|---|---|---|
| Team | Fri Dec 18, 13:00 | the rest of the reserve (333 minus the free-mint list): 111 team + the event budget not used by the WL, minted into the house account PQ #1 | free, minted by the team |
| Free mint · Testnet winners & WL | Fri Dec 18, 13:30–14:30 | the top 111 wallets of testnet Pebbles season 1 and the approved Genesis WL wallets | free, 1 per wallet |
| Public | from Fri Dec 18, 14:30 | 3,000 + every free-mint spot not minted by 14:30 | 0.0014 ETH, max 3 per wallet |

Before that: testnet Pebbles season 1 ends Thu Dec 17, 20:00 UTC (see [Pebbles](#5-pebbles)); the top 111 wallets at that moment, together with the approved [Genesis WL](#/wl) wallets, make up the free-mint list.

**What happens to unminted free-mint spots.** When the free mint ends at 14:30 UTC, the contract releases every reserve item not minted by then to the public mint, automatically, with no extra transaction: they are sold like any other public item, at the same price and within the same 3-per-wallet limit. For example, if only 50 winners mint, the public mint can sell 3,061. The total never goes above 3,333. The same applies to any part of the team's share not minted by 14:30. The mint page shows the exact public number once the free mint has ended.

### Reserve and the free mint

The reserve is 333 of the 3,333 items. It comes out of the total supply. Until the free mint ends, the public mint always leaves room for the part of the reserve not minted yet; from the end of the free mint on, that part belongs to the public mint (see above). Only house collections can have a reserve, and its size is fixed before the collection is sealed and can never change afterwards.

- **Team:** minted free by the house account's cosigner wallet with `reserveMint`, always into the house account PQ #1: 111 for the team plus whatever of the 111 event budget the Genesis WL does not use. Those event items are handed out later through community events; each hand-out is an ordinary vault transfer from PQ #1, which needs PQ #1's LMS signature as well as the cosigner wallet.
- **Free mint · Testnet winners & WL:** the 111 wallets with the most testnet Pebbles at the end of season 1, plus the wallets approved in the Genesis WL campaign (paid from the event budget). Each wallet on the list can mint **one** item, free, once, even if it qualifies both ways.
- **How the free mint works:** the list is a Merkle tree of wallet addresses. The house account's cosigner publishes its root together with the window with `setClaims(root, start, end)` (start 13:30 UTC, end 14:30 UTC). Inside that window a listed wallet calls `claimReserve(proof, accountId)` with the Merkle proof for that wallet. The Genesis mint box on qwaddle.app finds your proof and shows a "Mint 1 free Genesis" button when your connected wallet is on the list; the Qwaddle server also publishes every proof (`https://rpc.qwaddle.app/pebbles/claim/<snapshot>/<wallet>`). The contract checks that the sending wallet is on the list and has not minted its free item before, then mints one item into the PQ account you choose. You need a PQ account on mainnet to receive it, and you must use the same wallet address that is on the list (for the testnet Pebbles list, the wallet that sent your testnet account's transactions). A free mint costs no ETH (it refuses any ETH; you pay only gas) and does not count toward the 3-per-wallet limit, so a winner can still mint 3 in the public mint. After 14:30 UTC the free mint is closed for good; a winner who missed it can still mint in the public phase.
- **Same traits draw:** team and free-mint items get their traits from the same reveal step as every other mint (the block after the mint), so nobody can pick or preview them.

**The trust trade-off, plainly.** Items already minted into PQ #1 need an LMS-signed transfer to move. The **unminted** part of the reserve is different: the cosigner wallet of the house account is an ordinary ECDSA key, and until the free mint starts at 13:30 UTC it alone can set, replace or cancel the free-mint list and its window with `setClaims`. Whoever controls that key before then could put any wallets on the list, and each of them could mint one unminted reserve item during the window. It could also cancel the window before 13:30 UTC; with no window nothing is released to the public, and the unminted reserve stays available to the cosigner's `reserveMint` instead. From 13:30 UTC the list and the window are final: nobody can change them, and at 14:30 UTC the unminted reserve goes to the public mint by itself. The contract does not enforce the split between team mints and the free-mint list either: it only caps team mints plus free mints at 333 in total, and the team can mint until the free mint ends, so the same key could mint more than its share into PQ #1 and leave fewer spots for winners. To keep this exposure small, the team mints exactly its share (333 minus the published free-mint list) at 13:00 UTC, before the free mint opens, and keeps the cosigner key cold (offline). Every list change is public as a `ClaimsSet` event, every team mint as a `ReserveMinted` event and every free mint as a `ReserveClaimed` event.

### On-chain pixel traits

Each Genesis item has one trait in each of 10 categories: Background, Body, Belly, Feet, Neck, Charm, Eyes, Beak, Headwear and Held Item. The image and metadata are rendered by the contracts themselves. After the creator seals the collection, nobody can change the art, the traits or their weights.

### The reveal step

Traits are drawn from the hash of the chain block **after** your mint. This keeps anyone, including you, from picking the result in the mint transaction itself.

- **Why it takes a moment:** until that next block exists, nobody knows the result. Until the result is stored, the item shows "Revealing".
- **How it is stored:** right after a mint the app asks you to confirm a second transaction, `reveal`, that stores the result. Any later mint, transfer, listing or sale in the collection also stores it, and anyone may call `reveal`.
- **How long:** the result must be stored within 256 chain blocks of the mint (about a minute when the chain is busy). If you closed the app, open the item and click **Reveal now**.
- **Fallback:** if nothing stores it within 256 blocks, the item gets the fallback traits: the most common trait of each category (the earlier one on a tie). There is no second draw, so waiting can never buy a rarer item.
- While an item is revealing, it cannot be listed or withdrawn from the vault. This stops anyone from buying it at a fixed price before its traits are known.

### Rarity

Each trait has a weight; the chance of a trait is its weight divided by the total weight of its category. The app ranks items by adding up how unlikely each of their traits is (the sum of −log(chance)); rank 1 is the rarest. Ranks are hidden until at least 100 items and 10% of the supply are minted (or the whole supply is out).

Rarest trait in each category (from `brand/genesis/traits.json`, the file the deployment uploads):

| Category | Traits | Rarest trait | Chance |
|---|---|---|---|
| Background | 11 | Absolute Zero | 1.5% |
| Body | 10 | Aurora, Starlit | 2.5% each |
| Belly | 10 | Glow Core | 1.5% |
| Feet | 10 | Golden | 1% |
| Neck | 9 | Hash Chain | 3% |
| Charm | 9 | Medal of Waddle | 3% |
| Eyes | 11 | Qubit Glow | 1% |
| Beak | 9 | Golden | 1.5% |
| Headwear | 13 | Frost Crown | 0.3% |
| Held Item | 12 | Merkle Kite | about 1% (100 of 10,150) |

Fallback traits: Aurora Night, Emperor, Plain, Orange, None, None, Bright, Classic, None, None (in the order above).

## 5. Pebbles

Pebbles 🪨 are Qwaddle's points (penguins gift each other pebbles). They are not a token: they live only in the Qwaddle server's database, cannot be sent or sold, and have no value of their own.

### How Pebbles are counted

The Qwaddle server reads the vault and factory events on the chain and awards Pebbles from those events only. Nothing you do in the website alone (clicks, visits, sign-ins) earns Pebbles. Pebbles belong to a wallet: the cosigner wallet of the PQ account at the time of the event. Days are UTC days of the block time.

| Action | Pebbles | Limits |
|---|---|---|
| Open a PQ account | +50 | once per wallet |
| Mint | +10 per item | 30 items per wallet per day; free reserve mints and free mints never count |
| List an item | +2 | 10 listings per wallet per day |
| Buy or sell | +15 for the buyer, +15 for the seller | see the anti-wash rules below |
| Launch a collection | +200 | your first 3 launches |
| Your collection minted by another wallet | +2 per item | 500 Pebbles per collection |
| Burn a Genesis item for a launch credit | +20 | |
| Referral | +100 for the referrer, +25 for the referred wallet | see below |

**Anti-wash rules for trades.** A sale earns nothing when buyer and seller are the same account or the same wallet (self trades), when the price is below 0.0001 ETH, or when the seller's wallet paid for the purchase. At most 3 sales per wallet pair (in either direction) per day earn Pebbles, and a wallet earns at most 300 trade Pebbles per day.

**Referrals.** Every wallet has a referral code. A new wallet binds one referrer, once, by signing a message with its wallet (no transaction, no gas), either before it opens its PQ account or within 24 hours after. The referrer gets +100 and the referred wallet +25 once the referred wallet has opened a PQ account **and** made a mint (free reserve mints and free mints do not count) or a trade that passes the anti-wash rules. A referrer is paid for at most 25 referred wallets; later ones still get their own +25. Self-referrals and cycles are refused.

**Exclusions.** The team may exclude wallets it finds wash trading or running sybil farms (many wallets of one person) from the leaderboard and from the free-mint list.

### Testnet season 1 and the free Genesis mint

Season 1 counts Pebbles earned on the testnet until **Thu Dec 17, 20:00 UTC**. The 111 wallets with the most season 1 Pebbles at that moment each get one free Genesis in the mainnet free mint, Fri Dec 18, 13:30–14:30 UTC (see [Reserve and the free mint](#reserve-and-the-free-mint)). A winner who does not mint in that hour can still mint in the public phase from 14:30 UTC; the unminted spot goes to the public mint. Ties are ranked by who reached the total first. Testnet activity after the cutoff still shows in all-time totals but does not change season 1.

### Pebbles on mainnet

Mainnet actions also earn Pebbles, with the same rules. No use for mainnet Pebbles has been announced.

The Pebbles leaderboard and each wallet's total are served by the Qwaddle server at `https://rpc.qwaddle.app/pebbles/`.

## 6. Testnet

The Robinhood Chain testnet (chain ID 46630) runs the previous version of the contracts (without the free-mint window: a single public phase), with its own app at [qwaddle-testnet.onrender.com](https://qwaddle-testnet.onrender.com). Use it to try Qwaddle. Until the season 1 cutoff it also earns season 1 Pebbles.

- **Genesis test mint:** open now, same rules as mainnet (3,333 supply, 0.0014 test ETH, max 3 per wallet). The 333 testnet reserve is already minted.
- **Launches:** open to everyone. A launch costs 10 burned Genesis items (see [Burn to launch](#burn-to-launch)).
- **Partner collections:** collections made by independent creators, not by the Qwaddle team.

**After the mainnet launch.** Season 1 ended at the cutoff (Thu Dec 17, 20:00 UTC). After the mainnet launch on Fri Dec 18 (free mint 13:30 UTC, public mint 14:30 UTC), the testnet keeps running for practice: minting, launches and the marketplace work as before, and testnet Pebbles still count toward all-time totals. No new season has been announced.

**Getting test ETH.** Testnet ETH is free from a faucet:

- [Official Robinhood Chain faucet](https://faucet.testnet.chain.robinhood.com/)
- [Alchemy](https://www.alchemy.com/faucets/robinhood-testnet) (0.1 ETH per 24 hours; the wallet needs a balance of at least 0.001 mainnet ETH)
- [QuickNode](https://faucet.quicknode.com/robinhood/testnet)
- [Chainstack](https://faucet.chainstack.com/robinhood-chain-testnet-faucet)

**Testnet ETH has no value,** and nothing on the testnet (items, balances, testnet Genesis) carries over to mainnet. The only link between the two is the season 1 free-mint list described above. Never send real funds to a testnet address and never buy testnet ETH.

## 7. Marketplace

All trades happen inside the vault, between PQ accounts. Each action below shows how many one-time signatures it uses.

| Action | Who approves | One-time signatures |
|---|---|---|
| Mint | Wallet (pays the price) | 0 |
| Buy | Wallet (pays the exact listed price) | 0 |
| Deposit ETH into your account | Wallet | 0 |
| Deposit an NFT from your wallet | Wallet (approve, then deposit) | 0 |
| List an item | PQ key + wallet | 1 |
| Cancel a listing | PQ key + wallet | 1 |
| Send an item to another PQ account | PQ key + wallet | 1 |
| Withdraw ETH | PQ key + wallet | 1 |
| Withdraw an NFT to a wallet | PQ key + wallet | 1 |
| Burn a Genesis item for a launch credit | PQ key + wallet | 1 |
| Arm launch credits (before a launch) | PQ key + wallet | 1 |

### List and cancel

Set a price in ETH (above 0). Each item can have one active listing. The item must be revealed. A listing ends when it sells, when you cancel it, or when the item leaves your account. Listings also stop being valid when you rotate your key, change your cosigner wallet or complete a recovery; list again afterwards.

### Buy

The buyer pays the exact listed price from the wallet. The item moves into the buyer's PQ account. Fees and royalties come out of the price, so the buyer pays nothing extra apart from gas.

### Send between PQ accounts

Enter the receiving PQ account number. The item moves inside the vault and stays under post-quantum signatures. Transfers cannot be undone, so check the number.

### ETH in your vault account

Your account balance holds ETH you deposited and your sale proceeds. **Withdraw** sends it to the connected wallet (the default) or to another regular wallet address. A contract address is refused before anything is signed, unless it is the connected wallet itself: a contract recipient could make the transaction fail on chain after the signature is public. To pay a contract, withdraw to your wallet and forward from there. The same rule applies when you move an NFT out of the vault.

### Move an NFT to your wallet and back

- **Withdraw to wallet:** the NFT becomes a normal ERC-721 token in your wallet. From then on it is protected only by your wallet's ECDSA key, not by your PQ key. The contract also records that the item has left the vault, and that record stays.
- **Deposit back:** from **Vault**, tab **In your wallet**, deposit it into a PQ account (approve, then deposit). Sending a Qwaddle NFT to the vault address with a plain transfer is refused; use the deposit button.

### Fees and royalties

<!-- live:fees -->

| What | Rate | Paid by | Goes to |
|---|---|---|---|
| Market fee | 1% of the sale price | Seller (out of the price) | Protocol payout wallet |
| Creator royalty | Set per collection, 0 to 10%. Genesis: 5% | Seller (out of the price) | The collection's payout wallet |
| Seller's share | Price minus fee minus royalty | | Seller's PQ account balance |
| Primary fee on mints | 2.5% of the mint payment | Out of the mint payment | Protocol payout wallet |
| Mint revenue | Mint payment minus the primary fee | | The collection's payout wallet |

- Fees and royalties are rounded down to the wei. The remainder goes to the seller (sales) or to the collection (mints).
- Rates are fixed when the vault is deployed and can never be changed for that deployment. The contract allows at most 10% for each fee and 10% for royalties. The 1% and 2.5% above are the deployment defaults; the in-app page shows the live values.
- **Example:** a Genesis item sells for 1 ETH. The market fee is 0.01 ETH, the royalty 0.05 ETH, and the seller's account is credited 0.94 ETH.
- **The vault holds no revenue.** Fees, mint revenue and royalties are sent directly to normal wallets inside the same mint or sale transaction. Only the seller's share stays in the vault, in the seller's own account.
- If a payout wallet refuses a sale payment, that amount is credited to the seller instead, so no payout address can block sales. If the protocol wallet refuses a mint fee, the fee goes to the collection's payout wallet. If the collection's payout wallet refuses, mints of that collection fail.

## 8. Utility, treasury and launchpad

### Launchpad status

<!-- live:launch -->

The box above shows the current state. A new deployment starts with launching closed to other creators until the admin opens it; while it is closed, only the admin and wallets on the creator allowlist can create collections. Opening launches is a one-way switch: once open, anyone can launch, and it cannot be closed again.

### Burn to launch

To launch a collection, a creator burns Genesis items. Each Genesis item burned from a PQ account gives that account **one launch credit**, and a launch spends **10 credits** by default (the live value is shown above and in Create). The admin wallet launches without credits.

Rules, as the contracts enforce them:

- **What can be burned:** only items of the collection set as the launch pass (Genesis), only from your own vault account, and only once the item's traits are revealed. A Genesis item in your wallet must be deposited into the vault first. If the item is listed, the listing is closed.
- **How:** open the item and use **Burn for a launch credit**. It is a vault action like any other: it needs your PQ signature and your cosigner wallet. The dialog asks you to tick a box and type BURN.
- **Irreversible:** the item is destroyed, its id is never minted again (the minted count does not go down), and you get no ETH for it. The item page then says "This item was burned".
- **Credits:** they belong to the PQ account, cannot be sold or moved, and have no value outside launching on Qwaddle.
- **Arming:** a launch spends only credits your PQ key has **armed** for it (one extra vault signature, which Create asks for). Your cosigner wallet alone cannot spend credits. A launch returns any armed credits it did not need. Proposing a new cosigner or starting a recovery disarms them.
- **A failed launch keeps its credits.** A launch refused by the launch gate leaves them armed.
- **The launch gate still applies.** While launching is closed to you, credits cannot be used. Burning still works, so Create and the burn dialog warn you first.
- **The admin can change the cost (0 to 100 credits), change the launch pass or turn burning off at any time, with no delay.** Credits you hold are kept, but a later launch pays the cost in force when it runs, so they may not be enough. Burn only when you are ready to launch. These two settings are the admin's only power over burn-to-launch; the admin cannot move anyone's items or credits.

### Treasury and the house account

PQ #1 is the house vault account. It is the creator account of the Genesis collection (the collection contract itself has no owner) and can hold items, but it receives no fees, mint revenue or royalties: those go to the payout wallets described in [Fees and royalties](#fees-and-royalties). Like any account it can list and sell items; the net proceeds of its own sales are credited to its vault balance.

The **Treasury** page (footer link, or `#/treasury`) is read-only and needs no wallet. Every figure on it comes from contract state and contract events:

- the protocol payout wallet, the Genesis payout wallet, any pending payout change and the history of changes;
- revenue paid out, from the vault's `Payout` events (Genesis mint revenue, primary fee, market fee, Genesis royalties), and refused payouts with where they went;
- what PQ #1 holds, purchases made into PQ #1, sales by PQ #1 with their net proceeds, and withdrawals from it.

The house account may buy and sell items on the market like any account. The team's plan is to use about half of the fee revenue to buy Genesis items into PQ #1, and every purchase into PQ #1 and every sale by it is listed on the Treasury page, so anyone can check it. The contracts do not enforce this plan; it is the team's current policy and can change. It is not an offer, a promise of any price or return, or an investment.

### Changing the protocol payout wallet

Only the factory admin can change it, and only in two steps: a proposal, then execution at least **48 hours** later. The pending change is public. The admin or the current payout wallet can cancel it, and a change of admin clears it.

### For creators (once you can launch)

- Use **Create**. You need a PQ account; the wallet that creates the collection must be that account's cosigner, and the account needs enough launch credits (see [Burn to launch](#burn-to-launch)).
- **Art:** upload a palette and 32x32 pixel layers in up to 16 categories with up to 64 traits each (weights 1 to 10,000), then seal. Or point to existing metadata with a base URI. After launch the collection has no owner and cannot be changed.
- **Settings:** supply, price, per-wallet limit, start and end time, royalty 0 to 10%.
- **Payouts:** mint revenue (minus the primary fee) and royalties are sent straight to the wallet that created the collection. The account's current cosigner can point them at another wallet. Use a normal wallet as the payout address.
- **Name rules:** name up to 64 characters, symbol up to 16, description up to 1,000; printable ASCII without `"` and `\`.

## 9. Security model

### What the post-quantum signature protects

Everything inside the vault: your NFTs, your ETH balance and your listings. During the beta, every action that takes something out needs both a valid LMS signature and a transaction from your cosigner wallet. Neither one alone can move your assets.

### What it does not protect

- **Your wallet.** Its ECDSA key sends transactions, pays gas and pays for mints and purchases. ETH and NFTs held in the wallet itself are protected by that key only.
- **NFTs withdrawn to a wallet,** and any sale on another marketplace.
- **The chain itself.** Robinhood Chain is an Arbitrum Orbit chain (the contracts read its ArbSys precompile). The chain, its bridge and its infrastructure rely on classical cryptography.
- **The sequencer.** It orders transactions and produces blocks. It could influence the block hashes that traits are drawn from, and it is trusted not to.
- **The website.** The app builds and signs your operations in your browser. A tampered front-end with your password could ask you to approve something else, and your wallet cannot decode what the PQ key signed. Use the official site.
- **Admin and payout keys.** The factory admin key, the payout wallets and the deployer are ECDSA keys. The admin cannot touch user funds, NFTs, listings or existing collections; it controls the launch gate, the creator allowlist, the burn-to-launch settings (launch pass and burns per launch, 0 to 100) and (with the 48-hour delay) the protocol payout wallet.
- **The house account's cosigner wallet** (an ECDSA key) can set, replace or cancel the Genesis free-mint list until the free mint starts, so until then it alone controls who may mint the unminted part of the reserve (see [Reserve and the free mint](#reserve-and-the-free-mint)). From the start of the free mint the list is final. It cannot move items already in PQ #1 or in anyone else's account.

### One-time leaves, and why the app tracks them

An LMS key has 1,024 leaves, and each leaf may sign only one message. Signing two different messages with the same leaf would weaken the key. So:

- the vault spends a leaf as soon as its signature checks out, even if the action then fails;
- the app records a leaf as used **before** it signs. A device that signed last continues in order with the next leaf. In every other case (a new device, a device with no record of the key, or another device signed past it) it picks a random leaf from a window of 128 leaves starting 32 above the higher of the chain's counter and its record, so two devices do not land on the same leaf;
- where the browser supports it, tabs take turns, so two tabs cannot pick the same leaf;
- a downloaded key file carries these records to other devices; an imported record gets a margin of 16 leaves;
- the signature is never sent anywhere before you confirm the transaction in your wallet: every check (simulation, gas estimate, recipient check) runs without it first, and the transaction uses a fixed gas limit. If you decline in the wallet, the leaf counts as used on that device and nothing else happens;
- if a signed transaction is mined but reverts before the vault spends its leaf (so the signature is public), the app at once asks for one more transaction that retires that leaf with a no-op.

Leaf 0 of each key signs only its proof of possession. The top 16 leaves are kept for key rotation: ordinary actions never use them, so the key can always be rotated. The signature meter in your account warns from 900 used signatures (about 12% left) and suggests rotating the key.

### Key rotation

**Rotate key** (Vault, Security tab) moves the account to a fresh tree of 1,024 leaves made from the same secret. It uses one signature. Your items and balance stay, but open listings end. Rotate before the meter runs out.

### Recovery with a delay

If you lose the wallet, the key file or the password:

1. Connect the wallet that should control the account, enter the recovery code and choose a password for the new key.
2. Wait the recovery delay (3 days in the deployment defaults; the Security tab shows the live value; the contract allows 1 hour to 90 days).
3. Finalize from that wallet. The account then has the new wallet and key; open listings end.

During the delay the current key and wallet can cancel the recovery. A pending recovery shows at the top of the Security tab. Starting a recovery needs only the recovery code, which is why it waits and can be cancelled.

### Changing the cosigner wallet

Sign the change with your PQ key from the current wallet; the new wallet must then accept it. Open listings end.

### Beta limits

<!-- live:limits -->

- ETH deposits are capped per account and for the whole vault (deployment defaults: 5 ETH per account, 100 ETH in total; the in-app page shows the live values). Sale proceeds are not capped, so nobody can block purchases by filling the vault.
- The vault has no owner, no upgrade path, no pause and no rescue function.
- Unaudited beta: the contracts have not had an external security review.

### Verify the contracts yourself

<!-- live:network -->

Open the addresses in [section 10](#deployments) on the explorer (mainnet: `https://robinhoodchain.blockscout.com`, testnet: `https://explorer.testnet.chain.robinhood.com`). When the source is verified there, compare it with `contracts/src` in the repository. The contracts compile with Solidity 0.8.28, optimizer on with 200 runs, EVM version cancun.

## 10. Technical reference

### Contracts

| Contract | Role |
|---|---|
| `QwaddleVault` | PQ accounts, NFT custody, ETH balances, listings and sales, payouts, recovery, launch credits (burn to launch). No owner; the factory admin can only set the launch pass and the burns per launch. |
| `QwaddleFactory` | Launchpad: creates collections, launch gate and creator allowlist, protocol payout wallet with a 48-hour timelock. Only its collections can enter the vault. |
| `QwaddleCollectionDeployer` | Holds the collection's creation code (to keep the factory under the contract size limit). Deployed by the factory itself; only the factory can use it. |
| `QwaddleCollection` | One ownerless ERC-721 per launch. Mints straight into the vault; on-chain traits with the reveal step, or a base URI. Only the vault can call `burn`. |
| `QwaddleRenderer` | Builds the SVG image and JSON metadata on-chain. |
| `LMSVerifier` | Library: RFC 8554 verification with the SHA-256 precompile; the vault only accepts H10/W4. |
| `PixelLayers` | Library: checks and stores the 32x32 run-length-encoded pixel layers. |

### Operation types

| Code | Name | `opData` | How it is sent |
|---|---|---|---|
| 1 | `OP_OPEN` | main pub ‖ recovery pub ‖ cosigner (packed) | `openAccount` (leaf-0 proofs) |
| 2 | `OP_WITHDRAW_ETH` | `(address to, uint256 amount)` | `execute` |
| 3 | `OP_UNVAULT_NFT` | `(address collection, uint256 tokenId, address to)` | `execute` |
| 4 | `OP_TRANSFER_NFT` | `(address collection, uint256 tokenId, uint256 toAccount)` | `execute` |
| 5 | `OP_LIST` | `(address collection, uint256 tokenId, uint256 price)` | `execute` |
| 6 | `OP_CANCEL` | `(uint256 listingId)` | `execute` |
| 7 | `OP_ROTATE_KEY` | `(bytes newPub, bytes pop)` | `execute` |
| 8 | `OP_SET_COSIGNER` | `(address newCosigner)` | `execute`, then `acceptCosigner` |
| 9 | `OP_CANCEL_RECOVERY` | empty | `execute` |
| 10 | `OP_START_RECOVERY` | `(address newCosigner, bytes newMainPub)` | `startRecovery` (recovery key) |
| 11 | `OP_ROTATE_RECOVERY` | `(bytes newPub, bytes pop)` | `execute` |
| 12 | `OP_BURN_NFT` | `(address collection, uint256 tokenId)` | `execute` |
| 13 | `OP_ARM_LAUNCH` | `(uint256 n)`: armed credits become `n` (0 disarms) | `execute` |

`execute(accountId, opType, opData, deadline, sig)` must be sent by the account's cosigner before `deadline`. The leaf index is read from the signature. If the operation itself fails after the signature checks out, the leaf stays spent and the vault emits `OpFailed`.

### Signature format

- LMS parameter set `LMS_SHA256_M32_H10` (type 6) with `LMOTS_SHA256_N32_W4` (type 3): 2^10 = 1,024 leaves.
- Public key: 56 bytes = LMS type (4) ‖ LM-OTS type (4) ‖ I (16) ‖ T[1] root (32).
- Signature: 2,508 bytes = q (4) ‖ LM-OTS type (4) ‖ C (32) ‖ 67 × 32-byte y ‖ LMS type (4) ‖ 10 × 32-byte path.
- A public key can back only one account role, ever.
- Keys come from a 32-byte secret: each (purpose, chain ID, vault address, key epoch) gets its own tree, so a key is never shared across chains, deployments, roles or rotations.

### Digest and domain separation

Every signed operation signs this 32-byte message:

```text
keccak256(abi.encode(
  DOMAIN_TAG,        // keccak256("QWADDLE_V2")
  block.chainid,
  vault address,
  accountId,
  keyEpoch,          // goes up on rotation and recovery
  leaf,
  opType,
  deadline,          // app default: latest block + 60 minutes
  keccak256(opData)
))
```

A signature therefore cannot be replayed on another chain, another vault deployment, another account, after a key change, or after its deadline. Proofs of possession use `openPopDigest` (names both keys and the cosigner) and `keyPopDigest` (names the account and the purpose).

### Events

| Contract | Events |
|---|---|
| `QwaddleVault` | `AccountOpened`, `Deposited`, `Withdrawn`, `Credited`, `NftDeposited`, `NftMinted`, `NftMoved`, `NftUnvaulted`, `Listed`, `ListingClosed`, `Sold`, `Payout`, `PayoutFailed`, `CollectionPayoutChanged`, `LeafUsed`, `KeyRotated`, `CosignerProposed`, `CosignerChanged`, `RecoveryKeyRotated`, `OpFailed`, `RecoveryStarted`, `RecoveryCancelled`, `RecoveryFinalized`, `LaunchCreditEarned`, `LaunchArmed`, `LaunchCreditsUsed`, `LaunchPassSet`, `LaunchBurnCostChanged` |
| `QwaddleFactory` | `CollectionCreated`, `CreatorAllowed`, `LaunchesOpened`, `AdminTransferStarted`, `AdminTransferred`, `ProtocolPayoutProposed`, `ProtocolPayoutCancelled`, `ProtocolPayoutChanged` |
| `QwaddleCollection` | ERC-721 `Transfer` / `Approval` / `ApprovalForAll`, `TraitsSealed`, `Revealed`, `ReserveSet`, `ReserveMinted`, `ClaimsSet`, `ReserveClaimed` |

`Payout` kinds: 1 mint revenue, 2 primary fee, 3 market fee, 4 royalty. `Credited` reasons: 1 sale proceeds, 5 a refused fee or royalty credited to the seller.

### Deployments

| Network | Chain ID | Vault | Factory | Deploy block |
|---|---|---|---|---|
| Robinhood Chain | 4663 | `0xf663a71fc2a8d7a3a5dab78c982a96edcef4fb3f` | `0xc3e8bb6a3f6617750a483edc44faec8aa4c8874f` | 134849618 |
| Robinhood Chain testnet | 46630 | `0xe5b97f1965675396013f85b3981834671ea613e0` | `0xa8355ccd4bef22884b4dd6d81d09ac2a173fa612` | 162695430 |

Mainnet Genesis: `0x99FD6E50C10464Ea22D24977939eB9E0f79a669A`. Testnet Genesis: `0x2A72481Eb6ede67186C68eceeB96685352bF30AC`.

The app reads these from `app/public/deployments/<chainId>.json`; the in-app version of this page shows the addresses it uses in [Verify the contracts yourself](#verify-the-contracts-yourself). The testnet deployment above runs the previous contract version (Genesis in a single public phase, its 333 reserve already minted). The mainnet deployment runs the version described in this document (Genesis with the 333 reserve, the 13:30–14:30 UTC free-mint window and the automatic release of unminted spots to the public mint) for the launch on Fri Dec 18. Earlier mainnet test deployments are closed: their Genesis mints revert.

### Verify a signature yourself

`contracts/scripts/verify-user-tx.ts` re-checks real transactions independently: it decodes the calldata, rebuilds the signed digest off-chain and runs the LMS verifier from `@qwaddle/pq-signer` on it (it also checks that a 1-bit change makes the signature fail).

```text
cd contracts
RPC_URL=<rpc url> npx tsx scripts/verify-user-tx.ts <txHash> [...]
```

Without `RPC_URL` it uses the public testnet RPC.

## 11. FAQ

**I lost my password.**
The key file cannot be decrypted without it, and nobody can reset it. Use the recovery code (Vault, Security tab, Recover an account) to move the account to a new key. It completes after the recovery delay.

**I lost my key file.**
If this browser still has it, nothing is lost: unlock as usual and download a new backup. Otherwise use the recovery code.

**I lost my recovery code.**
Your account keeps working with the key file, password and wallet. The contract lets the current key replace the recovery key, but the app has no screen for this yet. Until then, keep the key file backup and password especially safe.

**My wallet was compromised.**
A wallet key alone cannot move anything out of your vault: that needs your PQ key too. If you still control the wallet, change the cosigner to a new wallet (Security tab). If you lost access, start a recovery from a new wallet with your recovery code. ETH and NFTs held in the wallet itself are not protected by the vault. If both the wallet and your key file with its password are compromised, the attacker can act as you; move what you can and start a recovery.

**My NFT shows "Revealing".**
Its traits are drawn from the block after the mint and are not stored yet. Open the item and click **Reveal now**, or wait for any mint, transfer, listing or sale in the collection. If nothing stores it within 256 blocks, it gets the fallback traits.

**Why two confirmations when I mint?**
The first transaction is the mint. The second is the reveal, which stores the traits drawn from the next block. You can skip it; the mint stands either way, but then the item needs a reveal within 256 blocks to avoid the fallback traits.

**Can I list on OpenSea?**
Only outside the vault. Withdraw the NFT to your wallet; it is then a normal ERC-721 token that any marketplace supporting Robinhood Chain can trade. Post-quantum protection ends when it leaves the vault, and the contracts publish no royalty information for other marketplaces. You can deposit it back at any time.

**Is a launch credit worth anything?**
No. Credits only let a PQ account launch a collection on Qwaddle. They cannot be sold, moved or turned back into ETH or items, and the admin can change how many a launch needs.

**Am I on the free mint list?**
If your wallet is among the 111 with the most testnet Pebbles at Thu Dec 17, 20:00 UTC, yes. On Fri Dec 18 between 13:30 and 14:30 UTC, connect that same wallet on mainnet, open a PQ account if you have none, and mint your free Genesis. Each listed wallet can mint one item, once, for gas only. After 14:30 UTC the free mint is over and unminted spots go to the public mint; you can still mint in the public phase.

**How do I get on the Genesis WL?**
Open [Genesis WL](#/wl) on qwaddle.app before Thu Dec 17, 20:00 UTC: follow @QwaddlePad on X, like, repost and reply to the Genesis WL post, make your WL card and post it, then send the two post links and sign one message with your wallet. The team reviews every application. WL holders mint one Genesis free in the free mint, Fri Dec 18, 13:30–14:30 UTC, with the same wallet.

**Are Pebbles worth anything?**
No. They are points kept by the Qwaddle server, not a token, and cannot be sold or sent. Testnet season 1 Pebbles decide the top 111 free-mint list; no use for mainnet Pebbles has been announced.

**Is Qwaddle quantum-proof?**
No system can promise that. Qwaddle requires a hash-based LMS signature for every action that takes something out of your vault, so breaking your wallet's ECDSA key alone (for example with Shor's algorithm) is not enough to move what is inside. Your wallet, the chain and the website still rely on classical cryptography (see [Security model](#9-security-model)).

**Is Qwaddle safe to use?**
It is an unaudited beta. The design is meant to reduce specific risks, not remove all risk. Only use amounts you can afford to lose.
