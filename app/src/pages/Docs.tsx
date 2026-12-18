/**
 * Documentation page (#/docs, #/docs/<section>). The text is docs/qwaddle-docs.md itself,
 * imported at build time and rendered by the small Markdown reader below, so the page and
 * the file can never drift apart. `<!-- live:… -->` markers in the file become panels that
 * read the current values from the chain (they are invisible when the file is read on its own).
 */
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import source from "../../../docs/qwaddle-docs.md?raw";
import { factoryAbi, vaultAbi } from "../abi.generated";
import { explorerAddress } from "../lib/chain";
import { hasWindow, listCollections, publicSupply, released } from "../lib/market";
import { fmtUtcRange } from "../lib/stages";
import { isFeeMint } from "../components/MintStages";
import { readLaunchPass } from "../lib/gate";
import { useApp } from "../state";
import { fmtDuration } from "../components/Security";
import { Callout, CopyAddress, Icon, Skeleton, colLink, eth, ethExact, fmtInt, useLoad } from "../components/ui";

// ------------------------------------------------------------------ markdown

type Inline = string;
type Block =
  | { t: "h"; level: 1 | 2 | 3; text: Inline; id: string }
  | { t: "p"; lines: Inline[] }
  | { t: "ul" | "ol"; items: Inline[] }
  | { t: "quote"; text: Inline }
  | { t: "code"; text: string }
  | { t: "table"; head: Inline[]; rows: Inline[][] }
  | { t: "live"; name: string };

/** GitHub's heading anchors: lower case, punctuation dropped, spaces to hyphens. */
export function slug(text: string) {
  return text
    .replace(/[`*]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s/g, "-");
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

function parse(md: string): Block[] {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
      continue;
    }
    const live = /^<!--\s*live:([a-z-]+)\s*-->$/.exec(line.trim());
    if (live) {
      out.push({ t: "live", name: live[1]! });
      i++;
      continue;
    }
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    if (h) {
      out.push({ t: "h", level: h[1]!.length as 1 | 2 | 3, text: h[2]!, id: slug(h[2]!) });
      i++;
      continue;
    }
    if (line.startsWith("```")) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.startsWith("```")) body.push(lines[i++]!);
      i++;
      out.push({ t: "code", text: body.join("\n") });
      continue;
    }
    if (line.startsWith("|")) {
      const rows: string[] = [];
      while (i < lines.length && lines[i]!.startsWith("|")) rows.push(lines[i++]!);
      out.push({ t: "table", head: cells(rows[0] ?? ""), rows: rows.slice(2).map(cells) });
      continue;
    }
    if (line.startsWith("> ")) {
      const q: string[] = [];
      while (i < lines.length && lines[i]!.startsWith(">")) q.push(lines[i++]!.replace(/^>\s?/, ""));
      out.push({ t: "quote", text: q.join(" ") });
      continue;
    }
    const ul = /^- /;
    const ol = /^\d+\. /;
    if (ul.test(line) || ol.test(line)) {
      const re = ul.test(line) ? ul : ol;
      const items: string[] = [];
      while (i < lines.length && re.test(lines[i]!)) items.push(lines[i++]!.replace(re, ""));
      out.push({ t: re === ul ? "ul" : "ol", items });
      continue;
    }
    const p: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !/^(#|```|\||> |- |\d+\. |<!--)/.test(lines[i]!)) p.push(lines[i++]!);
    out.push({ t: "p", lines: p });
  }
  return out;
}

/** `code`, **bold** and [links](href). In-page anchors (#x) become #/docs/x routes; site routes (#/x) stay as they are. */
function inline(text: string): ReactNode {
  const parts: ReactNode[] = [];
  const re = /`([^`]+)`|\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    if (m[1] !== undefined) parts.push(<code key={k++}>{m[1]}</code>);
    else if (m[2] !== undefined) parts.push(<b key={k++}>{inline(m[2])}</b>);
    else {
      const href = m[4]!;
      const internal = href.startsWith("#");
      parts.push(
        internal ? (
          <a key={k++} href={href.startsWith("#/") ? href : `#/docs/${href.slice(1)}`}>
            {inline(m[3]!)}
          </a>
        ) : (
          <a key={k++} href={href} target="_blank" rel="noreferrer noopener">
            {inline(m[3]!)}
          </a>
        ),
      );
    }
    last = re.lastIndex;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts.length === 1 ? parts[0] : parts;
}

// ------------------------------------------------------------------ live panels

function Live({ title, children }: { title: string; children: ReactNode }) {
  return (
    <aside className="dc-live px-frame" aria-label={title}>
      <div className="dc-live-h">
        <Icon name="gauge" size="sm" />
        <span>{title}</span>
      </div>
      <dl className="dc-live-b">{children}</dl>
    </aside>
  );
}

