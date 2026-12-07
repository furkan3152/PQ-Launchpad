/**
 * Creator Studio (#/create).
 *
 * Wallets that may not create a collection yet (factory.canLaunch is false) see the
 * gate: Genesis progress, the launch milestones and the connected wallet's allowlist
 * status. Allowlisted wallets and the admin (or everyone, once launches are open) get
 * the editor: Details -> Traits -> Preview & launch.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { encodeAbiParameters, formatEther, parseEther } from "viem";
import { useApp, useGate } from "../state";
import { readLaunchInfo, readLaunchPass, type GateState } from "../lib/gate";
import { execute } from "../lib/session";
import { OpType } from "../lib/digest";
import { MILESTONE_TITLES, launchMilestones, type MilestoneState } from "../lib/milestones";
import { listCollections, mintState, publicMinted, publicSupply, type Collection } from "../lib/market";
import {
  LIMITS,
  blank,
  clearDraft,
  exportDraft,
  fromJson,
  importImage,
  launch,
  layersFor,
  loadDraft,
  newDraft,
  palette,
  problems,
  reduceColours,
  roll,
  saveDraft,
  textError,
  toUnix,
  uid,
  type CategoryDraft,
  type Draft,
} from "../lib/studio";
import { PixelEditor, Thumb } from "../components/PixelCanvas";
import {
  Badge,
  Button,
  ButtonLink,
  Callout,
  Celebrate,
  EmptyState,
  Field,
  Icon,
  IconButton,
  Input,
  Kicker,
  KeyValues,
  Modal,
  Progress,
  Qelvin,
  SectionHead,
  Skeleton,
  SkeletonText,
  Textarea,
  Ticker,
  btnClass,
  colLink,
  Link,
  fmtInt,
  mintedPct,
  riseStyle,
  short,
  useInView,
  useLoad,
  useReducedMotion,
  type IconName,
} from "../components/ui";

export function Studio() {
  const { gate, error, refresh } = useGate();
  if (!gate) {
    if (error) {
      return (
        <div className="page">
          <EmptyState
            title="Could not read the launch gate"
            pose="shield"
            action={
              <Button icon="refresh" onClick={refresh}>
                Try again
              </Button>
            }
          >
            {error}
          </EmptyState>
        </div>
      );
    }
    return <StudioSkeleton />;
  }
  if (!gate.canLaunch) return <StudioGate gate={gate} />;
  return <StudioEditor gate={gate} />;
}

function StudioSkeleton() {
  return (
    <div className="page studio" aria-busy="true" aria-label="Loading the Studio">
      <div className="sg-stage">
        <div className="sg-card panel glass">
          <div className="sg-art sk" />
          <div className="sg-body">
            <Skeleton w={180} h={22} radius={999} />
            <Skeleton w="85%" h={36} />
            <SkeletonText lines={2} widths={["95%", "70%"]} />
            <Skeleton h={10} />
          </div>
        </div>
      </div>
    </div>
  );
}

// =================================================================== gate

/** The house collection: Qwaddle Genesis. */
function useGenesis() {
  const { reader, version } = useApp();
  const { data, error } = useLoad(() => (reader ? listCollections(reader) : null), [reader, version]);
  return { genesis: data ? (data.find((c) => c.official) ?? null) : undefined, error };
}

async function switchWallet() {
  // The wallet asks which account to expose; accountsChanged then reloads the app.
  await window.ethereum?.request({ method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] } as never).catch(() => undefined);
}


