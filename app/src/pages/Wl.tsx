/**
 * #/wl: Genesis WL campaign. Five steps: type the wallet address you will mint with (no wallet
 * connection and no signature needed; a connected wallet can fill it in), follow @QwaddlePad, like
 * and reply to the Genesis WL post, make the personal WL card (lib/wlcard.ts) and quote the post
 * with it, then send the wallet, handle and two post links (lib/wl.ts). The team reviews every
 * application by hand; approved wallets get a guaranteed (GTD) mint of 2 Genesis on mainnet in the
 * GTD window with the same wallet.
 *
 * The X steps cannot be checked from here: clicking them only marks them "opened" (saved in this
 * browser), and the copy says the team checks every application.
 * Drafts (wallet, handle, links) are kept in localStorage so a reload or an API outage loses nothing.
 *
 * Copy rules: say "WL"; never say how many spots there are; "WL holders get a guaranteed mint
 * of 2 Genesis"; the only price said is the platform fee ("free mint, 0.00048 ETH platform fee
 * per NFT"); no value or security superlatives.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useApp } from "../state";
import {
  WL_CLOSE_FALLBACK,
  WL_TWEET_ID,
  WL_X_ACCOUNT,
  applyWl,
  cleanHandle,
  cleanWallet,
  followUrl,
  getWlApplication,
  getWlConfig,
  likeUrl,
  parsePostUrl,
  postUrl,
  replyUrl,
  shareIntent,
  type WlApplication,
  type WlConfig,
} from "../lib/wl";
import { PebblesError } from "../lib/pebbles";
import { cardFileName, featuredTraits, renderWlCard, toPngBlob, wlCardInfo, type WlCardInfo } from "../lib/wlcard";
import { MAINNET_URL } from "../lib/launch";
import { claimCount, claimStateFor, readClaimRoot, ZERO_ROOT } from "../lib/claims";
import type { Reader } from "../lib/chain";
import type { Address } from "viem";
import { GENESIS_MINT_CANCELLED } from "../lib/launch";
import { Badge, Button, Callout, Field, Icon, Input, Kicker, Link, Qelvin, colLink, short, useLoad, type IconName } from "../components/ui";

/** Card shown until a valid wallet address is typed. */
const SAMPLE_WALLET = "0x51ed000000000000000000000000000000c0ffee";
const HERO_WALLETS = ["0x7777777777777777777777777777777777777777", "0xabcdefabcdefabcdefabcdefabcdefabcdef0001", "0x00000000000000000000000000000000000000aa"];
const HERO_HANDLES = ["penguin_pal", "icefloe", "qwaddler"];

// ------------------------------------------------------------------ local drafts

interface Draft {
  opened: { follow?: boolean; like?: boolean; reply?: boolean; post?: boolean };
  wallet: string;
  handle: string;
  shareUrl: string;
  replyLink: string;
}
const EMPTY: Draft = { opened: {}, wallet: "", handle: "", shareUrl: "", replyLink: "" };
const DRAFT_KEY = "qwaddle:wl:v2";
/** v1 drafts were kept per connected wallet; the anonymous one carries over. */
const OLD_DRAFT_KEY = "qwaddle:wl:v1:anon";

function readDraft(): Draft {
  try {
    const raw = localStorage.getItem(DRAFT_KEY) ?? localStorage.getItem(OLD_DRAFT_KEY);
    const d = raw ? (JSON.parse(raw) as Partial<Draft>) : {};
    return { ...EMPTY, ...d, opened: { ...(d.opened ?? {}) } };
  } catch {
    return { ...EMPTY, opened: {} };
  }
}
function writeDraft(d: Draft) {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
  } catch {
    /* private mode: the draft lives for this visit only */
  }
}

// ------------------------------------------------------------------ helpers

function applyErrorText(e: unknown): string {
  if (e instanceof PebblesError) {
    if (e.status === 0 || e.status === 503) return "The WL service cannot be reached right now. Your card and links are saved in this browser: try again in a minute.";
    if (e.status === 404) return "WL applications are not live yet. Your links are saved in this browser: try again soon.";
    if (e.status === 400 && /wallet/i.test(e.message)) return "That wallet address was refused. Check it in step 1: 0x followed by 40 characters.";
    if (e.status === 409 && /reviewed/i.test(e.message)) return "This application was already reviewed, so it cannot be changed. Reload to see the result.";
    if (e.status === 409 && /another X account/i.test(e.message)) return "This wallet already applied with another X account. Use that same X handle to update the application, or check the wallet address in step 1.";
    if (e.status === 409 && /another wallet/i.test(e.message)) return "This X account already applied with another wallet. Apply once, with one wallet and one X account.";
    if (e.status === 429) return e.message;
    return e.message;
  }
  return e instanceof Error ? e.message : String(e);
}

const fmtUtc = (ts: number) =>
  new Date(ts * 1000).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" }) + " UTC";

