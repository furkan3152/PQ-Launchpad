import { useState } from "react";
import { encodeAbiParameters, parseEther, type Address } from "viem";
import { useApp } from "../state";
import { OpType } from "../lib/digest";
import { activity, chance, fmtPct, readCollection, tokenState, tokenTraits, traitSchema } from "../lib/market";
import { buy, execute } from "../lib/session";
import { Empty, Frost, Link, TokenImg, colLink, eth, short, useLoad } from "../components/ui";
import { ActivityTable } from "../components/ActivityTable";

export function ItemPage({ address, tokenId }: { address: Address; tokenId: bigint }) {
  const { reader, version } = useApp();
  const { data, error } = useLoad(
    () =>
      reader
        ? (async () => {
            const col = await readCollection(reader, address);
            const [schema, traits, state, acts] = await Promise.all([
              traitSchema(reader, col),
              col.onchainTraits ? tokenTraits(reader, address, tokenId) : Promise.resolve([] as number[]),
              tokenState(reader, address, tokenId),
              activity(reader),
            ]);
            const mine = acts.filter(
              (a) =>
                a.collection.toLowerCase() === address.toLowerCase() &&
                (a.kind === "mint" ? tokenId >= a.first && tokenId < a.first + a.quantity : a.tokenId === tokenId),
            );
            return { col, schema, traits, state, acts: mine };
          })()
        : null,
    [reader, address, tokenId, version],
  );
  if (error) return <Empty>This item does not exist (yet).</Empty>;
  if (!data) return <div className="block"><Frost /></div>;
  const { col, schema, traits, state, acts } = data;

  return (
    <section className="item">
      <div className="item-art">
        <TokenImg col={col} id={tokenId} />
        <div className="badges">
          {state.ownerAccount !== 0n && <span className="pill live">In PQ vault</span>}
          {!state.everLeft && <span className="pill pq">PQ-only history</span>}
          {col.onchainTraits && <span className="pill">On-chain SVG</span>}
        </div>
      </div>
      <div className="item-side">
        <Link to={colLink(address)} className="small">{col.name}</Link>
        <h1>
          {col.name} #{tokenId.toString()}
        </h1>
        <div className="small muted">
          Owned by{" "}
          {state.ownerAccount !== 0n ? `PQ account #${state.ownerAccount}` : state.ownerAddress ? `${short(state.ownerAddress)} (outside the vault)` : "-"}
        </div>
        <TradePanel colAddress={address} tokenId={tokenId} state={state} />
        {schema.length > 0 && (
          <div className="panel-lite">
            <div className="h small-h">Traits</div>
            <div className="trait-grid">
              {schema.map((cat, ci) => {
                const t = traits[ci];
                if (t === undefined) return null;
                return (
                  <div key={cat.name} className="trait">
                    <div className="tt">{cat.name}</div>
                    <div className="tv">{cat.traits[t]!.name}</div>
                    <div className="tp">{fmtPct(chance(cat, t))} chance</div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        <div className="panel-lite">
          <div className="h small-h">Item activity</div>
          <ActivityTable acts={acts} cols={new Map([[address.toLowerCase(), col]])} limit={20} />
        </div>
      </div>
    </section>
  );
}

function TradePanel({
  colAddress,
  tokenId,
  state,
}: {
  colAddress: Address;
  tokenId: bigint;
  state: Awaited<ReturnType<typeof tokenState>>;
}) {
  const { chain, session, run, connectWallet } = useApp();
  const [price, setPrice] = useState("");
  const [toAccount, setToAccount] = useState("");
  const owner = !!session && session.accountId === state.ownerAccount;
  const l = state.listing;
  const enc = (t: "uint256" | "address", v: bigint | Address) =>
    encodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: t }], [colAddress, tokenId, v as never]);
  const signed = (label: string, op: OpType, data: `0x${string}`) =>
    run(label, (step) => execute(chain!, session!.key, session!.accountId, op, data, step));

  let validPrice = false;
  try {
    validPrice = !!price && parseEther(price) > 0n;
  } catch {
    validPrice = false;
  }

  return (
    <div className="panel-lite trade">
      {l ? (
        <>
          <div className="small muted">Current price</div>
          <div className="price">
            {eth(l.price)} <small>ETH</small>
          </div>
        </>
      ) : (
        <div className="small muted">Not listed</div>
      )}
      {l && !owner && (
        !chain ? (
          <button className="btn wide" onClick={connectWallet}>Connect to buy</button>
        ) : !session ? (
          <Link to="/me" className="btn wide">Unlock PQ vault to buy</Link>
        ) : (
          <button className="btn wide" onClick={() => run("Buy", () => buy(chain, l.id, session.accountId, l.price))}>
            Buy now into my vault
          </button>
        )
      )}
      {owner && (
        <div className="owner-actions">
          {l ? (
            <button
              className="btn secondary wide"
              onClick={() => signed("Cancel listing", OpType.Cancel, encodeAbiParameters([{ type: "uint256" }], [l.id]))}
            >
              Cancel listing
            </button>
          ) : (
            <div className="inline">
              <input placeholder="Price in ETH" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, ""))} />
              <button className="btn" disabled={!validPrice} onClick={() => signed("List", OpType.List, enc("uint256", parseEther(price)))}>
                List
              </button>
            </div>
          )}
          <div className="inline">
            <input placeholder="Send to PQ account #" value={toAccount} onChange={(e) => setToAccount(e.target.value.replace(/\D/g, ""))} />
            <button
              className="btn secondary"
              disabled={!toAccount}
              onClick={() => signed("Transfer", OpType.TransferNft, enc("uint256", BigInt(toAccount)))}
            >
              Send
            </button>
          </div>
          <button
            className="btn danger wide"
            onClick={() => {
              if (confirm("Move this NFT to your wallet? Outside the vault it is protected only by your classical wallet key."))
                void signed("Unvault", OpType.UnvaultNft, enc("address", chain!.account));
            }}
          >
            Unvault to wallet
          </button>
          <div className="small muted">Every action is signed with a one-time post-quantum key and your wallet.</div>
        </div>
      )}
    </div>
  );
}