function StudioGate({ gate }: { gate: GateState }) {
  const { chain, connectWallet, busy } = useApp();
  const { genesis } = useGenesis();
  const open = gate.launchesOpen;
  // Public sold out: the unminted team reserve is never for sale (mintState / publicLeft).
  const soldOut = !!genesis && mintState(genesis) === "soldout";
  const genesisLive = !!genesis && mintState(genesis) === "live";
  const creators = gate.allowlist.length;

  const genesisState = genesis ? mintState(genesis) : undefined;
  const states = launchMilestones({
    genesisDone: soldOut || genesisState === "ended",
    genesisLive,
    allowlistCount: creators,
    launchesOpen: open,
  });
  const descs = [
    soldOut ? "Minted out" : open ? "Still minting alongside new drops" : "Official collection is minting",
    open
      ? "Allowlisted creators launched before the doors opened"
      : creators > 0
        ? `Running alongside: ${fmtInt(creators)} allowlisted ${creators === 1 ? "creator" : "creators"} can launch`
        : "Allowlisted creators launch next",
    "Any wallet can create a collection",
  ];
  const steps: { title: string; desc: string; state: MilestoneState }[] = MILESTONE_TITLES.map((title, i) => ({ title, desc: descs[i], state: states[i] }));

  return (
    <div className="page studio-gated">
      <section className="sg-stage" aria-labelledby="sg-title">
        <GhostStudio />
        <div className="sg-card panel glass rise">
          <GateArt open={open} />
          <div className="sg-body">
            <div className="row tight wrap-row">
              {open ? (
                <Badge tone="live">Open to everyone</Badge>
              ) : (
                <>
                  <Badge tone="ice" icon="lock">
                    Studio is closed
                  </Badge>
                  {genesisLive && <Badge tone="live">Genesis minting</Badge>}
                </>
              )}
            </div>
            <h1 id="sg-title" className="t-brand-lg sg-title">
              {open ? "Connect a wallet to start creating" : "The launchpad opens after the Genesis mint"}
            </h1>
            <p className="sg-lead">
              {open
                ? "Any wallet can launch a collection now. Connect the wallet that will run it: mint revenue and royalties are sent straight to that wallet, never held in the vault."
                : "We're minting our own collection before anyone else launches, so the marketplace, the vault and the fees are proven with real use."}
            </p>

            <GenesisMeter genesis={genesis} />

            <ol className="sg-steps" aria-label="Launch milestones">
              {steps.map((s, i) => (
                <li key={s.title} className={`sg-step px-frame is-${s.state}`} aria-current={s.state === "now" ? "step" : undefined}>
                  <div className="sg-step-top">
                    <span className="sg-step-n">Step {i + 1}</span>
                    <MilestoneBadge state={s.state} />
                  </div>
                  <div className="sg-step-t">{s.title}</div>
                  <div className="sg-step-d">{s.desc}</div>
                </li>
              ))}
            </ol>

            <div className="row wrap-row sg-ctas">
              {open && !chain ? (
                <Button variant="primary" size="lg" icon="wallet" onClick={() => void connectWallet()} loading={busy === "Connect wallet"} disabled={!!busy}>
                  Connect wallet
                </Button>
              ) : genesis ? (
                <ButtonLink to={colLink(genesis.address)} variant="primary" size="lg">
                  {soldOut ? "View Genesis" : "Mint Genesis"}
                </ButtonLink>
              ) : null}
              <ButtonLink to="/" variant="secondary" size="lg">
                Browse the marketplace
              </ButtonLink>
            </div>
          </div>
        </div>

        {!(open && !chain) && (
          <div className="sg-wallet panel glass rise" style={riseStyle(2)}>
            <span className="sg-wallet-av px-frame" aria-hidden>
              <Qelvin pose={chain ? "think" : "sleep"} size={40} />
            </span>
            <div className="grow">
              {chain ? (
                <>
                  <div className="sg-wallet-t">
                    Connected as <span className="mono">{short(chain.account)}</span>
                  </div>
                  <div className="sg-wallet-d">
                    <Icon name="lock" size="sm" /> Not on the creator allowlist yet. Allowlisted wallets see the full editor here.
                  </div>
                </>
              ) : (
                <>
                  <div className="sg-wallet-t">No wallet connected</div>
                  <div className="sg-wallet-d">On the creator allowlist? Connect that wallet and the Studio unlocks.</div>
                </>
              )}
            </div>
            {chain ? (
              <Button icon="swap" onClick={() => void switchWallet()}>
                Switch wallet
              </Button>
            ) : (
              <Button icon="wallet" onClick={() => void connectWallet()} loading={busy === "Connect wallet"} disabled={!!busy}>
                Connect wallet
              </Button>
            )}
          </div>
        )}
      </section>

      <section className="section" aria-labelledby="sg-coming">
        <SectionHead kicker={<Kicker>Coming to Studio</Kicker>} title="What creators will be able to do" id="sg-coming" />
        <div className="grid-3">
          {FEATURES.map((f, i) => (
            <div key={f.title} className={`panel pad sg-feat rise tone-${f.tone}`} style={riseStyle(i + 1)}>
              <span className="sg-feat-ic px-frame" aria-hidden>
                <Icon name={f.icon} />
              </span>
              <h3 className="h-sm">{f.title}</h3>
              <p className="muted">{f.text}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

const FEATURES: { icon: IconName; title: string; text: string; tone: "ice" | "gold" | "aurora" }[] = [
  {
    icon: "pen",
    title: "Draw or upload layers",
    text: "Build 32×32 trait layers in the pixel editor or import PNGs. Rarity weights preview live.",
    tone: "ice",
  },
  {
    icon: "sliders",
    title: "Set supply, price, earnings",
    text: "Choose max supply, mint price, per-wallet limit and creator royalty before you launch.",
    tone: "gold",
  },
  {
    icon: "vault",
    title: "Mint into vaults",
    text: "Every token is minted into the holder's PQ vault account and can be listed on the Qwaddle marketplace.",
    tone: "aurora",
  },
];

function MilestoneBadge({ state }: { state: MilestoneState }) {
  if (state === "done") return <Badge tone="ice" icon="check">Done</Badge>;
  if (state === "now") return <Badge tone="live">Now</Badge>;
  if (state === "along") return <Badge tone="ice" icon="lock">Allowlist</Badge>;
  if (state === "next") return <Badge>Next</Badge>;
  return <Badge>Later</Badge>;
}

function GenesisMeter({ genesis }: { genesis: Collection | null | undefined }) {
  if (genesis === null) return null;
  if (!genesis) {
    return (
      <div className="sg-meter" aria-busy="true">
        <div className="row between">
          <Skeleton w={160} />
          <Skeleton w={110} />
        </div>
        <Skeleton h={10} radius={3} />
      </div>
    );
  }
  const minted = Number(publicMinted(genesis));
  const max = Number(publicSupply(genesis));
  return (
    <div className="sg-meter">
      <div className="row between sg-meter-row">
        <span>{genesis.name} progress</span>
        <span className="num">
          <b>
            <Ticker value={minted} />
          </b>{" "}
          / {fmtInt(max)} minted · {mintedPct(minted, max)}
        </span>
      </div>
      <Progress value={minted} max={max} variant="pixel" label={`${genesis.name} minted`} />
    </div>
  );
}

/** The backdrop's ice shelf along the bottom of the gate stage (decorative). */
function GhostStudio() {
  return <div className="sg-ice" aria-hidden="true" />;
}

/** Stepped ridge as a path: one height per `w`-wide column, so every slope is a pixel stair. */
function ridge(heights: number[], w: number, base: number, x0 = 0) {
  let d = `M${x0} ${base}`;
  heights.forEach((y, i) => {
    d += `V${y}H${x0 + (i + 1) * w}`;
  });
  return `${d}V${base}Z`;
}

const FAR = [74, 72, 70, 66, 62, 60, 62, 66, 68, 70, 68, 64, 60, 56, 54, 56, 60, 64, 68, 70, 72, 70, 68, 70, 72];
const NEAR = [92, 90, 88, 84, 82, 80, 82, 86, 88, 90, 92, 90, 86, 82, 78, 76, 78, 82, 86, 88, 90, 92, 92, 94, 94];
/** The scene is drawn 260 units wide (x -80..180) so wide, short frames (phones) still show all of it. */
const wide = (a: number[]) => [...a.slice(5), ...a, ...a.slice(0, 20)];
const STARS: [number, number, number][] = [
  [-70, 10, 0], [-52, 26, 1], [-34, 6, 0], [-18, 40, 0], [-8, 18, 0], [106, 12, 0], [118, 30, 1], [134, 8, 0], [150, 42, 0], [168, 20, 0],
  [8, 6, 1], [21, 14, 0], [34, 4, 0], [47, 19, 1], [58, 8, 0], [71, 15, 0], [86, 5, 1], [93, 22, 0],
  [14, 30, 0], [39, 34, 0], [64, 30, 1], [80, 38, 0], [5, 44, 0], [52, 46, 0], [96, 48, 0], [27, 50, 0],
];
// aurora: a faint stepped ribbon, low in contrast so it never takes over the scene
const AURORA = [26, 25, 24, 24, 23, 22, 22, 23, 24, 25, 26, 26, 25, 24, 23, 22, 21, 21, 22, 23, 24, 25, 25, 24, 23];

/** Pixel padlock, 12x14, in the brand gold. Open: the shackle lifts and swings free on the left. */
function PixelLock({ open }: { open: boolean }) {
  const left = open ? 2 : 4;
  const right = open ? 7 : 4;
  return (
    <g transform="translate(44 76)">
      <g transform={open ? "translate(0 -3)" : undefined}>
        <path d={`M3 0h6v1h-6zM2 1h1v${left + 1}h-1zM9 1h1v${right + 1}h-1zM5 2h2v1h-2z`} fill="#0a0e24" />
        <path d={`M3 1h6v1h-6zM3 2h2v${left}h-2zM7 2h2v${right}h-2z`} fill="#8a93b8" />
        <path d="M3 1h6v1h-6z" fill="#cfe9fb" opacity="0.6" />
      </g>
      <path d="M0 6h12v8h-12z" fill="#0a0e24" />
      <path d="M1 7h10v6h-10z" fill="#ffd24a" />
      <path d="M1 12h10v1h-10zM10 7h1v6h-1z" fill="#b8891e" />
      <path d="M1 7h9v1h-9z" fill="#fff0b8" />
      <path d="M5 9h2v2h-2zM5 11h1v1h-1z" fill="#0a0e24" />
    </g>
  );
}

/** Pixel Antarctica: night sky, faint aurora, ice ridges, an ice wall with a padlock and Qelvin. */
function GateArt({ open }: { open: boolean }) {
  const bricks: string[] = [];
  for (let row = 0; row < 7; row++) {
    const y = 66 + row * 6;
    bricks.push(`M20 ${y}h60v1h-60z`);
    for (let x = 20 + (row % 2 ? 6 : 0); x < 80; x += 12) bricks.push(`M${x} ${y}h1v6h-1z`);
  }
  return (
    <div className="sg-art" role="img" aria-label={open ? "Qelvin waving by an unlocked ice wall" : "Qelvin waiting by a locked ice wall"}>
      <svg className="sg-scene" viewBox="-80 0 260 140" preserveAspectRatio="xMidYMax slice" shapeRendering="crispEdges" aria-hidden focusable="false">
        <rect x="-80" width="260" height="140" fill="#070a1c" />
        <rect x="-80" y="36" width="260" height="24" fill="#0a0e24" />
        <rect x="-80" y="50" width="260" height="14" fill="#0e1438" />
        <rect x="-80" y="58" width="260" height="40" fill="#121a40" />
        <g className="sg-aurora">
          {wide(AURORA).map((y, i) => (
            <rect key={i} x={i * 4 - 80} y={y} width="4" height="2" fill="#2bffb0" opacity="0.22" />
          ))}
          {wide(AURORA).map((y, i) => (
            <rect key={`b${i}`} x={i * 4 - 80} y={y + 2} width="4" height="2" fill="#29c7ff" opacity="0.12" />
          ))}
        </g>
        <g className="sg-stars">
          {STARS.map(([x, y, big], i) => (
            <rect key={i} className={i % 4 === 0 ? "tw" : undefined} x={x} y={y} width={big ? 2 : 1} height={big ? 2 : 1} fill={i % 3 ? "#cfe9fb" : "#f5fbff"} opacity={big ? 0.9 : 0.6} />
          ))}
        </g>
        <path d={ridge(wide(FAR), 4, 112, -80)} fill="#1a2756" />
        <path d="M48 56h8v2h-8zM50 54h4v2h-4zM20 62h4v2h-4zM12 66h4v2h-4zM-28 60h6v2h-6zM-26 58h2v2h-2zM120 58h8v2h-8zM122 56h4v2h-4z" fill="#6cb4ec" opacity="0.55" />
        <path d={ridge(wide(NEAR), 4, 112, -80)} fill="#22336a" />
        <path d="M60 76h4v2h-4zM56 78h4v2h-4zM20 80h4v2h-4z" fill="#cfe9fb" opacity="0.5" />
        <path d="M-60 82h4v2h-4zM140 80h6v2h-6zM96 84h4v2h-4z" fill="#cfe9fb" opacity="0.4" />
        {/* ice wall */}
        <rect x="18" y="62" width="64" height="48" fill="#0a0e24" />
        <rect x="20" y="64" width="60" height="44" fill="#6cb4ec" />
        <path d={bricks.join("")} fill="#2d5aa8" opacity="0.55" />
        <path d="M22 68h4v1h-4zM44 74h6v1h-6zM64 86h4v1h-4zM28 92h5v1h-5zM54 100h4v1h-4z" fill="#cfe9fb" />
        <rect x="76" y="64" width="4" height="44" fill="#2d5aa8" opacity="0.7" />
        {/* snow cap and icicles */}
        <rect x="18" y="60" width="64" height="4" fill="#f5fbff" />
        <rect x="18" y="63" width="64" height="1" fill="#cfe9fb" />
        <path d="M22 64h2v3h-2zM30 64h1v2h-1zM37 64h2v4h-2zM47 64h1v2h-1zM58 64h2v3h-2zM66 64h1v2h-1zM73 64h2v4h-2z" fill="#f5fbff" />
        <PixelLock open={open} />
        {/* snow field */}
        <rect x="-80" y="106" width="260" height="34" fill="#cfe9fb" />
        <rect x="-80" y="106" width="260" height="2" fill="#f5fbff" />
        <path d="M4 114h6v1h-6zM30 118h4v1h-4zM52 113h8v1h-8zM78 120h6v1h-6zM14 126h4v1h-4zM62 128h6v1h-6zM88 112h4v1h-4zM-60 116h6v1h-6zM-30 124h4v1h-4zM110 118h6v1h-6zM140 126h8v1h-8zM164 114h4v1h-4z" fill="#6cb4ec" opacity="0.6" />
      </svg>
      <Snowfall />
      <div className="sg-qelvin">
        <Qelvin pose={open ? "wave" : "idle"} size={120} />
      </div>
    </div>
  );
}

interface Flake {
  x: number;
  y: number;
  s: number;
  v: number;
  p: number;
  a: number;
}

/** ~36 square snowflakes on a canvas (rAF). Not started under reduced motion; paused off screen. */
function Snowfall() {
  const reduce = useReducedMotion();
  const [ref, visible] = useInView<HTMLCanvasElement>();
  const flakes = useRef<Flake[]>([]);

  useEffect(() => {
    const cv = ref.current;
    if (!cv || reduce || !visible) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const w = (cv.width = cv.clientWidth);
    const h = (cv.height = cv.clientHeight);
    if (!w || !h) return;
    if (flakes.current.length === 0) {
      flakes.current = Array.from({ length: 36 }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        s: Math.random() < 0.4 ? 3 : 2,
        v: 0.25 + Math.random() * 0.55,
        p: Math.random() * Math.PI * 2,
        a: 0.4 + Math.random() * 0.45,
      }));
    }
    let raf = 0;
    const tick = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      for (const f of flakes.current) {
        f.y += f.v;
        f.x += Math.sin(t / 1400 + f.p) * 0.25;
        if (f.y > h) {
          f.y = -4;
          f.x = Math.random() * w;
        }
        if (f.x < -4) f.x = w;
        if (f.x > w + 4) f.x = 0;
        ctx.fillStyle = `rgba(245, 251, 255, ${f.a})`;
        ctx.fillRect(Math.round(f.x), Math.round(f.y), f.s, f.s);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [reduce, visible, ref]);

  return <canvas ref={ref} className="sg-snow" aria-hidden />;
}

// =================================================================== editor

type Step = "details" | "traits" | "launch";

function StudioEditor({ gate }: { gate: GateState }) {
  const [draft, setDraft] = useState<Draft>(() => loadDraft() ?? newDraft());
  const [step, setStep] = useState<Step>("details");
  const [confirmReset, setConfirmReset] = useState(false);
  const saveTimer = useRef<number>(0);
  const topRef = useRef<HTMLDivElement>(null);
  const { reader, version } = useApp();
  const pass = useLoad(() => (reader ? readLaunchPass(reader) : null), [reader, version]).data;

  useEffect(() => {
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => saveDraft(draft), 400);
  }, [draft]);

  const onchain = draft.details.mode === "onchain";
  const issues = problems(draft);
  const traitCount = draft.categories.reduce((s, c) => s + c.traits.length, 0);
  const steps: { id: Step; label: string; sub: string }[] = [
    { id: "details", label: "Details", sub: draft.details.name ? `${draft.details.name}${draft.details.symbol ? ` · ${draft.details.symbol}` : ""}` : "Name, supply and price" },
    ...(onchain
      ? [{ id: "traits" as const, label: "Traits", sub: `${draft.categories.length} layers · ${traitCount} traits` }]
      : []),
    { id: "launch", label: onchain ? "Preview & launch" : "Launch", sub: issues.length ? `${issues.length} to fix` : "Ready to launch" },
  ];
  const cur = Math.max(0, steps.findIndex((s) => s.id === step));
  const goto = (s: Step) => {
    setStep(s);
    topRef.current?.scrollIntoView({ block: "start" });
  };

  return (
    <div className="page studio" ref={topRef}>
      <div className="section-head st-head">
        <div className="ttl">
          <Kicker tone={gate.isAdmin ? "gold" : "ice"}>Creator Studio</Kicker>
          <h1 className="h-lg">{draft.details.name || "New collection"}</h1>
          <p className="muted">
            Drafts are saved in this browser.
            {gate.isAdmin ? " Collections created from the admin wallet are marked Official." : ""}
            {pass?.collection && pass.cost > 0
              ? gate.isAdmin
                ? " The admin launches without launch credits."
                : ` Launching spends ${pass.cost} launch credits, earned by burning Genesis NFTs from your PQ vault. The admin can change this number at any time.`
              : ""}
          </p>
        </div>
        <div className="actions">
          <Button size="sm" variant="ghost" icon="download" onClick={() => exportDraft(draft)}>
            Export draft
          </Button>
          <label className={btnClass({ variant: "ghost", size: "sm" }, "st-file")}>
            <Icon name="upload" />
            Import draft
            <input
              type="file"
              accept="application/json"
              className="sr-only"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) setDraft(fromJson(await f.text()));
                e.target.value = "";
              }}
            />
          </label>
          <Button size="sm" variant="danger-ghost" icon="trash" onClick={() => setConfirmReset(true)}>
            Start over
          </Button>
        </div>
      </div>

      <ol className="st-steps" aria-label="Steps">
        {steps.map((s, i) => {
          const state = i < cur ? "done" : i === cur ? "current" : "todo";
          return (
            <li key={s.id} className={`st-step is-${state}`}>
              <button type="button" className="px-frame" onClick={() => goto(s.id)} aria-current={i === cur ? "step" : undefined}>
                <span className="st-step-n" aria-hidden>
                  {state === "done" ? <Icon name="check" size="sm" /> : i + 1}
                </span>
                <span className="st-step-txt">
                  <span className="st-step-l">{s.label}</span>
                  <span className="st-step-s">{s.sub}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <div key={step} className="st-body page-in">
        {step === "details" && <DetailsStep draft={draft} setDraft={setDraft} next={() => goto(onchain ? "traits" : "launch")} />}
        {step === "traits" && onchain && <TraitsStep draft={draft} setDraft={setDraft} back={() => goto("details")} next={() => goto("launch")} />}
        {step === "launch" && <LaunchStep draft={draft} setDraft={setDraft} official={gate.isAdmin} back={() => goto(onchain ? "traits" : "details")} />}
      </div>

      <ConfirmModal
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        title="Start over?"
        confirm="Delete draft"
        onConfirm={() => {
          clearDraft();
          setDraft(newDraft());
          goto("details");
        }}
      >
        The current draft is deleted from this browser. Export it first if you want to keep a copy.
      </ConfirmModal>
    </div>
  );
}

function ConfirmModal({
  open,
  onClose,
  title,
  confirm,
  onConfirm,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  confirm: string;
  onConfirm: () => void;
  children: ReactNode;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button onClick={onClose} data-autofocus>
            Cancel
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirm}
          </Button>
        </>
      }
    >
      <p className="muted">{children}</p>
    </Modal>
  );
}

// ------------------------------------------------------------------ details

function DetailsStep({ draft, setDraft, next }: { draft: Draft; setDraft: (d: Draft) => void; next: () => void }) {
  const f = draft.details;
  const locked = !!draft.collection;
  const set = (k: keyof Draft["details"]) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setDraft({ ...draft, details: { ...f, [k]: e.target.value } });
  const setMode = (mode: "onchain" | "uri") => setDraft({ ...draft, details: { ...f, mode } });

  const nameErr = f.name ? textError(f.name, 1, LIMITS.colName, "Name") : null;
  const symbolErr = f.symbol ? textError(f.symbol, 1, LIMITS.symbol, "Symbol") : null;
  const descErr = textError(f.description, 0, LIMITS.description, "Description");
  const supplyErr = f.maxSupply && !(Number(f.maxSupply) > 0 && Number.isInteger(Number(f.maxSupply))) ? "Supply must be a whole number of at least 1" : null;
  const perWalletErr = f.maxPerWallet && !(Number(f.maxPerWallet) > 0 && Number.isInteger(Number(f.maxPerWallet))) ? "Must be a whole number of at least 1" : null;
  const royaltyErr = f.royalty && !(Number(f.royalty) >= 0 && Number(f.royalty) <= 10) ? "Royalty must be between 0 and 10%" : null;
  let priceErr: string | null = null;
  try {
    parseEther(f.price || "0");
  } catch {
    priceErr = "Price is not a number";
  }
  const endErr = f.end && toUnix(f.end) <= toUnix(f.start) ? "Mint end must be after the start" : null;
  const uriErr = f.mode === "uri" && f.baseURI && !/^(ipfs|ar|https):\/\/\S+\/$/.test(f.baseURI) ? "Must look like ipfs://CID/ and end with /" : null;

  return (
    <div className="st-details">
      {locked && (
        <div className="st-wide">
          <Callout tone="feet" icon="lock">
            This draft already created its collection at <span className="mono">{short(draft.collection!)}</span>. Its settings are locked; finish the
            launch from the last step.
          </Callout>
        </div>
      )}
      <section className="panel" aria-labelledby="st-basics">
        <div className="panel-h">
          <Icon name="pen" className="faint" />
          <h2 id="st-basics">Collection</h2>
        </div>
        <div className="panel-b stack loose">
          <fieldset className="st-modes" disabled={locked}>
            <legend className="field-label">Art</legend>
            <label className="st-mode px-frame">
              <input type="radio" name="st-mode" className="sr-only" checked={f.mode === "onchain"} onChange={() => setMode("onchain")} />
              <span className="st-mode-ic px-frame" aria-hidden>
                <Icon name="layers" />
              </span>
              <span className="st-mode-t">On-chain pixel traits</span>
              <span className="st-mode-d">Draw or import 32×32 layers. Art, traits and metadata are stored on-chain.</span>
            </label>
            <label className="st-mode px-frame">
              <input type="radio" name="st-mode" className="sr-only" checked={f.mode === "uri"} onChange={() => setMode("uri")} />
              <span className="st-mode-ic px-frame" aria-hidden>
                <Icon name="ext" />
              </span>
              <span className="st-mode-t">Hosted metadata</span>
              <span className="st-mode-d">Already have art and JSON on IPFS? Point to the folder.</span>
            </label>
          </fieldset>
          <div className="grid-2 st-pair">
            <Field label="Name" error={nameErr} hint={`Up to ${LIMITS.colName} characters`}>
              {(id, d) => <Input id={id} aria-describedby={d} value={f.name} onChange={set("name")} maxLength={LIMITS.colName} disabled={locked} invalid={!!nameErr} placeholder="Your collection name" />}
            </Field>
            <Field label="Symbol" error={symbolErr} hint="Short ticker, e.g. RELIC">
              {(id, d) => <Input id={id} aria-describedby={d} value={f.symbol} onChange={set("symbol")} maxLength={LIMITS.symbol} disabled={locked} invalid={!!symbolErr} mono />}
            </Field>
          </div>
          <Field label="Description" error={descErr} hint={`${f.description.length} / ${LIMITS.description}`}>
            {(id, d) => <Textarea id={id} aria-describedby={d} rows={3} value={f.description} onChange={set("description")} maxLength={LIMITS.description} disabled={locked} invalid={!!descErr} />}
          </Field>
          {f.mode === "uri" && (
            <Field label="Base URI" error={uriErr} hint="Token N reads BASE + N">
              {(id, d) => <Input id={id} aria-describedby={d} placeholder="ipfs://CID/" value={f.baseURI} onChange={set("baseURI")} disabled={locked} invalid={!!uriErr} mono />}
            </Field>
          )}
        </div>
      </section>

      <section className="panel" aria-labelledby="st-mint">
        <div className="panel-h">
          <Icon name="sliders" className="faint" />
          <h2 id="st-mint">Mint settings</h2>
        </div>
        <div className="panel-b stack loose">
          <div className="grid-2 st-pair">
            <Field label="Supply" error={supplyErr}>
              {(id, d) => <Input id={id} aria-describedby={d} inputMode="numeric" value={f.maxSupply} onChange={set("maxSupply")} disabled={locked} invalid={!!supplyErr} />}
            </Field>
            <Field label="Mint price" error={priceErr}>
              {(id, d) => <Input id={id} aria-describedby={d} inputMode="decimal" value={f.price} onChange={set("price")} disabled={locked} invalid={!!priceErr} suffix="ETH" />}
            </Field>
            <Field label="Max per wallet" error={perWalletErr}>
              {(id, d) => <Input id={id} aria-describedby={d} inputMode="numeric" value={f.maxPerWallet} onChange={set("maxPerWallet")} disabled={locked} invalid={!!perWalletErr} />}
            </Field>
            <Field label="Creator royalty" error={royaltyErr} hint="0 to 10%, paid on every resale">
              {(id, d) => <Input id={id} aria-describedby={d} inputMode="decimal" value={f.royalty} onChange={set("royalty")} disabled={locked} invalid={!!royaltyErr} suffix="%" />}
            </Field>
            <Field label="Mint opens" hint="Empty: when the traits are sealed">
              {(id, d) => <Input id={id} aria-describedby={d} type="datetime-local" value={f.start} onChange={set("start")} disabled={locked} />}
            </Field>
            <Field label="Mint closes" error={endErr} hint="Empty: never">
              {(id, d) => <Input id={id} aria-describedby={d} type="datetime-local" value={f.end} onChange={set("end")} disabled={locked} invalid={!!endErr} />}
            </Field>
          </div>
          <Callout icon="info">
            Collections cannot be changed after launch: no owner, no upgrades. Mint revenue (minus the primary fee) and
            royalties are sent straight to this wallet in each mint and sale, never held in the vault. Your PQ account's cosigner can point
            them to another wallet later. Use a normal wallet: one that refuses ETH stops your own mint.
          </Callout>
        </div>
        <div className="panel-f st-foot">
          <Button variant="primary" iconRight="right" onClick={next}>
            {draft.details.mode === "onchain" ? "Next: traits" : "Next: launch"}
          </Button>
        </div>
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ traits

function TraitsStep({ draft, setDraft, back, next }: { draft: Draft; setDraft: (d: Draft) => void; back: () => void; next: () => void }) {
  const [catId, setCatId] = useState(draft.categories[0]?.id ?? "");
  const [traitId, setTraitId] = useState<string | null>(null);
  const [pick, setPick] = useState<number[]>(() => draft.categories.map(() => 0));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const locked = !!draft.collection;

  const ci = Math.max(0, draft.categories.findIndex((c) => c.id === catId));
  const cat = draft.categories[ci];
  const trait = cat?.traits.find((t) => t.id === traitId) ?? null;
  const pal = useMemo(() => palette(draft), [draft]);

  const setCats = (categories: CategoryDraft[]) => setDraft({ ...draft, categories });
  const setCat = (c: CategoryDraft) => setCats(draft.categories.map((x) => (x.id === c.id ? c : x)));

  const addCategory = () => {
    if (draft.categories.length >= LIMITS.categories) return;
    const c = { id: uid(), name: `Layer ${draft.categories.length + 1}`, traits: [] };
    setCats([...draft.categories, c]);
    setCatId(c.id);
    setTraitId(null);
  };
  const moveCat = (dir: -1 | 1) => {
    const j = ci + dir;
    if (j < 0 || j >= draft.categories.length) return;
    const cs = [...draft.categories];
    [cs[ci], cs[j]] = [cs[j]!, cs[ci]!];
    setCats(cs);
  };
  const addTrait = (name: string, pixels = blank()) => {
    if (!cat || cat.traits.length >= LIMITS.traits) return;
    const t = { id: uid(), name: name.slice(0, LIMITS.name), weight: 100, pixels };
    setCat({ ...cat, traits: [...cat.traits, t] });
    setTraitId(t.id);
  };
  const importFiles = async (files: FileList) => {
    if (!cat) return;
    const added = [];
    for (const f of Array.from(files).slice(0, LIMITS.traits - cat.traits.length)) {
      const name = f.name.replace(/\.[a-z]+$/i, "").replace(/[_-]+/g, " ").replace(/[^\x20-\x7e]|["\\]/g, "").slice(0, LIMITS.name) || "Trait";
      added.push({ id: uid(), name, weight: 100, pixels: await importImage(f) });
    }
    setCat({ ...cat, traits: [...cat.traits, ...added] });
    if (added[0]) setTraitId(added[0].id);
  };

  // layers below/above the edited one, using the preview pick for the other categories
  const pickFor = (i: number) => draft.categories[i]?.traits[Math.min(pick[i] ?? 0, (draft.categories[i]?.traits.length ?? 1) - 1)]?.pixels;
  const under = draft.categories.slice(0, ci).map((_, i) => pickFor(i)).filter(Boolean) as Int32Array[];
  const over = draft.categories.slice(ci + 1).map((_, i) => pickFor(ci + 1 + i)).filter(Boolean) as Int32Array[];
  const total = cat?.traits.reduce((s, t) => s + t.weight, 0) ?? 0;
  const tooMany = pal.length > LIMITS.colours;

  return (
    <div className="st-traits">
      <aside className="panel st-layers" aria-labelledby="st-layers-h">
        <div className="panel-h">
          <h2 id="st-layers-h">Layers</h2>
          <span className="faint small">bottom → top</span>
        </div>
        <ul className="st-layer-list">
          {draft.categories.map((c, i) => (
            <li key={c.id} className={c.id === cat?.id ? "on" : ""}>
              <button
                type="button"
                className="st-layer"
                aria-current={c.id === cat?.id ? "true" : undefined}
                onClick={() => {
                  setCatId(c.id);
                  setTraitId(null);
                }}
              >
                <span className="st-layer-i num">{i + 1}</span>
                <span className="grow truncate">{c.name}</span>
                <span className={`st-layer-c num ${c.traits.length ? "" : "warn"}`}>{c.traits.length}</span>
              </button>
              {i === ci && !locked && (
                <span className="st-layer-ops">
                  <IconButton icon="up" label={`Move ${c.name} up`} size="sm" plain disabled={i === 0} onClick={() => moveCat(-1)} />
                  <IconButton icon="down" label={`Move ${c.name} down`} size="sm" plain disabled={i === draft.categories.length - 1} onClick={() => moveCat(1)} />
                </span>
              )}
            </li>
          ))}
        </ul>
        {!locked && draft.categories.length < LIMITS.categories && (
          <div className="st-layers-add">
            <Button size="sm" icon="plus" block onClick={addCategory}>
              Add layer
            </Button>
          </div>
        )}
        <div className="st-layers-foot">
          <Progress
            value={pal.length}
            max={LIMITS.colours}
            variant="thin"
            label="Colours used"
            meta={[<span className={tooMany ? "err" : undefined}>{fmtInt(pal.length)} / {LIMITS.colours} colours</span>]}
          />
          {tooMany && (
            <Button size="sm" variant="secondary" block onClick={() => setDraft(reduceColours(draft))}>
              Reduce colours
            </Button>
          )}
          <div className="st-mini">
            <Thumb layers={layersFor(draft, pick)} />
            <Button size="sm" icon="refresh" block onClick={() => setPick(roll(draft))}>
              Shuffle preview
            </Button>
          </div>
        </div>
      </aside>

      {cat ? (
        <section className="panel st-cat" aria-label={`Layer ${cat.name}`}>
          <div className="panel-h st-cat-bar">
            <Input
              className="st-cat-name"
              aria-label="Layer name"
              value={cat.name}
              disabled={locked}
              maxLength={LIMITS.name}
              onChange={(e) => setCat({ ...cat, name: e.target.value })}
            />
            {!locked && (
              <div className="row tight wrap-row">
                <Button size="sm" variant="primary" icon="upload" onClick={() => fileRef.current?.click()}>
                  Import PNGs
                </Button>
                <Button size="sm" icon="pen" onClick={() => addTrait("New trait")}>
                  Draw
                </Button>
                <Button size="sm" variant="ghost" icon="plus" onClick={() => addTrait("None")} title="An empty trait, for 'no hat' and similar">
                  Empty trait
                </Button>
                <IconButton icon="trash" label={`Delete layer ${cat.name}`} size="sm" tooltip onClick={() => setConfirmDelete(true)} />
              </div>
            )}
            <input ref={fileRef} type="file" accept="image/png,image/gif,image/webp" multiple hidden onChange={(e) => e.target.files && void importFiles(e.target.files)} />
          </div>
          <div className="panel-b">
            {cat.traits.length === 0 ? (
              <div
                className={`st-drop ${dragOver ? "over" : ""}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  if (!locked) void importFiles(e.dataTransfer.files);
                }}
              >
                <Icon name="upload" size="lg" />
                <b>Drop transparent PNGs here</b>
                <span>32×32, or any size: one pixel is sampled per cell. Or draw one.</span>
              </div>
            ) : (
              <ul className="st-trait-grid">
                {cat.traits.map((t, ti) => {
                  const on = t.id === traitId;
                  return (
                    <li key={t.id} className={`st-trait px-frame ${on ? "on" : ""}`}>
                      <button
                        type="button"
                        className="st-trait-pick"
                        aria-pressed={on}
                        aria-label={`Edit ${t.name}`}
                        onClick={() => {
                          setTraitId(t.id);
                          setPick(pick.map((p, i) => (i === ci ? ti : p)));
                        }}
                      >
                        <Thumb layers={[...under, t.pixels, ...over]} />
                      </button>
                      <input
                        className="st-trait-name"
                        aria-label="Trait name"
                        value={t.name}
                        disabled={locked}
                        maxLength={LIMITS.name}
                        onChange={(e) => setCat({ ...cat, traits: cat.traits.map((x) => (x.id === t.id ? { ...x, name: e.target.value } : x)) })}
                      />
                      <div className="st-trait-w">
                        <label className="sr-only" htmlFor={`w-${t.id}`}>
                          Weight of {t.name}
                        </label>
                        <input
                          id={`w-${t.id}`}
                          type="number"
                          min={1}
                          max={LIMITS.weight}
                          value={t.weight}
                          disabled={locked}
                          onChange={(e) =>
                            setCat({ ...cat, traits: cat.traits.map((x) => (x.id === t.id ? { ...x, weight: Math.round(Number(e.target.value)) || 0 } : x)) })
                          }
                        />
                        <span className="num faint">{total ? ((t.weight / total) * 100).toFixed(1) : 0}%</span>
                        {!locked && (
                          <span className="st-trait-ops">
                            <IconButton icon="copy" label={`Duplicate ${t.name}`} size="sm" plain onClick={() => addTrait(`${t.name} copy`, t.pixels.slice())} />
                            <IconButton
                              icon="trash"
                              label={`Delete ${t.name}`}
                              size="sm"
                              plain
                              onClick={() => setCat({ ...cat, traits: cat.traits.filter((x) => x.id !== t.id) })}
                            />
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      ) : (
        <section className="panel st-cat">
          <EmptyState title="No layers yet" compact action={<Button icon="plus" onClick={addCategory}>Add layer</Button>}>
            Layers stack from bottom to top: background first, then body, then hats and items.
          </EmptyState>
        </section>
      )}

      <aside className="panel st-edit" aria-labelledby="st-edit-h">
        <div className="panel-h">
          <h2 id="st-edit-h" className="truncate">{trait && cat ? `${cat.name} / ${trait.name}` : "Pixel editor"}</h2>
        </div>
        <div className="panel-b">
          {trait && cat && !locked ? (
            <PixelEditor
              key={trait.id}
              pixels={trait.pixels}
              under={under}
              over={over}
              swatches={pal}
              onChange={(p) => setCat({ ...cat, traits: cat.traits.map((x) => (x.id === trait.id ? { ...x, pixels: p } : x)) })}
            />
          ) : (
            <div className="st-edit-hint">
              <Qelvin pose="wave" size={80} />
              <p className="muted small">
                Pick a trait to edit it. Layers stack in order, so draw the body in a lower layer and hats or items above it. Weights set how often each
                trait is drawn when someone mints.
              </p>
            </div>
          )}
        </div>
        <div className="panel-f st-foot">
          <Button variant="ghost" icon="left" onClick={back}>
            Details
          </Button>
          <Button variant="primary" iconRight="right" onClick={next}>
            Preview & launch
          </Button>
        </div>
      </aside>

      {cat && (
        <ConfirmModal
          open={confirmDelete}
          onClose={() => setConfirmDelete(false)}
          title={`Delete layer "${cat.name}"?`}
          confirm="Delete layer"
          onConfirm={() => {
            const rest = draft.categories.filter((c) => c.id !== cat.id);
            setCats(rest);
            setCatId(rest[0]?.id ?? "");
            setTraitId(null);
          }}
        >
          The layer and its {cat.traits.length} {cat.traits.length === 1 ? "trait" : "traits"} are removed from this draft.
        </ConfirmModal>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ launch

function LaunchStep({ draft, setDraft, official, back }: { draft: Draft; setDraft: (d: Draft) => void; official: boolean; back: () => void }) {
  const { chain, session, run, busy, connectWallet, reader, version } = useApp();
  const [seed, setSeed] = useState(1);
  // Burn-to-launch: everyone but the admin spends `cost` launch credits of the PQ account.
  const [retry, setRetry] = useState(0);
  const loaded = useLoad(
    () =>
      reader && session
        ? readLaunchInfo(reader, session.accountId).then(({ pass, credits: c }) => ({ pass, have: c.total, armed: c.armed }))
        : null,
    [reader, session?.accountId, version, retry],
  );
  const credits = loaded.data;
  const [progress, setProgress] = useState<{ label: string; done: number; total: number } | null>(null);
  const [launched, setLaunched] = useState<`0x${string}` | null>(null);
  const [running, setRunning] = useState(false);
  const issues = problems(draft);
  const onchain = draft.details.mode === "onchain";
  const f = draft.details;

  const samples = useMemo(() => {
    if (!onchain || draft.categories.length === 0 || draft.categories.some((c) => c.traits.length === 0)) return [];
    let s = seed * 7919;
    const r = () => {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      return s / 0x80000000;
    };
    return Array.from({ length: 12 }, () => layersFor(draft, roll(draft, r)));
  }, [draft, seed, onchain]);
  const pal = palette(draft);
  const traitCount = draft.categories.reduce((s, c) => s + c.traits.length, 0);
  const txs = onchain ? 2 + draft.categories.length + Math.ceil(traitCount / 6) + 1 : 1;
  const cost = credits?.pass?.cost ?? 0;
  // A launch that already created its collection only resumes the upload: no credits needed.
  const creditsShort = !official && !draft.collection && !!credits && cost > 0 && credits.have < cost;
  // Until the credits load (or after a failed read), a creator's launch stays disabled.
  const creditsUnknown = !official && !draft.collection && !!session && !credits;
  // A launch spends only credits armed with the vault key (OP_ARM_LAUNCH): one extra signature.
  const needsArm = !official && !draft.collection && !!credits && cost > 0 && credits.armed !== null && credits.armed < cost;
  const genesisAddr = credits?.pass?.collection ?? null;

  // A Retry from the error toast runs the same closure again: read the latest draft (it may
  // already hold the created collection) and remember a completed arm, so a retry after a
  // failed launch neither re-creates the collection nor spends another one-time key.
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const armedRef = useRef(false);

  const go = async () => {
    setRunning(true);
    await run("Launch collection", async (step) => {
      let d = draftRef.current;
      if (needsArm && !armedRef.current && !d.collection) {
        // Arm exactly the cost; the launch returns any armed credits it does not use.
        const data = encodeAbiParameters([{ type: "uint256" }], [BigInt(cost)]);
        await execute(chain!, session!.key, session!.accountId, OpType.ArmLaunch, data, (s) => step(`Arm launch credits: ${s}`));
        armedRef.current = true;
      }
      const address = await launch(
        chain!,
        d,
        session!.accountId,
        (label, done, total) => {
          setProgress({ label, done, total });
          step(`${done}/${total} ${label}`);
        },
        (a) => {
          d = { ...d, collection: a };
          setDraft(d);
          saveDraft(d);
        },
      );
      setLaunched(address);
      clearDraft();
    });
    setRunning(false);
  };

  let price = "—";
  try {
    price = `${formatEther(parseEther(f.price || "0"))} ETH`;
  } catch {
    /* shown in the checklist */
  }
  const when = (s: string, empty: string) => (s ? new Date(s).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) : empty);

  return (
    <div className={`st-launch ${onchain ? "" : "single"}`}>
      {onchain && (
        <section className="panel" aria-labelledby="st-prev-h">
          <div className="panel-h">
            <h2 id="st-prev-h">Random mints from your traits</h2>
            <span className="grow" />
            <Button size="sm" icon="refresh" onClick={() => setSeed(seed + 1)} disabled={samples.length === 0}>
              Shuffle
            </Button>
          </div>
          <div className="panel-b">
            {samples.length ? (
              <ul className="st-samples" aria-label="Preview of 12 random mints">
                {samples.map((layers, i) => (
                  <li key={`${seed}-${i}`} className="px-frame rise" style={riseStyle(i)}>
                    <Thumb layers={layers} />
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="Nothing to preview yet" compact action={<Button icon="left" onClick={back}>Back to traits</Button>}>
                Every layer needs at least one trait.
              </EmptyState>
            )}
          </div>
        </section>
      )}

      <aside className="panel st-launch-side" aria-labelledby="st-launch-h">
        <div className="panel-h">
          <h2 id="st-launch-h">Launch</h2>
          {official && (
            <Badge tone="gold" icon="shield">
              Official
            </Badge>
          )}
        </div>
        <div className="panel-b stack loose">
          {launched ? (
            <div className="st-done">
              <Celebrate qelvin size={120} />
              <h3 className="t-brand-md">Your collection is live</h3>
              <p className="muted small">
                {onchain ? "Traits are sealed on-chain." : "Metadata is served from your base URI."} Share the mint page with your collectors.
              </p>
              <ButtonLink to={colLink(launched)} variant="primary" block iconRight="right">
                Open your collection
              </ButtonLink>
            </div>
          ) : (
            <>
              {issues.length ? (
                <div className="st-issues px-frame" role="status">
                  <div className="st-issues-h">
                    <Icon name="alert" /> {issues.length} {issues.length === 1 ? "thing" : "things"} to fix
                  </div>
                  <ul>
                    {issues.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                </div>
              ) : (
                <Callout tone="aurora" icon="check">
                  Ready to launch
                </Callout>
              )}

              <KeyValues
                rows={[
                  { k: "Supply", v: f.maxSupply ? fmtInt(Number(f.maxSupply) || 0) : "—" },
                  { k: "Mint price", v: price },
                  { k: "Max per wallet", v: f.maxPerWallet || "—" },
                  { k: "Creator royalty", v: f.royalty ? `${f.royalty}%` : "—" },
                  { k: "Mint opens", v: when(f.start, "When sealed") },
                  { k: "Mint closes", v: when(f.end, "Never") },
                  ...(onchain ? [{ k: "Art", v: `${draft.categories.length} ${draft.categories.length === 1 ? "layer" : "layers"} · ${traitCount} ${traitCount === 1 ? "trait" : "traits"} · ${pal.length} ${pal.length === 1 ? "colour" : "colours"}` }] : []),
                  ...(official
                    ? [{ k: "Launch credits", v: "Exempt (admin)" }]
                    : credits?.pass && cost > 0
                      ? [{ k: "Launch credits", v: `${credits.have} / ${cost} (a launch spends ${cost})` }]
                      : []),
                  ...(needsArm ? [{ k: "Vault key", v: "1 signature to arm the credits" }] : []),
                  { k: "Transactions", v: onchain ? `about ${txs}` : "1", total: true },
                ]}
              />

              {loaded.error && !credits && (
                <p className="hint err" role="alert">
                  Could not load your launch credits ({loaded.error}).{" "}
                  <Button size="sm" variant="ghost" icon="refresh" onClick={() => setRetry(retry + 1)}>
                    Retry
                  </Button>
                </p>
              )}
              {!official && !draft.collection && credits?.pass && cost > 0 && (
                <p className="small muted">The admin can change the number of credits a launch needs (0 to 100) at any time, without delay.</p>
              )}

              {creditsShort && credits && (
                <Callout tone="danger" icon="alert">
                  You need {cost} launch credits to launch; PQ #{session!.accountId.toString()} has {credits.have}. Burn {cost - credits.have} more Genesis{" "}
                  {cost - credits.have === 1 ? "NFT" : "NFTs"} from your vault (open the item, then "Burn for a launch credit"). Each burn destroys the NFT for good and gives one credit.
                  {genesisAddr && (
                    <>
                      {" "}
                      <Link to={colLink(genesisAddr)}>Go to Genesis</Link>
                    </>
                  )}
                </Callout>
              )}

              {progress && (
                <div className="st-progress">
                  <Progress
                    value={progress.done}
                    max={progress.total}
                    label="Launch progress"
                    indeterminate={progress.done === 0 && running}
                    variant="pixel"
                    meta={[progress.label, `${progress.done} / ${progress.total} transactions`]}
                  />
                </div>
              )}

              {!chain ? (
                <Button variant="primary" size="lg" block icon="wallet" onClick={() => void connectWallet()} loading={busy === "Connect wallet"}>
                  Connect wallet
                </Button>
              ) : !session ? (
                <ButtonLink to="/vault" variant="primary" size="lg" block icon="key">
                  Unlock your PQ vault first
                </ButtonLink>
              ) : (
                <Button
                  variant={official ? "gold" : "primary"}
                  size="lg"
                  block
                  icon="sparkle"
                  loading={running}
                  disabled={issues.length > 0 || creditsShort || creditsUnknown || (!!busy && !running)}
                  disabledReason={
                    issues.length
                      ? "Fix the items above first"
                      : creditsShort
                        ? `Needs ${cost} launch credits`
                        : creditsUnknown
                          ? loaded.error
                            ? "Launch credits could not be loaded"
                            : "Loading launch credits…"
                          : undefined
                  }
                  onClick={() => void go()}
                >
                  {draft.collection ? "Resume launch" : "Launch collection"}
                </Button>
              )}
              {draft.collection && (
                <p className="hint">
                  Collection <span className="mono">{short(draft.collection)}</span> exists; resuming continues the upload where it stopped.
                </p>
              )}
              <p className="hint">Each step is a wallet transaction. After sealing, nobody can change the art or traits.</p>
            </>
          )}
        </div>
        {!launched && (
          <div className="panel-f">
            <Button variant="ghost" icon="left" onClick={back} disabled={running}>
              {onchain ? "Traits" : "Details"}
            </Button>
          </div>
        )}
      </aside>
    </div>
  );
}