function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const id = window.setInterval(() => setNow(Math.floor(Date.now() / 1000)), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}

/**
 * Renders the card for (wallet, handle), debounced. The preview uses a data: URL (the dev server's
 * CSP has no blob: images); the PNG blob is kept for download and the share sheet.
 */
function useCard(wallet: string, handle: string, delay = 300) {
  const [state, setState] = useState<{ url: string; blob: Blob } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setBusy(true);
    const t = window.setTimeout(async () => {
      try {
        const canvas = await renderWlCard({ wallet, handle });
        const blob = await toPngBlob(canvas);
        if (!live) return;
        setState({ url: canvas.toDataURL("image/png"), blob });
        setErr(null);
      } catch (e) {
        if (live) setErr(e instanceof Error ? e.message : String(e));
      } finally {
        if (live) setBusy(false);
      }
    }, delay);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [wallet, handle, delay]);
  return { card: state, busy, err };
}

// ------------------------------------------------------------------ Genesis GTD list lookup

/** Genesis GTD window on mainnet (Fri Dec 18 2026, 13:30–14:30 UTC), as the copy on this page says. */
const GTD_START = 1797600600;
const GTD_END = 1797604200;
/** The public mint starts when the GTD window ends (Fri Dec 18, 14:30 UTC). */
const publicMintLine = (now: number) =>
  GENESIS_MINT_CANCELLED
    ? "The Genesis mint was cancelled on Fri Dec 18; everyone who minted was refunded in full."
    : now >= GTD_END ? "The public Genesis mint opened on qwaddle.app on Fri Dec 18 at 14:30 UTC." : "The public Genesis mint opens on qwaddle.app on Fri Dec 18 at 14:30 UTC.";

/**
 * Whether `wallet` is on the published Genesis GTD list: the claims file the mint box reads
 * (lib/claims.ts), checked against claimRoot on chain. "unknown" when there is no Genesis on this
 * network, no list on chain yet, or no file with the same root: never "not listed" on a guess.
 */
type Gtd = { kind: "listed"; minted: bigint } | { kind: "not-listed" } | { kind: "unknown" };
async function gtdLookup(r: Reader, wallet: string): Promise<Gtd> {
  const genesis = r.deployment.genesis;
  if (!genesis) return { kind: "unknown" };
  const root = await readClaimRoot(r, genesis);
  if (root.toLowerCase() === ZERO_ROOT) return { kind: "unknown" };
  if ((await claimCount(r.chainId, genesis, root)) == null) return { kind: "unknown" };
  const st = await claimStateFor(r, genesis, root, 2n, wallet as Address);
  return st.kind === "eligible" ? { kind: "listed", minted: st.minted } : { kind: "not-listed" };
}

function useGtd(wallet: string | null, on: boolean): Gtd | undefined {
  const { reader } = useApp();
  const { data } = useLoad(() => (on && reader && wallet ? gtdLookup(reader, wallet) : null), [on, reader, wallet]);
  return on && wallet ? data ?? undefined : undefined;
}

// ------------------------------------------------------------------ page

