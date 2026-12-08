/**
 * Turns decoded chain events into Pebbles awards. Pure logic over a store transaction `tx`
 * (see store-memory.js for the interface); the same code runs against Postgres and memory.
 *
 * Events of one chunk are applied in chain order (block, logIndex). Each event is applied at
 * most once: tx.markSeen(txHash, logIndex) fails for an event already applied, and the
 * whole chunk is one database transaction with the cursor update, so a crash in the middle
 * leaves nothing half done.
 */
import { RULES, dayOf } from "./rules.js";

const lower = (a) => String(a).toLowerCase();

/** Applies one event. `ev`: { name, args, txHash, logIndex, block, ts, address }. */
export async function applyEvent(tx, ev, { reserveKeys = new Set(), rules = RULES } = {}) {
  if (!(await tx.markSeen(ev.txHash, ev.logIndex))) return false;
  const ref = `${ev.txHash}:${ev.logIndex}`;
  const base = { ref, ts: ev.ts, block: ev.block };
  const a = ev.args;
  switch (ev.name) {
    case "AccountOpened": {
      const w = lower(a.cosigner);
      await tx.setCosigner(a.accountId.toString(), w);
      await tx.ensureCode(w);
      if (await tx.setOpened(w, ev.ts)) await tx.award({ ...base, wallet: w, kind: "account", points: rules.accountOpen });
      await settleReferral(tx, w, ev, rules);
      break;
    }
    case "CosignerChanged": {
      await tx.setCosigner(a.accountId.toString(), lower(a.cosigner));
      break;
    }
    case "NftMinted": {
      const collection = lower(a.collection);
      // A reserve mint (ReserveMinted / ReserveClaimed in the same tx, same first id) earns nothing.
      if (reserveKeys.has(`${ev.txHash}|${collection}|${a.firstTokenId}`)) break;
      const account = a.accountId.toString();
      const w = await tx.getCosigner(account);
      if (!w) break;
      const qty = Number(a.quantity);
      const day = dayOf(ev.ts);
      const key = `mint:${day}:${w}`;
      const used = await tx.getCounter(key);
      const n = Math.max(0, Math.min(qty, rules.mintItemsPerDay - used));
      if (n > 0) {
        await tx.addCounter(key, n);
        await tx.award({ ...base, wallet: w, kind: "mint", points: n * rules.mintPerItem, note: `${n} of ${qty}` });
      }
      await tx.setActive(w, ev.ts);
      await settleReferral(tx, w, ev, rules);
      // The creator earns when another wallet mints its collection.
      const col = await tx.getCollection(collection);
      if (col && col.creatorAccount !== account) {
        const cw = await tx.getCosigner(col.creatorAccount);
        if (cw && cw !== w) {
          const ckey = `creator_mint:${collection}`;
          const cused = await tx.getCounter(ckey);
          const pts = Math.max(0, Math.min(qty * rules.creatorMintPerItem, rules.creatorMintMaxPerCollection - cused));
          if (pts > 0) {
            await tx.addCounter(ckey, pts);
            await tx.award({ ...base, wallet: cw, kind: "creator_mint", points: pts });
          }
        }
      }
      break;
    }
    case "Listed": {
      const seller = a.seller.toString();
      await tx.putListing(a.listingId.toString(), { seller, collection: lower(a.collection), price: a.price.toString() });
      const w = await tx.getCosigner(seller);
      if (!w) break;
      const key = `list:${dayOf(ev.ts)}:${w}`;
      if ((await tx.getCounter(key)) < rules.listingsPerDay) {
        await tx.addCounter(key, 1);
        await tx.award({ ...base, wallet: w, kind: "list", points: rules.listPerListing });
      }
      break;
    }
    case "Sold": {
      const listing = await tx.getListing(a.listingId.toString());
      if (!listing) break;
      const buyerAccount = a.buyerAccount.toString();
      const buyer = await tx.getCosigner(buyerAccount);
      const seller = await tx.getCosigner(listing.seller);
      const payer = lower(a.buyer);
      if (!buyer || !seller) break;
      // Anti-wash: same account, same wallet on both sides, or the seller paying.
      if (buyerAccount === listing.seller || buyer === seller || payer === seller) break;
      if (BigInt(a.price) < rules.tradeMinPriceWei) break;
      const day = dayOf(ev.ts);
      const pair = buyer < seller ? `${buyer}|${seller}` : `${seller}|${buyer}`;
      const pairKey = `pair:${day}:${pair}`;
      if ((await tx.getCounter(pairKey)) >= rules.tradesPerPairPerDay) break;
      await tx.addCounter(pairKey, 1);
      for (const [w, kind, pts] of [
        [buyer, "buy", rules.buy],
        [seller, "sell", rules.sell],
      ]) {
        const key = `trade:${day}:${w}`;
        const left = rules.tradePebblesPerDay - (await tx.getCounter(key));
        const give = Math.max(0, Math.min(pts, left));
        if (give > 0) {
          await tx.addCounter(key, give);
          await tx.award({ ...base, wallet: w, kind, points: give });
        }
        await tx.setActive(w, ev.ts);
        await settleReferral(tx, w, ev, rules);
      }
      break;
    }
    case "LaunchCreditEarned": {
      const w = await tx.getCosigner(a.accountId.toString());
      if (w) await tx.award({ ...base, wallet: w, kind: "burn", points: rules.burnForCredit });
      break;
    }
    case "CollectionCreated": {
      const creatorAccount = a.creatorAccountId.toString();
      await tx.putCollection(lower(a.collection), creatorAccount);
      const w = await tx.getCosigner(creatorAccount);
      if (!w) break;
      const key = `launch:${w}`;
      if ((await tx.getCounter(key)) < rules.launchesCounted) {
        await tx.addCounter(key, 1);
        await tx.award({ ...base, wallet: w, kind: "launch", points: rules.launch });
      }
      break;
    }
    default:
      break;
  }
  return true;
}

/**
 * Pays a referral once the referred wallet has a referrer, an open PQ account and a mint or
 * a Pebbles-earning trade. The referrer is paid for its first `referralsPaidPerReferrer`
 * qualifying referred wallets per chain only; the referred wallet always gets its bonus. tx.payReferral flips the "paid" flag atomically, so this is safe to
 * call from the indexer and from a referral bind at the same time.
 */
export async function settleReferral(tx, wallet, ev = {}, rules = RULES) {
  const paid = await tx.payReferral(wallet, rules.referralBindWindowSec);
  if (!paid) return false;
  const base = { ref: `referral:${wallet}`, ts: paid.ts, block: ev.block ?? null };
  // Only the first `referralsPaidPerReferrer` qualifying referred wallets pay the referrer.
  if (await tx.takeCounter(`referrals:${paid.referrer}`, rules.referralsPaidPerReferrer)) {
    await tx.award({ ...base, wallet: paid.referrer, kind: "referral", points: rules.referrer, note: wallet });
  }
  await tx.award({ ...base, wallet, kind: "referred", points: rules.referred, note: paid.referrer });
  return true;
}
