import { useState } from "react";
import { encodeAbiParameters, isAddress, parseEther, type Address } from "viem";
import { useApp } from "../state";
import { OpType } from "../lib/digest";
import { activeListings, activity, listCollections, type Collection } from "../lib/market";
import { depositETH, execute, holdings } from "../lib/session";
import { KeyPanel } from "../components/KeyPanel";
import { Security } from "../components/Security";
import { ActivityTable } from "../components/ActivityTable";
import { CollectionImg, Empty, Frost, Link, StatusPill, TokenImg, colLink, eth, useLoad } from "../components/ui";
import { mintState } from "../lib/market";
import { loadDraft } from "../lib/studio";

const TABS = [
  ["collected", "Collected"],
  ["created", "Created"],
  ["listings", "Listings"],
  ["activity", "Activity"],
  ["wallet", "Balance"],
  ["security", "Security"],
] as const;

export function Profile({ tab }: { tab: string }) {
  const { chain, session, connectWallet } = useApp();
  if (!chain) {
    return (
      <section className="block narrow">
        <Empty>
          Connect a wallet to open or unlock your PQ vault.
          <div><button className="btn" onClick={connectWallet}>Connect wallet</button></div>
        </Empty>
      </section>
    );
  }
  return (
    <section className="block">
      <KeyPanel />
      {session && (
        <>
          <nav className="subtabs">
            {TABS.map(([k, label]) => (
              <Link key={k} to={`/me/${k}`} className={tab === k ? "on" : ""}>
                {label}
              </Link>
            ))}
          </nav>
          {tab === "collected" && <Collected />}
          {tab === "created" && <Created />}
          {tab === "listings" && <Listings />}
          {tab === "activity" && <MyActivity />}
          {tab === "wallet" && <Wallet />}
          {tab === "security" && <Security />}
        </>
      )}
    </section>
  );
}

function useCols() {
  const { reader, version } = useApp();
  return useLoad(() => (reader ? listCollections(reader) : null), [reader, version]).data;
}
const byAddr = (cols: Collection[] | undefined) => new Map((cols ?? []).map((c) => [c.address.toLowerCase(), c]));

function Collected() {
  const { chain, session, version } = useApp();
  const cols = byAddr(useCols());
  const { data } = useLoad(() => (chain && session ? holdings(chain, session.accountId) : null), [chain, session, version]);
  if (!data) return <Frost />;
  if (!data.length) return <Empty>Your vault is empty. <Link to="/">Find something to mint.</Link></Empty>;
  return (
    <div className="nft-grid">
      {data.map((n) => {
        const col = cols.get(n.collection.toLowerCase());
        return (
          <Link key={`${n.collection}-${n.tokenId}`} to={`${colLink(n.collection)}/${n.tokenId}`} className="nft">
            {col ? <TokenImg col={col} id={n.tokenId} /> : <Frost />}
            <div className="nft-meta">
              <div className="title">
                {col?.name ?? "…"} #{n.tokenId.toString()}
              </div>
            </div>
          </Link>
        );
      })}
    </div>
  );
}

function Created() {
  const { session } = useApp();
  const cols = useCols();
  const draft = loadDraft();
  if (!cols) return <Frost />;
  const mine = cols.filter((c) => c.creatorAccountId === session!.accountId);
  return (
    <>
      {draft && (draft.details.name || draft.categories.some((c) => c.traits.length)) && (
        <div className="card-lite draft-note">
          Draft in progress: <b>{draft.details.name || "untitled"}</b>
          {draft.collection ? " (created, upload not finished)" : ""} · <Link to="/create">Open studio</Link>
        </div>
      )}
      {!mine.length && <Empty>No collections yet. <Link to="/create">Launch your first drop.</Link></Empty>}
      <div className="nft-grid">
        {mine.map((c) => (
          <Link key={c.address} to={colLink(c.address)} className="nft">
            <CollectionImg col={c} />
            <div className="nft-meta">
              <div className="title">{c.name}</div>
              <div className="small">
                <StatusPill state={mintState(c)} /> {c.totalMinted.toString()}/{c.maxSupply.toString()}
              </div>
            </div>
          </Link>
        ))}
      </div>
    </>
  );
}

function Listings() {
  const { reader, session, version } = useApp();
  const cols = byAddr(useCols());
  const { data } = useLoad(() => (reader ? activeListings(reader) : null), [reader, version]);
  if (!data) return <Frost />;
  const mine = data.filter((l) => l.seller === session!.accountId);
  if (!mine.length) return <Empty>Nothing listed. Open an item you own to list it.</Empty>;
  return (
    <div className="nft-grid">
      {mine.map((l) => {
        const col = cols.get(l.collection.toLowerCase());
        return (
          <Link key={l.id.toString()} to={`${colLink(l.collection)}/${l.tokenId}`} className="nft">
            {col ? <TokenImg col={col} id={l.tokenId} /> : <Frost />}
            <div className="nft-meta">
              <div className="title">
                {col?.name} #{l.tokenId.toString()}
              </div>
              <div className="small">{eth(l.price)} ETH</div>
            </div>
          </Link>
        );
      })}
    </div>
  );
}

function MyActivity() {
  const { reader, session, version } = useApp();
  const cols = byAddr(useCols());
  const { data } = useLoad(() => (reader ? activity(reader) : null), [reader, version]);
  if (!data) return <Frost />;
  const id = session!.accountId;
  const mine = data.filter((a) => a.account === id || (a.kind === "sale" && a.seller === id) || (a.kind === "transfer" && a.from === id));
  return <ActivityTable acts={mine} cols={cols} />;
}

function Wallet() {
  const { chain, session, run } = useApp();
  const c = chain!;
  const s = session!;
  const [deposit, setDeposit] = useState("0.05");
  const [withdraw, setWithdraw] = useState("");
  const [to, setTo] = useState("");
  const dest = (to || c.account) as Address;
  return (
    <div className="form-grid">
      <div className="card-lite">
        <div className="h small-h">Deposit</div>
        <div className="inline">
          <input value={deposit} onChange={(e) => setDeposit(e.target.value.replace(/[^\d.]/g, ""))} />
          <button className="btn" onClick={() => run("Deposit", () => depositETH(c, s.accountId, parseEther(deposit || "0")))}>Deposit ETH</button>
        </div>
        <div className="small muted">Sale proceeds and mint revenue land here too.</div>
      </div>
      <div className="card-lite">
        <div className="h small-h">Withdraw</div>
        <label>Amount (ETH)<input value={withdraw} onChange={(e) => setWithdraw(e.target.value.replace(/[^\d.]/g, ""))} /></label>
        <label>To address (default: this wallet)<input value={to} placeholder={c.account} onChange={(e) => setTo(e.target.value.trim())} /></label>
        <button
          className="btn purple"
          disabled={!withdraw || !isAddress(dest)}
          onClick={() =>
            run("Withdraw", (step) =>
              execute(c, s.key, s.accountId, OpType.WithdrawEth, encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [dest, parseEther(withdraw)]), step),
            )
          }
        >
          Withdraw (PQ signed)
        </button>
      </div>
    </div>
  );
}