export function Wl() {
  const { chain } = useApp();
  const connected = chain?.account ?? null;
  const now = useNow();

  // drafts (the typed wallet lives in the draft too)
  const [draft, setDraftState] = useState<Draft>(readDraft);
  const setDraft = useCallback(
    (f: (d: Draft) => Draft) =>
      setDraftState((d) => {
        const n = f(d);
        writeDraft(n);
        return n;
      }),
    [],
  );
  const markOpened = (k: keyof Draft["opened"]) => setDraft((d) => ({ ...d, opened: { ...d.opened, [k]: true } }));
  const wallet = cleanWallet(draft.wallet);

  // config (falls back to the built-in values when the API has no WL routes yet)
  const [config, setConfig] = useState<WlConfig | null>(null);
  useEffect(() => {
    let live = true;
    getWlConfig().then(
      (c) => live && setConfig(c),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);
  const account = config?.account || WL_X_ACCOUNT;
  const tweetId = config?.tweetId || WL_TWEET_ID;
  const closesAt = config?.closesAt || WL_CLOSE_FALLBACK;
  const opensAt = config?.opensAt ?? null;
  const notYet = opensAt != null && now < opensAt;
  const closed = now >= closesAt || (config ? !config.open && !notYet : false);

  // the wallet's application
  const [app, setApp] = useState<WlApplication | null | undefined>(undefined);
  const [appErr, setAppErr] = useState<string | null>(null);
  const [appTry, setAppTry] = useState(0);
  useEffect(() => {
    setApp(undefined);
    setAppErr(null);
    if (!wallet) return;
    let live = true;
    getWlApplication(wallet).then(
      (a) => live && setApp(a),
      (e) => {
        if (!live) return;
        setApp(null);
        setAppErr(e instanceof PebblesError && e.status === 404 ? null : applyErrorText(e));
      },
    );
    return () => {
      live = false;
    };
  }, [wallet, appTry]);

  // A known application fills in the handle the wallet applied with.
  useEffect(() => {
    if (app?.xHandle && !draft.handle) setDraft((d) => ({ ...d, handle: app.xHandle }));
  }, [app, draft.handle, setDraft]);

  const handle = cleanHandle(draft.handle);
  const status = app?.status;
  const canEdit = !closed && !notYet && status !== "approved" && status !== "rejected";

  // A sent application means the X steps were done (the opened marks live in one browser only).
  const steps = {
    wallet: !!wallet,
    follow: !!draft.opened.follow || !!app,
    article: !!(draft.opened.like && draft.opened.reply) || !!app,
    card: !!(handle && wallet && draft.opened.post) || !!app,
    submit: !!app,
  };

  // After applications close: the typed wallet (and a connected one) looked up on the GTD list.
  const gtd = useGtd(wallet, closed);
  const other = closed && connected && connected.toLowerCase() !== wallet?.toLowerCase() ? connected : null;
  const gtdOther = useGtd(other, closed);
  const genesis = useApp().reader?.deployment.genesis;

  if (closed) {
    return (
      <div className="page wl-page">
        <Hero closesAt={closesAt} closed={closed} notYet={notYet} opensAt={opensAt} />

        <section className="wl-step wl-check px-frame" aria-labelledby="wl-check-h">
          <div className="wl-step-h">
            <h2 id="wl-check-h" className="wl-step-t">
              Check your wallet
            </h2>
          </div>
          <div className="wl-step-b">
            <WalletStep value={draft.wallet} wallet={wallet} connected={connected} locked={false} checkOnly onChange={(v) => setDraft((d) => ({ ...d, wallet: v }))} />
          </div>
        </section>

        {wallet && gtd?.kind === "listed" && <GtdPanel wallet={wallet} minted={gtd.minted} now={now} genesis={genesis} />}
        {other && gtdOther?.kind === "listed" && <GtdPanel wallet={other} minted={gtdOther.minted} now={now} genesis={genesis} connected />}
        {app && <StatusPanel app={app} wallet={wallet!} closed={closed} />}
        {app && gtd?.kind === "not-listed" && (
          <Callout tone="feet" icon="info">
            <span>
              <span className="mono">{short(wallet!)}</span> is not on the Genesis GTD list. {publicMintLine(now)}
            </span>
          </Callout>
        )}
        {!app && gtd?.kind !== "listed" && <ClosedPanel checked={!!wallet && app === null && !appErr} typed={!!wallet} notListed={gtd?.kind === "not-listed"} now={now} />}
        {other && gtdOther?.kind === "not-listed" && (
          <Callout tone="feet" icon="info">
            <span>
              The connected wallet <span className="mono">{short(other)}</span> is not on the Genesis GTD list.
            </span>
          </Callout>
        )}
        {appErr && (
          <Callout tone="feet" icon="alert">
            <span>Could not check your application right now. {appErr}</span>{" "}
            <Button size="sm" variant="ghost" icon="refresh" onClick={() => setAppTry((n) => n + 1)}>
              Check again
            </Button>
          </Callout>
        )}
      </div>
    );
  }

  return (
    <div className="page wl-page">
      <Hero closesAt={closesAt} closed={closed} notYet={notYet} opensAt={opensAt} />

      {app && <StatusPanel app={app} wallet={wallet!} closed={closed} />}
      {appErr && (
        <Callout tone="feet" icon="alert">
          <span>Could not check your application right now. {appErr}</span>{" "}
          <Button size="sm" variant="ghost" icon="refresh" onClick={() => setAppTry((n) => n + 1)}>
            Check again
          </Button>
        </Callout>
      )}

      <ol className="wl-steps" aria-label="How to apply">
        <Step n={1} title="Your wallet address" done={steps.wallet} doneLabel={app ? "Found" : "Added"}>
          <WalletStep
            value={draft.wallet}
            wallet={wallet}
            connected={connected}
            locked={!!app && !canEdit}
            onChange={(v) => setDraft((d) => ({ ...d, wallet: v }))}
          />
        </Step>

        <Step n={2} title={`Follow @${account} on X`} done={steps.follow} doneLabel="Opened">
          <p className="wl-p">News, mint times and WL results are posted there first.</p>
          <div className="wl-actions">
            <XButton href={followUrl(account)} onClick={() => markOpened("follow")} icon="users" primary={!steps.follow}>
              Follow @{account}
            </XButton>
          </div>
        </Step>

        <Step n={3} title="Like and reply" done={steps.article} doneLabel="Opened">
          <p className="wl-p">
            Open the{" "}
            <a className="wl-link" href={postUrl(account, tweetId)} target="_blank" rel="noreferrer noopener">
              Genesis WL post <Icon name="ext" size="sm" />
            </a>
            , like it and leave a reply. You will paste the link to your reply in step 5.
          </p>
          <div className="wl-actions">
            <XButton href={likeUrl(tweetId)} onClick={() => markOpened("like")} icon="star" done={draft.opened.like}>
              Like
            </XButton>
            <XButton href={replyUrl(tweetId)} onClick={() => markOpened("reply")} icon="send" done={draft.opened.reply}>
              Reply
            </XButton>
          </div>
        </Step>

        <Step n={4} title="Quote our post with your card" done={steps.card} doneLabel="Posted" wide>
          <CardStep wallet={wallet} handleRaw={draft.handle} handle={handle} account={account} tweetId={tweetId} onHandle={(v) => setDraft((d) => ({ ...d, handle: v }))} onPosted={() => markOpened("post")} locked={!canEdit && !!app} appHandle={app?.xHandle} />
        </Step>

        <Step n={5} title="Send your application" done={steps.submit} doneLabel={status === "approved" ? "Approved" : status === "rejected" ? "Reviewed" : "Received"}>
          <div className="wl-submit-wrap">
          <SubmitStep
            wallet={wallet}
            handle={handle}
            tweetId={tweetId}
            draft={draft}
            setDraft={setDraft}
            app={app}
            canEdit={canEdit}
            closed={closed}
            notYet={notYet}
            opensAt={opensAt}
            onApplied={setApp}
          />
            <aside className="wl-next" aria-labelledby="wl-next-h">
              <h3 id="wl-next-h">What happens next</h3>
              <ol>
                <li>The team checks your follow, like, reply and card quote.</li>
                <li>Approved wallets go on the Genesis guaranteed (GTD) mint list. Check back here with the same wallet address to see your status.</li>
                <li>
                  WL holders get a guaranteed mint of 2 Genesis on mainnet: <b>Fri Dec 18, 13:30–14:30 UTC</b>, with the same wallet. Free mint, with a small platform fee of 0.00048 ETH per NFT.
                </li>
              </ol>
            </aside>
          </div>
        </Step>
      </ol>

      <p className="wl-foot small">
        No wallet connection or signature needed to apply. The team checks every application by hand: follows, likes, replies and card quotes. Apply once, with one wallet and one X account. Bot and look-alike accounts are not approved.
      </p>
    </div>
  );
}

// ------------------------------------------------------------------ hero

function Hero({ closesAt, closed, notYet, opensAt }: { closesAt: number; closed: boolean; notYet: boolean; opensAt: number | null }) {
  const [cards, setCards] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    (async () => {
      for (let i = 0; i < HERO_WALLETS.length; i++) {
        try {
          const c = await renderWlCard({ wallet: HERO_WALLETS[i], handle: HERO_HANDLES[i] });
          // Small copies: the fan shows them at a few hundred pixels.
          const small = document.createElement("canvas");
          small.width = 800;
          small.height = 450;
          small.getContext("2d")!.drawImage(c, 0, 0, 800, 450);
          const url = small.toDataURL("image/png");
          if (!live) return;
          setCards((a) => [...a, url]);
        } catch {
          return;
        }
      }
    })();
    return () => {
      live = false;
    };
  }, []);
  return (
    <header className="wl-hero px-frame rise">
      <div className="wl-hero-sky" aria-hidden />
      <div className="wl-hero-copy">
        <Kicker tone="gold">Qwaddle Genesis</Kicker>
        <h1 className="wl-title">
          Genesis <span className="wl-title-wl">WL</span>
        </h1>
        <p className="wl-lede">WL holders get a guaranteed mint of 2 Genesis on mainnet, Fri Dec 18, 13:30–14:30 UTC.</p>
        <div className="wl-hero-meta">
          {closed ? (
            <Badge tone="neutral" icon="clock">
              Applications closed
            </Badge>
          ) : notYet && opensAt ? (
            <Badge tone="soon" icon="clock">
              Opens {fmtUtc(opensAt)}
            </Badge>
          ) : (
            <Badge tone="live">Applications open</Badge>
          )}
          {!closed && <span className="small wl-hero-close">Closes {fmtUtc(closesAt)}</span>}
        </div>
      </div>
      <div className="wl-fan" aria-hidden>
        {cards.map((u, i) => (
          <img key={i} src={u} alt="" className={`wl-fan-card f${i}`} width={800} height={450} />
        ))}
        {cards.length === 0 && <div className="wl-fan-card f1 wl-fan-ghost" />}
      </div>
    </header>
  );
}