function Row({ k, v }: { k: ReactNode; v: ReactNode }) {
  return (
    <>
      <dt>{k}</dt>
      <dd>{v === undefined ? <Skeleton w={80} h={14} /> : v}</dd>
    </>
  );
}

const pct = (bps: bigint | number) => `${(Number(bps) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;

/** Settled read: the value, null when the contract has no such value (older deployments). */
async function maybe<T>(p: Promise<T>): Promise<T | null> {
  return p.catch(() => null);
}

function useVaultConstants() {
  const { reader } = useApp();
  return useLoad(() => {
    if (!reader) return null;
    const v = { address: reader.deployment.vault, abi: vaultAbi } as const;
    const pc = reader.publicClient;
    return Promise.all([
      maybe(pc.readContract({ ...v, functionName: "MARKET_FEE_BPS" })),
      maybe(pc.readContract({ ...v, functionName: "PRIMARY_FEE_BPS" })),
      maybe(pc.readContract({ ...v, functionName: "RECOVERY_DELAY" })),
      maybe(pc.readContract({ ...v, functionName: "ACCOUNT_BALANCE_CAP" })),
      maybe(pc.readContract({ ...v, functionName: "GLOBAL_TVL_CAP" })),
      maybe(pc.readContract({ address: reader.deployment.factory, abi: factoryAbi, functionName: "PAYOUT_DELAY" })),
    ]).then(([market, primary, recovery, accountCap, tvlCap, payoutDelay]) => ({ market, primary, recovery, accountCap, tvlCap, payoutDelay }));
  }, [reader]);
}

const dash = <span className="faint">not available</span>;

function LiveFees() {
  const { data, error } = useVaultConstants();
  if (error) return <Callout tone="danger" icon="alert">Could not read the live values: {error}</Callout>;
  return (
    <Live title="Live values on this network">
      <Row k="Market fee" v={data ? (data.market === null ? dash : pct(data.market)) : undefined} />
      <Row k="Primary fee on mints" v={data ? (data.primary === null ? dash : pct(data.primary)) : undefined} />
      <Row k="Payout change delay" v={data ? (data.payoutDelay === null ? <span className="faint">not on this deployment</span> : fmtDuration(data.payoutDelay)) : undefined} />
    </Live>
  );
}

function LiveLimits() {
  const { data, error } = useVaultConstants();
  if (error) return <Callout tone="danger" icon="alert">Could not read the live values: {error}</Callout>;
  return (
    <Live title="Live values on this network">
      <Row k="Deposit cap per account" v={data ? (data.accountCap === null ? dash : `${eth(data.accountCap)} ETH`) : undefined} />
      <Row k="Deposit cap, whole vault" v={data ? (data.tvlCap === null ? dash : `${eth(data.tvlCap)} ETH`) : undefined} />
      <Row k="Recovery delay" v={data ? (data.recovery === null ? dash : fmtDuration(data.recovery)) : undefined} />
    </Live>
  );
}

function LiveGenesis() {
  const { reader } = useApp();
  const { data, error } = useLoad(
    () => (reader ? listCollections(reader).then((cols) => cols.find((c) => c.official && c.creatorAccountId === 1n) ?? null) : null),
    [reader],
  );
  if (error) return <Callout tone="danger" icon="alert">Could not read the Genesis collection: {error}</Callout>;
  if (data === null) return <Callout icon="info">Genesis is not created on this network yet. The rules below are the deployment settings.</Callout>;
  return (
    <Live title="Genesis on this network">
      <Row k="Price" v={data ? (isFeeMint(data) ? `Free mint · ${ethExact(data.price)} ETH platform fee per NFT (the on-chain mint price)` : `${ethExact(data.price)} ETH`) : undefined} />
      <Row k="Minted" v={data ? `${fmtInt(data.totalMinted)} / ${fmtInt(data.maxSupply)}` : undefined} />
      <Row
        k="Team reserve"
        v={
          data
            ? data.reserve === 0n
              ? "None"
              : hasWindow(data) && !released(data)
                ? `${fmtInt(data.reserve)} (${fmtInt(data.reserveMinted)} minted) · public supply (GTD + public) ${fmtInt(data.maxSupply - data.reserve)} + unminted team reserve`
                : `${fmtInt(data.reserve)} (${fmtInt(data.reserveMinted)} minted) · public supply ${fmtInt(publicSupply(data))}`
            : undefined
        }
      />
      {data && hasWindow(data) && data.claimStart !== null && data.claimEnd !== null && (
        <Row k="GTD window (testnet winners & WL)" v={`${fmtUtcRange(Number(data.claimStart), Number(data.claimEnd))}${released(data) ? " · ended, unminted team reserve released to the public" : ""}`} />
      )}
      <Row k="Per wallet" v={data ? (hasWindow(data) ? `${fmtInt(data.maxPerWallet)} in total (GTD and public together)` : fmtInt(data.maxPerWallet)) : undefined} />
      <Row k="Royalty" v={data ? pct(data.royaltyBps) : undefined} />
      {data && (
        <Row
          k="Collection"
          v={
            <a href={`#${colLink(data.address)}`}>
              {data.name} <Icon name="arrow" size="sm" />
            </a>
          }
        />
      )}
    </Live>
  );
}

