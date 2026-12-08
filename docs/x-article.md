# Qwaddle: a post-quantum home for your NFTs on Robinhood Chain 🐧

Qwaddle is an NFT marketplace and launchpad on Robinhood Chain where everything you hold inside the vault needs a post-quantum signature to move. Genesis, our first collection, mints on mainnet on **Fri Dec 11**. Here is what we built, how it works, and what it does and does not protect.

## Why we built Qwaddle

Every normal crypto wallet signs with ECDSA. A large enough quantum computer running Shor's algorithm could, in theory, work out an ECDSA private key from its public key, and every wallet that has ever sent a transaction has published its public key. Nobody knows when such a machine will exist. We did not want to wait to find out.

Hash-based signatures such as LMS (RFC 8554) rest only on the security of a hash function (SHA-256). The best known quantum attack on hashes gives only a limited speed-up, which a 256-bit hash is sized to absorb. No system can promise protection against every future attack, but LMS removes the specific weakness Shor's algorithm targets.

## How it works: two keys, one vault

Qwaddle does not replace your wallet. It adds a second key next to it.

- **Your wallet** sends every transaction and pays gas, so everything stays compatible with normal EVM tools.
- **Your PQ key** is an LMS key made in your browser. It never leaves your browser, and it is stored encrypted with your password. One key gives you 1,024 one-time signatures, and you can rotate to a fresh set at any time.
- **Your vault account** (PQ #1, PQ #2, ...) holds your NFTs, your ETH balance and your listings.

Putting things in (minting, buying, depositing) needs only your wallet. Taking anything out (listing, sending, withdrawing, burning) needs **both** your wallet and a fresh LMS signature. A stolen or broken wallet key alone cannot move what is in your vault, and neither can a stolen key file alone.

Lost your wallet or your key? A recovery code moves the account to a new wallet and key after a **3-day** waiting period, so you can stop a recovery you did not start.

## Qwaddle Genesis: our first drop

Genesis is a collection of **3,333** pixel penguins, drawn on a 32x32 grid and stored fully on-chain. Traits are drawn from a future block, so nobody (us included) can pick or preview them.

**Supply.** 333 of the 3,333 are a reserve: 222 for the team (111 team + 111 event budget, handed out over time through several community events, not in one go) and 111 for the free mint of our testnet winners. The other 3,000 are for the public mint, plus every free-mint spot that is not minted in time (more on that below).

**Schedule (Fri Dec 11, all times UTC):**

| Phase | When | Supply | Price |
|---|---|---|---|
| Team | 13:00 | 222 (111 team + 111 event budget), minted into the house account PQ #1 | free |
| Free mint · Testnet winners | 13:30–14:30 | 111, one per winner | free, gas only |
| Public | from 14:30 | 3,000 + unminted free-mint spots | 0.0014 ETH, max 3 per wallet |

**Unminted spots go to the public, automatically.** The free-mint window is written into the contract. When it ends at 14:30 UTC, the contract releases every reserve item not minted by then to the public mint, with no extra transaction: those items are sold like any other public item, at the same price and with the same limit of 3 per wallet. If only 50 winners mint, the public mint can sell 3,061. The total never goes above 3,333, and the mint page shows the exact public number once the free mint is over.

**What our keys can still change.** The free-mint list is set by our house account's cosigner wallet, which is a normal (ECDSA) key. Until the free mint starts at 13:30 UTC that key can still set, replace or cancel the list and the window (with no window, nothing would be released to the public). From 13:30 the list and the window are final, and nobody can change them. The contract caps team mints plus free mints at 333 but does not enforce the 222 / 111 split; we mint exactly 222 at 13:00 and keep that key offline. Every change is public on-chain.

## Utility: burn to launch

Genesis is the key to the launchpad. To launch a collection on Qwaddle, a creator burns **10 Genesis** from their vault (one launch credit each, signed with their PQ key). Burned items are gone for good and their ids are never minted again.

## The launchpad

Creators upload a palette and 32x32 pixel layers, set supply, price, per-wallet limit, start time and royalty, and launch. Every collection mints straight into buyers' vaults and has no owner once it is live. At launch, the launchpad opens step by step: we start with Genesis, and other creators can launch when we open it.

## The marketplace

List, buy and send items between vault accounts. The market fee is 1% of the sale price, and Genesis carries a 5% creator royalty. Fees, mint revenue and royalties are paid straight to normal wallets in the same transaction: the vault holds no revenue. Only your own sale proceeds stay in the vault, in your own account.

## The treasury: in public

Our plan is to use about **half of the fee revenue** to buy Genesis items into the house account PQ #1. Every purchase into PQ #1 and every sale by it is listed on the public Treasury page, read straight from the chain, so anyone can check it. The contracts do not enforce this plan: it is our current team policy and it can change. It is not an investment or a promise of any price or return.

## What it protects, and what it doesn't

**Protected:** everything inside the vault. Your NFTs, your ETH balance and your listings need both your wallet and a valid LMS signature to move.

**Not protected:**

- your wallet itself, and anything you hold in it (including NFTs you withdraw from the vault);
- Robinhood Chain, its bridge and its sequencer, which use classical cryptography;
- the website: a tampered front-end could ask you to approve something else, so use the official site;
- admin and payout keys, which are normal ECDSA keys (the admin cannot touch user funds or NFTs).

Qwaddle is an unaudited beta, with deposit caps while it is young. It is designed to reduce specific risks, not to remove all risk. Only use amounts you can afford to lose.

## Pebbles 🪨

Pebbles are our points: penguins gift each other pebbles. You earn them by opening a vault, minting, listing, trading, launching and bringing friends. They are not a token and cannot be sold or sent.

Testnet season 1 runs until **Thu Dec 10, 20:00 UTC**. The **top 111** wallets on the leaderboard at that moment get the free Genesis mint on mainnet (Fri 13:30–14:30 UTC). After the launch, mainnet Pebbles keep counting; no use for them has been announced.

## Get started

1. Practice on the testnet with free test ETH: qwaddle-testnet.onrender.com
2. On Fri Dec 11, open qwaddle.app, connect your wallet and create your PQ account (the key is made in your browser).
3. Testnet winners: mint your free Genesis between 13:30 and 14:30 UTC. Everyone: the public mint opens at 14:30 UTC.

Read the full docs at qwaddle.app/#/docs.