// ------------------------------------------------------------------ steps

function Step({ n, title, done, doneLabel, wide, children }: { n: number; title: string; done: boolean; doneLabel: string; wide?: boolean; children: ReactNode }) {
  return (
    <li className={`wl-step px-frame ${done ? "is-done" : ""} ${wide ? "is-wide" : ""}`}>
      <div className="wl-step-h">
        <span className="wl-step-n" aria-hidden>
          {done ? <Icon name="check" /> : n}
        </span>
        <h2 className="wl-step-t">
          <span className="sr-only">Step {n}: </span>
          {title}
        </h2>
        {done && (
          <span className="wl-step-done">
            <Badge tone={doneLabel === "Approved" ? "gold" : "pq"} icon="check">
              {doneLabel}
            </Badge>
          </span>
        )}
      </div>
      <div className="wl-step-b">{children}</div>
    </li>
  );
}

function XButton({ href, onClick, icon, children, primary, done }: { href: string; onClick: () => void; icon: IconName; children: ReactNode; primary?: boolean; done?: boolean }) {
  return (
    <a className={`btn ${primary ? "primary" : "secondary"} wl-xbtn`} href={href} target="_blank" rel="noreferrer noopener" onClick={onClick}>
      {done ? <Icon name="check" /> : <Icon name={icon} />}
      {children}
      <Icon name="ext" size="sm" />
    </a>
  );
}