function LiveLaunch() {
  const { gate, gateError, reader, version } = useApp();
  const pass = useLoad(() => (reader ? readLaunchPass(reader) : null), [reader, version]).data;
  if (gateError) return <Callout tone="danger" icon="alert">Could not read the launch gate: {gateError}</Callout>;
  return (
    <Live title="Launchpad on this network">
      <Row k="Launches" v={gate ? (gate.launchesOpen ? "Open to everyone" : "Closed (admin and allowlist only)") : undefined} />
      {gate && !gate.launchesOpen && <Row k="Allowlisted creators" v={fmtInt(gate.allowlist.length)} />}
      {pass && <Row k="Genesis burns per launch" v={pass.collection ? (pass.cost === 0 ? "0 (free)" : fmtInt(pass.cost)) : "Burning is off"} />}
    </Live>
  );
}

const NETWORK: Record<number, string> = { 4663: "Robinhood Chain", 46630: "Robinhood Chain testnet", 31337: "Local dev chain" };

function AddressRow({ k, a }: { k: string; a: string }) {
  const url = explorerAddress(a);
  return (
    <Row
      k={k}
      v={
        <span className="dc-addr">
          <CopyAddress address={a} />
          {url && (
            <a href={url} target="_blank" rel="noreferrer noopener" aria-label={`${k} on the explorer`}>
              <Icon name="ext" size="sm" />
            </a>
          )}
        </span>
      }
    />
  );
}

function LiveNetwork() {
  const { reader, readerError } = useApp();
  if (!reader) return readerError ? <Callout tone="danger" icon="alert">Cannot reach the network: {readerError}</Callout> : null;
  const d = reader.deployment as typeof reader.deployment & { genesis?: string };
  return (
    <Live title={`This app: ${NETWORK[reader.chainId] ?? `chain ${reader.chainId}`} (${reader.chainId})`}>
      <AddressRow k="QwaddleVault" a={d.vault} />
      <AddressRow k="QwaddleFactory" a={d.factory} />
      {d.genesis && <AddressRow k="Genesis" a={d.genesis} />}
    </Live>
  );
}

const LIVE: Record<string, () => ReactNode> = {
  fees: () => <LiveFees />,
  limits: () => <LiveLimits />,
  genesis: () => <LiveGenesis />,
  launch: () => <LiveLaunch />,
  network: () => <LiveNetwork />,
};

// ------------------------------------------------------------------ rendering

