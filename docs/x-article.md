> **Superseded (Dec 14 2026).** This article describes the earlier Dec 11 plan. The current Genesis plan (Fri Dec 18, UTC): team 111 at 13:00; guaranteed (GTD) mint of up to 2 for the top 111 testnet Pebbles wallets and approved WL wallets 13:30–14:30; public from 14:30; free mint with a 0.00048 ETH platform fee per NFT (the on-chain mint price) for everyone; max 2 per wallet in total. Season 1 and WL close Thu Dec 17, 20:00 UTC. See qwaddle-docs.md.

<!--
Headline options:
1. Qwaddle: a post-quantum NFT launchpad on Robinhood Chain
2. Post-quantum vaults on Robinhood Chain: how Qwaddle signs with hash-based keys
3. Genesis mints Friday: inside Qwaddle, the post-quantum NFT launchpad on Robinhood Chain
-->

# Qwaddle: a post-quantum NFT launchpad on Robinhood Chain 🐧

Last week the NSA told the owners of US national security systems to [immediately accelerate their move to post-quantum cryptography](https://www.csoonline.com/article/4256210/nsa-urges-immediate-post-quantum-shift-after-ai-labs-report-cryptography-breakthroughs.html). The same day, nine Bitcoin developers, including Pieter Wuille and Matt Corallo, [called post-quantum signatures their top priority](https://forklog.com/en/bitcoin-developers-to-draft-post-quantum-security-proposals-by-january-2027/), with draft proposals targeted for the end of January 2027.

To be clear: ECDSA is not broken today. A joint US statement the same day said the recent advances are not an immediate and widespread threat, and the details behind the advisory are not public. But the direction is obvious, and I've spent the last months building for it.

Qwaddle is an NFT launchpad and marketplace on Robinhood Chain where anything inside your vault needs a quantum-resistant, hash-based signature to move. Genesis, our first collection, mints on mainnet this **Friday, Dec 11**. Here is how it works, what it protects, and what it doesn't.

## The problem with ECDSA

Every EVM wallet, including every wallet on Robinhood Chain, signs with ECDSA on the secp256k1 curve. Your public key becomes visible on-chain the moment you send your first transaction. Today that's fine: no classical computer can work backwards from a public key to a private key.

Shor's algorithm changes that on a large enough quantum computer. A [March 2026 Google Quantum AI paper](https://research.google/blog/safeguarding-cryptocurrency-by-disclosing-quantum-vulnerabilities-responsibly/) (co-authored with Justin Drake of the Ethereum Foundation and Dan Boneh of Stanford) estimates that breaking 256-bit elliptic curves like secp256k1 takes roughly 1,200 to 1,450 logical qubits. Published demonstrations are still in the tens: IBM and UChicago reported a 70-logical-qubit run in July.

So Q-day isn't here, and nobody knows its date. The issue is that exposed keys stay exposed. A public key you publish in 2026 will still be on-chain whenever that machine shows up.

## What hash-based signatures change

Qwaddle uses LMS (RFC 8554, standardised by NIST in SP 800-208), a hash-based signature scheme built on SHA-256. Its security rests only on the hash function. Shor's algorithm doesn't apply to hashes. The best known quantum attack on them, Grover's algorithm, gives a square-root speed-up, and a 256-bit hash is sized to absorb that.

The trade-off is that each LMS key can only sign a fixed number of times. Our parameters (H10/W4) give **1,024 one-time signatures** per key, and you can rotate to a fresh key whenever you want.

Last week, after new research from Anthropic on lattice-based schemes, [NIST said](https://www.nist.gov/node/1924576) it remains confident in its post-quantum standards. Hash-based signatures are still the most conservative option in that family: they ask you to trust the least new math.

## How the vault works: two keys

Qwaddle doesn't replace your wallet. It adds a second key next to it.

- **Your wallet (ECDSA)** sends transactions and pays gas, so normal EVM tools keep working.
- **Your PQ key (LMS)** is generated in your browser and never sent to a server. It's stored encrypted with your password (AES-256-GCM, PBKDF2 with 600,000 iterations).
- **Your vault account** (PQ #1, PQ #2, ...) holds your NFTs, your ETH balance and your listings.

Putting things in (minting, buying, depositing) needs only your wallet. Anything that leaves the vault (listing, sending, withdrawing, burning) needs **both** your wallet and a fresh LMS signature. A stolen or quantum-broken wallet key alone can't move what's inside. Neither can a stolen key file alone.

Lost your wallet or your key? Your recovery code is a second LMS key. It moves the account to a new wallet and key after a **3-day delay**, and you can cancel any recovery you didn't start.

## Genesis mint: Friday, Dec 11

Genesis is **3,333 pixel penguins**, with art and metadata stored fully on-chain and 10 trait categories. Traits come from the next block hash, so we can't hand-pick them (that part does rely on trusting the chain's sequencer). Price is **0.0014 ETH**, max **3 per wallet**, with a 5% royalty on Qwaddle resales.

The schedule, all times UTC:

- **13:00 · Team:** 222 minted to the treasury account. 111 for the team and 111 as an event budget, handed out over time through several community events.
- **13:30–14:30 · Free mint · Testnet winners:** the top 111 wallets of testnet Pebbles season 1 each mint 1 Genesis for free (gas only).
- **From 14:30 · Public:** 3,000, plus every free-mint spot not minted in the window. The contract releases those automatically when the window closes. Total supply never goes above 3,333.

## Utility: burn to launch

Genesis is the key to the launchpad. Burn 1 Genesis from your vault and you get 1 launch credit. **10 credits launch your own collection**, and there's a pixel editor built in, so you can draw the layers right in the app. Creator payouts go straight to the creator's wallet. Burned items are gone for good.

## Pebbles 🪨: our XP system

Pebbles are Qwaddle's points (penguins gift each other pebbles). They aren't a token, and you can't send or sell them. They come only from on-chain actions, counted by Qwaddle's server:

- Open a vault: +50
- Mint: +10 per item (up to 30 items a day)
- List: +2 (up to 10 a day)
- Buy or sell: +15 each
- Launch a collection: +200 (your first 3)
- Other wallets mint your collection: +2 per item (up to 500)
- Burn a Genesis for a launch credit: +20
- Referral: +100 for you (first 25 friends), +25 for your friend

Trades have anti-wash rules: no self trades, a 0.0001 ETH minimum, at most 3 rewarded trades per wallet pair per day and 300 trade Pebbles per wallet per day. The team can also exclude wash trading and sybil farms.

Testnet season 1 closes **Thu Dec 10, 20:00 UTC**, and the top 111 get the free mint above. On mainnet, Pebbles keep counting. No use for them has been announced.

## Testnet, in short

The testnet runs on Robinhood Chain testnet with test ETH from faucets: the same PQ vaults, a Genesis test mint, open launches and two independent partner drops, Frostbite Crabs and Aurora Seals. After launch it stays up at qwaddle-testnet.onrender.com for anyone who wants to practice first.

## Marketplace and treasury

On the NFT marketplace the fee is 1%, the primary fee on launchpad mints is 2.5%, and royalties are set per collection.

The team plans to use about half of fee revenue to buy Genesis with the house account (PQ #1). Every purchase shows up on the public Treasury page, read straight from the chain. The contracts don't enforce this: it's our current policy, not a promise and not an investment.

## What it protects, and what it doesn't

**Protected:** everything inside the vault. Your NFTs, ETH balance and listings need both your wallet and a valid LMS signature to move.

**Not protected** (these still use classical cryptography):

- your wallet itself, and anything you hold in it, including NFTs you withdraw
- Robinhood Chain, its bridge and its sequencer
- the website: a tampered front-end could ask you to approve something else, so use the official site
- our admin and payout keys (the admin can't touch user funds or NFTs)

Qwaddle is an **unaudited beta**. It removes one specific weakness that Shor's algorithm targets; it doesn't remove all risk. Only use amounts you can afford to lose. You won't see us call it quantum-proof, because nothing honestly is.

## Get started

1. Practice on the testnet: qwaddle-testnet.onrender.com
2. On Friday, open **qwaddle.app**, connect your wallet and create your PQ account. The key is made in your browser.
3. Testnet winners mint free from 13:30 UTC, with the same wallet that is on the list. Public mint opens at 14:30 UTC.

Full docs, including the contract details and every limit: **qwaddle.app/#/docs**

I'm 16 and built Qwaddle alone, mostly in the hours after school. If something here looks wrong to you, reply and tell me; I read every one. 🧊

Furkan