// ------------------------------------------------------------------ step 1: wallet address

function WalletStep({
  value,
  wallet,
  connected,
  locked,
  checkOnly,
  onChange,
}: {
  value: string;
  wallet: string | null;
  connected: string | null;
  locked: boolean;
  /** After applications close: the field only looks a wallet up. */
  checkOnly?: boolean;
  onChange: (v: string) => void;
}) {
  const [touched, setTouched] = useState(false);
  const raw = value.trim();
  const error =
    !raw || wallet
      ? null
      : /^0x0{40}$/i.test(raw)
        ? "That is the zero address. Enter the wallet you will mint with."
        : /^0x[0-9a-fA-F]{40}$/.test(raw)
          ? "The checksum does not match. Paste the address again, or type it all in lowercase."
          : "Not a wallet address: 0x followed by 40 characters (0-9, a-f).";
  const showErr = !!error && (touched || raw.length >= 42);
  const useConnected = connected && connected.toLowerCase() !== wallet;
  return (
    <>
      <p className="wl-p">
        {checkOnly
          ? "Paste a wallet address to see its WL application and whether it is on the Genesis GTD list. No wallet connection needed."
          : "Paste the wallet address you will mint with on mainnet. No wallet connection and no signature: just the address."}
      </p>
      <Field label="Wallet address" error={showErr ? error : null} hint={
          showErr ? undefined : wallet ? (
            <>
              {locked ? "Your application uses" : checkOnly ? "Wallet:" : "Minting wallet:"} <span className="mono wl-addr wl-addr-full">{wallet}</span>
            </>
          ) : (
            "0x followed by 40 characters."
          )
        }>
        {(id, d) => (
          <Input
            id={id}
            aria-describedby={d}
            icon="wallet"
            mono
            placeholder="0x…"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={44}
            value={value}
            invalid={showErr}
            onChange={(e) => onChange(e.target.value)}
            onBlur={() => setTouched(true)}
          />
        )}
      </Field>
      {useConnected && (
        <div className="wl-actions">
          <Button size="sm" variant="ghost" icon="wallet" onClick={() => onChange(connected)}>
            Use connected wallet ({short(connected)})
          </Button>
        </div>
      )}
      {!checkOnly && (
        <Callout tone="gold" icon="alert">
          This is the wallet that will mint on mainnet. Double-check it: we can't change it later.
        </Callout>
      )}
    </>
  );
}

// ------------------------------------------------------------------ step 4: card