function renderBlock(b: Block, key: number): ReactNode {
  switch (b.t) {
    case "h": {
      if (b.level === 1) return null; // the page header carries the title
      const H = b.level === 2 ? "h2" : "h3";
      return (
        <H key={key} id={`doc-${b.id}`} className={`dc-h${b.level}`}>
          <a className="dc-anchor" href={`#/docs/${b.id}`} aria-label={`Link to ${b.text}`}>
            #
          </a>
          {inline(b.text)}
        </H>
      );
    }
    case "p": {
      // FAQ entries: a bold question line followed by its answer.
      const q = b.lines.length > 1 && /^\*\*.+\*\*$/.test(b.lines[0]!.trim());
      if (q)
        return (
          <div key={key} className="dc-faq">
            <p className="dc-q">{inline(b.lines[0]!.trim().slice(2, -2))}</p>
            <p>{inline(b.lines.slice(1).join(" "))}</p>
          </div>
        );
      return <p key={key}>{inline(b.lines.join(" "))}</p>;
    }
    case "ul":
    case "ol": {
      const L = b.t;
      return (
        <L key={key}>
          {b.items.map((it, i) => (
            <li key={i}>{inline(it)}</li>
          ))}
        </L>
      );
    }
    case "quote":
      return (
        <Callout key={key} tone="feet" icon="alert">
          {inline(b.text)}
        </Callout>
      );
    case "code":
      return (
        <pre key={key} className="dc-pre px-frame" tabIndex={0}>
          <code>{b.text}</code>
        </pre>
      );
    case "table":
      return (
        <div key={key} className="dc-table-wrap" tabIndex={0}>
          <table className="dc-table">
            <thead>
              <tr>
                {b.head.map((c, i) => (
                  <th key={i} scope="col">
                    {inline(c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((c, j) => (
                    <td key={j} data-label={b.head[j]}>
                      {inline(c)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "live":
      return <Fragment key={key}>{LIVE[b.name]?.() ?? null}</Fragment>;
  }
}

interface TocEntry {
  id: string;
  text: string;
  children: { id: string; text: string }[];
}

function toc(blocks: Block[]): TocEntry[] {
  const out: TocEntry[] = [];
  for (const b of blocks) {
    if (b.t !== "h") continue;
    // The "Contents" list duplicates the sidebar.
    if (b.level === 2 && b.id !== "contents") out.push({ id: b.id, text: b.text, children: [] });
    else if (b.level === 3 && out.length) out[out.length - 1]!.children.push({ id: b.id, text: b.text });
  }
  return out;
}

/** Id of the last section heading above the top of the viewport. */
function useActiveSection(ids: string[]) {
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const top = 120;
      let cur: string | null = null;
      for (const id of ids) {
        const el = document.getElementById(`doc-${id}`);
        if (el && el.getBoundingClientRect().top <= top) cur = id;
      }
      setActive(cur);
    };
    const on = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", on, { passive: true });
    return () => {
      window.removeEventListener("scroll", on);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [ids]);
  return active;
}

function Toc({ entries, active, onPick }: { entries: TocEntry[]; active: string | null; onPick?: () => void }) {
  const activeTop = entries.find((e) => e.id === active || e.children.some((c) => c.id === active))?.id;
  return (
    <ol className="dc-toc">
      {entries.map((e) => (
        <li key={e.id}>
          <a href={`#/docs/${e.id}`} aria-current={activeTop === e.id ? "location" : undefined} onClick={onPick}>
            {e.text}
          </a>
          {e.children.length > 0 && activeTop === e.id && (
            <ol>
              {e.children.map((c) => (
                <li key={c.id}>
                  <a href={`#/docs/${c.id}`} aria-current={active === c.id ? "location" : undefined} onClick={onPick}>
                    {c.text}
                  </a>
                </li>
              ))}
            </ol>
          )}
        </li>
      ))}
    </ol>
  );
}

/** The intro's testnet sentence only on the testnet build; mainnet (and others) keep the plain beta warning. */
const TESTNET_LINE = " On the testnet (chain ID 46630), use test funds only.";
const docSource = Number(import.meta.env.VITE_CHAIN_ID) === 46630 ? source.replace(TESTNET_LINE, " On the testnet, use test funds only.") : source.replace(TESTNET_LINE, "");

export function Docs({ section }: { section?: string }) {
  const blocks = useMemo(() => parse(docSource), []);
  const entries = useMemo(() => toc(blocks), [blocks]);
  const ids = useMemo(() => entries.flatMap((e) => [e.id, ...e.children.map((c) => c.id)]), [entries]);
  const active = useActiveSection(ids);
  const [menuOpen, setMenuOpen] = useState(false);

  // #/docs/<id>: scroll to the heading (the router has just scrolled to the top).
  useEffect(() => {
    if (!section) return;
    const el = document.getElementById(`doc-${section}`);
    if (el) el.scrollIntoView({ block: "start" });
  }, [section]);

  const title = blocks.find((b): b is Extract<Block, { t: "h" }> => b.t === "h" && b.level === 1)?.text ?? "Documentation";
  return (
    <div className="page dc">
      <header className="dc-head rise">
        <span className="kicker">Docs</span>
        <h1 className="t-brand-lg">{title.replace(/^Qwaddle /, "")}</h1>
      </header>
      <div className="dc-grid">
        <nav className="dc-side" aria-label="Documentation sections">
          <details className="dc-menu px-frame" open={menuOpen} onToggle={(e) => setMenuOpen((e.target as HTMLDetailsElement).open)}>
            <summary>
              <Icon name="menu" size="sm" /> On this page
            </summary>
            <Toc entries={entries} active={active} onPick={() => setMenuOpen(false)} />
          </details>
          <div className="dc-side-in">
            <span className="dc-side-t">On this page</span>
            <Toc entries={entries} active={active} />
          </div>
        </nav>
        <article className="dc-body">{blocks.map((b, i) => (b.t === "h" && b.id === "contents" ? null : b.t === "ol" && i > 0 && isContents(blocks, i) ? null : renderBlock(b, i)))}</article>
      </div>
    </div>
  );
}

/** The ordered list right under "## Contents" is the in-file table of contents; the sidebar replaces it. */
function isContents(blocks: Block[], i: number) {
  const prev = blocks[i - 1];
  return prev?.t === "h" && prev.id === "contents";
}
