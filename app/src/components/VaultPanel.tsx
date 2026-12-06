import { useEffect, useState } from "react";
import { encodeAbiParameters, isAddress, parseEther, type Address } from "viem";
import { useApp } from "../state";
import { OpType } from "../lib/digest";
import { depositETH, execute, holdings } from "../lib/session";
import { PixelArt } from "./PixelArt";

type Ref = { collection: Address; tokenId: bigint };

export function VaultPanel() {
  const { chain, session, run, version } = useApp();
  const [items, setItems] = useState<readonly Ref[] | null>(null);
  const [deposit, setDeposit] = useState("0.01");
  const [withdraw, setWithdraw] = useState("");
  const [withdrawTo, setWithdrawTo] = useState("");

  useEffect(() => {
    if (chain && session) void holdings(chain, session.accountId).then(setItems);
  }, [chain, session, version]);

  if (!chain || !session) return <section className="panel">Unlock your PQ account to see your vault.</section>;
  const c = chain;
  const s = session;
  const to = (withdrawTo || c.account) as Address;

  const signed = (label: string, op: OpType, data: `0x${string}`) =>
    run(label, (step) => execute(c, s.key, s.accountId, op, data, step));

  return (
    <>
      <section className="panel">
        <h2>ETH in your PQ account</h2>
        <div className="row">
          <label>
            Deposit (ETH)
            <input value={deposit} onChange={(e) => setDeposit(e.target.value)} />
          </label>
          <div>
            <button className="btn" onClick={() => run("Deposit", () => depositETH(c, s.accountId, parseEther(deposit || "0")))}>
              Deposit
            </button>
          </div>
        </div>
        <div className="row">
          <label>
            Withdraw (ETH)
            <input value={withdraw} onChange={(e) => setWithdraw(e.target.value)} />
          </label>
          <label>
            To address (default: this wallet)
            <input value={withdrawTo} placeholder={c.account} onChange={(e) => setWithdrawTo(e.target.value)} />
          </label>
          <div>
            <button
              className="btn purple"
              disabled={!withdraw || !isAddress(to)}
              onClick={() =>
                signed(
                  "Withdraw",
                  OpType.WithdrawEth,
                  encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [to, parseEther(withdraw)]),
                )
              }
            >
              Withdraw (PQ signed)
            </button>
          </div>
        </div>
      </section>

      <section className="panel">
        <h2>Your vaulted NFTs</h2>
        {items === null && <p>Loading…</p>}
        {items?.length === 0 && <p className="muted">Empty. Mint something in the Launchpad.</p>}
        <div className="grid">
          {items?.map((n) => (
            <NftCard key={`${n.collection}-${n.tokenId}`} n={n} signed={signed} defaultTo={c.account} />
          ))}
        </div>
      </section>
    </>
  );
}

function NftCard({
  n,
  signed,
  defaultTo,
}: {
  n: Ref;
  signed: (label: string, op: OpType, data: `0x${string}`) => Promise<boolean>;
  defaultTo: Address;
}) {
  const [price, setPrice] = useState("");
  const [toAccount, setToAccount] = useState("");
  const enc3 = (t: "uint256" | "address", v: bigint | Address) =>
    encodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: t }], [n.collection, n.tokenId, v as never]);

  return (
    <div className="card">
      <PixelArt collection={n.collection} tokenId={n.tokenId} />
      <div className="meta">
        <h3>#{n.tokenId.toString()}</h3>
        <div className="small mono muted">{n.collection.slice(0, 10)}…</div>
        <label className="small">
          List price (ETH)
          <input value={price} onChange={(e) => setPrice(e.target.value)} />
        </label>
        <button className="btn" disabled={!price} onClick={() => signed("List", OpType.List, enc3("uint256", parseEther(price)))}>
          List
        </button>
        <label className="small">
          Send to PQ account #
          <input value={toAccount} onChange={(e) => setToAccount(e.target.value.replace(/\D/g, ""))} />
        </label>
        <button
          className="btn secondary"
          disabled={!toAccount}
          onClick={() => signed("Transfer", OpType.TransferNft, enc3("uint256", BigInt(toAccount)))}
        >
          Transfer
        </button>
        <button
          className="btn danger"
          title="Moves the NFT out of the vault to your wallet. Outside the vault it is a normal, classically secured ERC-721."
          onClick={() => {
            if (confirm("Unvault to your wallet? Outside the vault the NFT is protected only by your classical wallet key."))
              void signed("Unvault", OpType.UnvaultNft, enc3("address", defaultTo));
          }}
        >
          Unvault
        </button>
      </div>
    </div>
  );
}