function CardStep({
  wallet,
  handleRaw,
  handle,
  account,
  tweetId,
  onHandle,
  onPosted,
  locked,
  appHandle,
}: {
  wallet: string | null;
  handleRaw: string;
  handle: string | null;
  account: string;
  tweetId: string;
  onHandle: (v: string) => void;
  onPosted: () => void;
  locked: boolean;
  appHandle?: string;
}) {
  const sample = !wallet;
  const shownHandle = (locked && appHandle) || handle || "yourname";
  const { card, busy, err } = useCard(wallet ?? SAMPLE_WALLET, shownHandle);
  const [info, setInfo] = useState<WlCardInfo | null>(null);
  useEffect(() => {
    let live = true;
    wlCardInfo(wallet ?? SAMPLE_WALLET).then(
      (i) => live && setInfo(i),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [wallet]);
  const ready = !!card && !sample && !!handle;
  const file = useMemo(() => (card && handle ? new File([card.blob], cardFileName(handle), { type: "image/png" }) : null), [card, handle]);
  const canShareFile = useMemo(() => {
    try {
      return !!file && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
    } catch {
      return false;
    }
  }, [file]);
  const [shareErr, setShareErr] = useState<string | null>(null);
  const quote = postUrl(account, tweetId);
  const text = `Applied for the Qwaddle Genesis WL 🐧 The first post-quantum NFT marketplace on Robinhood Chain.`;

  const download = () => {
    if (!card || !handle) return;
    const a = document.createElement("a");
    a.href = card.url;
    a.download = cardFileName(handle);
    document.body.appendChild(a);
    a.click();
    a.remove();
  };
  const shareFile = async () => {
    if (!file) return;
    setShareErr(null);
    try {
      await navigator.share({ files: [file], text: `${text} ${quote}` });
      onPosted();
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") setShareErr("Sharing did not work on this device. Download the card and attach it to your quote instead.");
    }
  };

  const handleErr = handleRaw.trim() && !handle ? "Use your X handle: 1 to 15 letters, numbers or _." : null;
  return (
    <div className="wl-card-step">
      <div className="wl-card-form">
        <p className="wl-p">Every wallet gets its own Genesis penguin, colours and card code. Add your X handle, download your card, then quote our Genesis WL post with the card attached.</p>
        <Field label="Your X handle" hint={handleErr ? undefined : locked ? "Your application uses this handle." : "Without the @. It goes on your card and in your application."} error={handleErr}>
          {(id, d) => (
            <Input
              id={id}
              aria-describedby={d}
              icon="user"
              placeholder="yourhandle"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={16}
              value={locked && appHandle ? appHandle : handleRaw}
              disabled={locked}
              invalid={!!handleErr}
              onChange={(e) => onHandle(e.target.value)}
            />
          )}
        </Field>
        {info && !sample && (
          <ul className="wl-traits" aria-label="Your penguin">
            {featuredTraits(info).map((t) => (
              <li key={t.category}>
                <span className="wl-trait-k">{t.category}</span>
                <span className="wl-trait-v">{t.trait}</span>
              </li>
            ))}
            <li>
              <span className="wl-trait-k">Card</span>
              <span className="wl-trait-v mono">{info.code}</span>
            </li>
          </ul>
        )}
        <div className="wl-actions">
          <Button variant="secondary" icon="download" disabled={!ready} disabledReason={sample ? "Add your wallet address in step 1 first" : !handle ? "Add your X handle first" : undefined} onClick={download}>
            Download card
          </Button>
          {ready ? (
            <a className="btn primary wl-xbtn" href={shareIntent(text, quote)} target="_blank" rel="noreferrer noopener" onClick={onPosted}>
              <Icon name="send" />
              Quote on X
              <Icon name="ext" size="sm" />
            </a>
          ) : (
            <Button variant="primary" icon="send" disabled disabledReason={sample ? "Add your wallet address in step 1 first" : "Add your X handle first"}>
              Quote on X
            </Button>
          )}
          {canShareFile && ready && (
            <Button variant="secondary" icon="upload" onClick={() => void shareFile()}>
              Share card
            </Button>
          )}
        </div>
        <p className="small wl-hint">
          <Icon name="info" size="sm" /> X cannot attach the image for you: download the card first, then add it to your quote before you send it.
        </p>
        {shareErr && (
          <Callout tone="feet" icon="alert">
            {shareErr}
          </Callout>
        )}
      </div>

      <figure className={`wl-preview ${sample ? "is-sample" : ""} ${busy ? "is-busy" : ""}`}>
        <div className="wl-holo">
          {card ? <img src={card.url} alt={sample ? "Sample Genesis WL card" : `Your Genesis WL card for @${shownHandle}`} width={1600} height={900} /> : <div className="wl-preview-ph" />}
          <span className="wl-shine" aria-hidden />
        </div>
        {sample && (
          <figcaption className="wl-sample-tag">
            <Icon name="lock" size="sm" /> Sample card: add your wallet address in step 1 to meet your penguin
          </figcaption>
        )}
        {err && <figcaption className="small wl-err">The card could not be drawn: {err}</figcaption>}
      </figure>
    </div>
  );
}

// ------------------------------------------------------------------ step 5: submit

function SubmitStep({
  wallet,
  handle,
  tweetId,
  draft,
  setDraft,
  app,
  canEdit,
  closed,
  notYet,
  opensAt,
  onApplied,
}: {
  wallet: string | null;
  handle: string | null;
  tweetId: string;
  draft: Draft;
  setDraft: (f: (d: Draft) => Draft) => void;
  app: WlApplication | null | undefined;
  canEdit: boolean;
  closed: boolean;
  notYet: boolean;
  opensAt: number | null;
  onApplied: (a: WlApplication) => void;
}) {
  const [touched, setTouched] = useState({ share: false, reply: false });
  const [tried, setTried] = useState(false);
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  if (app && !canEdit) {
    return <p className="wl-p">{app.status === "approved" ? "Your application was approved. See the mint steps above." : app.status === "rejected" ? "Your application was reviewed. See the result above." : "Applications are closed. Your application is with the team."}</p>;
  }
  if (!app && closed) return <p className="wl-p">Applications are closed.</p>;

  const share = parsePostUrl(draft.shareUrl);
  const reply = parsePostUrl(draft.replyLink);
  const h = handle?.toLowerCase();
  const shareErr = !draft.shareUrl.trim()
    ? "Paste the link to your quote with the card."
    : !share
      ? "This is not a link to an X post (https://x.com/you/status/…)."
      : h && share.handle.toLowerCase() !== h
        ? `This post is by @${share.handle}, not @${handle}.`
        : share.id === tweetId
          ? "This is our post. Paste the link to your own quote with the card."
          : null;
  const replyErr = !draft.replyLink.trim()
    ? "Paste the link to your reply under the Genesis WL post."
    : !reply
      ? "This is not a link to an X post (https://x.com/you/status/…)."
      : h && reply.handle.toLowerCase() !== h
        ? `This reply is by @${reply.handle}, not @${handle}.`
        : reply.id === tweetId
          ? "This is the Genesis WL post itself. Open your reply and copy its link."
          : share && reply.id === share.id
            ? "The reply and the card quote must be two different posts."
            : null;
  const ok = !!wallet && !!handle && !shareErr && !replyErr;

  const submit = async () => {
    setTried(true);
    setErr(null);
    setOkMsg(null);
    if (!ok || !wallet || !handle) return;
    setSending(true);
    try {
      const r = await applyWl({ wallet, xHandle: handle, shareUrl: draft.shareUrl.trim(), replyUrl: draft.replyLink.trim() });
      onApplied(r.application);
      setOkMsg(app ? "Application updated." : "Application received. The team will review it.");
    } catch (e) {
      setErr(applyErrorText(e));
    } finally {
      setSending(false);
    }
  };

  const show = (which: "share" | "reply") => tried || touched[which];
  return (
    <form
      className="wl-submit"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <p className="wl-p">
        Paste both links and send. Your application ties {wallet ? <span className="mono">{short(wallet)}</span> : "your wallet"} to {handle ? <b>@{handle}</b> : "your X handle"}. No wallet connection, no signature, no gas.
        {app ? " You can update your links while your application is under review." : ""}
      </p>
      <Field label="Link to your quote with the card" error={show("share") ? shareErr : null} hint={show("share") && shareErr ? undefined : "Open your quote on X, tap Share, then Copy link."}>
        {(id, d) => (
          <Input
            id={id}
            aria-describedby={d}
            inputMode="url"
            placeholder="https://x.com/yourhandle/status/…"
            autoComplete="off"
            spellCheck={false}
            value={draft.shareUrl}
            invalid={show("share") && !!shareErr}
            onChange={(e) => setDraft((dr) => ({ ...dr, shareUrl: e.target.value }))}
            onBlur={() => setTouched((t) => ({ ...t, share: true }))}
          />
        )}
      </Field>
      <Field label="Link to your reply under the Genesis WL post" error={show("reply") ? replyErr : null} hint={show("reply") && replyErr ? undefined : "Open your reply, tap Share, then Copy link."}>
        {(id, d) => (
          <Input
            id={id}
            aria-describedby={d}
            inputMode="url"
            placeholder="https://x.com/yourhandle/status/…"
            autoComplete="off"
            spellCheck={false}
            value={draft.replyLink}
            invalid={show("reply") && !!replyErr}
            onChange={(e) => setDraft((dr) => ({ ...dr, replyLink: e.target.value }))}
            onBlur={() => setTouched((t) => ({ ...t, reply: true }))}
          />
        )}
      </Field>
      {tried && !wallet && <p className="hint err" role="alert">Add your wallet address in step 1 first.</p>}
      {tried && !handle && <p className="hint err" role="alert">Add your X handle in step 4 first.</p>}
      {err && (
        <Callout tone="danger" icon="alert">
          {err}
        </Callout>
      )}
      {okMsg && (
        <Callout tone="aurora" icon="check">
          {okMsg}
        </Callout>
      )}
      <div className="wl-actions">
        <Button type="submit" variant="gold" size="lg" icon="send" loading={sending} disabled={sending || notYet}>
          {app ? "Update application" : "Send application"}
        </Button>
        {notYet && opensAt && <span className="small muted">Opens {fmtUtc(opensAt)}</span>}
      </div>
    </form>
  );
}

// ------------------------------------------------------------------ status

function StatusPanel({ app, wallet, closed }: { app: WlApplication; wallet: string; closed: boolean }) {
  if (app.status === "approved") {
    return (
      <section className="wl-status is-approved px-frame" role="status" aria-labelledby="wl-st-h">
        <div className="wl-status-q">
          <Qelvin pose="celebrate" size={80} />
        </div>
        <div className="wl-status-b">
          <Kicker tone="gold">Approved</Kicker>
          <h2 id="wl-st-h" className="t-brand-lg">
            You're on the Genesis WL
          </h2>
          <p className="muted">WL holders get a guaranteed mint of 2 Genesis. Here is how, for @{app.xHandle}:</p>
          <ol className="wl-howto">
            <li>
              Use this same wallet: <span className="mono">{short(wallet)}</span>.
            </li>
            <li>
              Before the mint, open your PQ vault account on mainnet at{" "}
              <a className="wl-link" href={MAINNET_URL} target="_blank" rel="noreferrer noopener">
                qwaddle.app
              </a>
              .
            </li>
            <li>
              Guaranteed mint of 2: <b>Fri Dec 18, 13:30–14:30 UTC</b>, in the Genesis mint box on qwaddle.app. Free mint, with a small platform fee of 0.00048 ETH per NFT (plus network fees).
            </li>
          </ol>
        </div>
      </section>
    );
  }
  if (app.status === "rejected") {
    return (
      <section className="wl-status is-rejected px-frame" role="status" aria-labelledby="wl-st-h">
        <div className="wl-status-q">
          <Qelvin pose="think" size={80} />
        </div>
        <div className="wl-status-b">
          <Kicker tone="ice">Reviewed</Kicker>
          <h2 id="wl-st-h" className="t-brand-md">
            Not approved this time
          </h2>
          <p className="muted">Thanks for joining in, @{app.xHandle}. This application was not approved. The public Genesis mint opens on qwaddle.app on Fri Dec 18 at 14:30 UTC, and new drops are announced on X.</p>
        </div>
      </section>
    );
  }
  return (
    <section className="wl-status is-pending px-frame" role="status" aria-labelledby="wl-st-h">
      <div className="wl-status-q">
        <Qelvin pose="idle" size={80} />
      </div>
      <div className="wl-status-b">
        <Kicker tone="aurora">Pending</Kicker>
        <h2 id="wl-st-h" className="t-brand-md">
          Application received · under review
        </h2>
        <p className="muted">
          @{app.xHandle} with <span className="mono">{short(wallet)}</span>, sent {fmtUtc(app.updatedAt || app.createdAt)}. The team checks every application by hand.
          {closed ? "" : " You can update your links below until applications close."} Results are posted on X.
        </p>
      </div>
    </section>
  );
}

function ClosedPanel({ checked, typed, notListed, now }: { checked: boolean; typed?: boolean; notListed?: boolean; now: number }) {
  return (
    <section className="wl-status is-closed px-frame" role="status" aria-labelledby="wl-st-h">
      <div className="wl-status-q">
        <Qelvin pose="sleep" size={80} />
      </div>
      <div className="wl-status-b">
        <h2 id="wl-st-h" className="t-brand-md">
          Genesis WL applications are closed
        </h2>
        <p className="muted">
          {checked && notListed
            ? "This wallet did not apply for the WL and is not on the Genesis GTD list. If you used another wallet, enter that address above."
            : checked
              ? "This wallet did not apply. If you applied with another wallet, enter that address above to see your result."
              : notListed
                ? "This wallet is not on the Genesis GTD list."
                : typed
                  ? ""
                  : "Enter your wallet address above to see your WL result and whether you are on the Genesis GTD list."}
          {checked || notListed || !typed ? " " : ""}
          {publicMintLine(now)}
        </p>
      </div>
    </section>
  );
}

function GtdPanel({ wallet, minted, now, genesis, connected }: { wallet: string; minted: bigint; now: number; genesis?: Address; connected?: boolean }) {
  const d = new Date(now * 1000);
  const today = d.getUTCFullYear() === 2026 && d.getUTCMonth() === 11 && d.getUTCDate() === 18;
  const over = GENESIS_MINT_CANCELLED || now >= GTD_END;
  return (
    <section className="wl-status is-approved px-frame" role="status" aria-labelledby={connected ? "wl-gtd-h2" : "wl-gtd-h"}>
      <div className="wl-status-q">
        <Qelvin pose="celebrate" size={80} />
      </div>
      <div className="wl-status-b">
        <Kicker tone="gold">Genesis GTD list{connected ? " · connected wallet" : ""}</Kicker>
        <h2 id={connected ? "wl-gtd-h2" : "wl-gtd-h"} className="t-brand-md">
          You're on the GTD list
        </h2>
        <p className="muted">
          {over ? (
            <>
              {GENESIS_MINT_CANCELLED
                ? "The Genesis mint was cancelled on Fri Dec 18. Everyone who minted was refunded in full and keeps their Genesis."
                : "The GTD window (Fri Dec 18, 13:30–14:30 UTC) has ended. This wallet can still mint in the public mint, within the same 2 per wallet."}
            </>
          ) : (
            <>
              Guaranteed mint of 2, {today ? "today" : "Fri Dec 18,"} <b>13:30–14:30 UTC</b> on the Genesis mint box (
              <Link to="/" className="wl-link">
                Home
              </Link>{" "}
              or{" "}
              {genesis ? (
                <Link to={colLink(genesis)} className="wl-link">
                  collection page
                </Link>
              ) : (
                "collection page"
              )}
              ), with this wallet: <span className="mono wl-addr wl-addr-full">{wallet}</span>.
              {now < GTD_START ? " Open your PQ vault account on mainnet before the window opens." : ""}
            </>
          )}
          {minted > 0n ? ` This wallet minted ${minted} of 2.` : ""}
        </p>
      </div>
    </section>
  );
}
