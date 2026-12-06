import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../state";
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
  uid,
  type CategoryDraft,
  type Draft,
} from "../lib/studio";
import { PixelEditor, Thumb } from "../components/PixelCanvas";
import { Link, colLink } from "../components/ui";

type Step = "details" | "traits" | "launch";

export function Studio() {
  const [draft, setDraft] = useState<Draft>(() => loadDraft() ?? newDraft());
  const [step, setStep] = useState<Step>("details");
  const saveTimer = useRef<number>(0);

  useEffect(() => {
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => saveDraft(draft), 400);
  }, [draft]);

  const onchain = draft.details.mode === "onchain";
  const steps: [Step, string][] = onchain
    ? [["details", "1 · Details"], ["traits", "2 · Traits"], ["launch", "3 · Preview & launch"]]
    : [["details", "1 · Details"], ["launch", "2 · Launch"]];

  return (
    <section className="studio">
      <div className="studio-head">
        <h1>Create a drop</h1>
        <div className="studio-tools">
          <button className="btn secondary" onClick={() => exportDraft(draft)}>Export draft</button>
          <label className="btn secondary file">
            Import draft
            <input
              type="file"
              accept="application/json"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) setDraft(fromJson(await f.text()));
              }}
            />
          </label>
          <button
            className="btn danger"
            onClick={() => {
              if (confirm("Start over? The current draft will be deleted from this browser.")) {
                clearDraft();
                setDraft(newDraft());
                setStep("details");
              }
            }}
          >
            New
          </button>
        </div>
      </div>
      <nav className="subtabs">
        {steps.map(([s, label]) => (
          <button key={s} className={step === s ? "on" : ""} onClick={() => setStep(s)}>
            {label}
          </button>
        ))}
      </nav>
      {step === "details" && <DetailsStep draft={draft} setDraft={setDraft} next={() => setStep(onchain ? "traits" : "launch")} />}
      {step === "traits" && onchain && <TraitsStep draft={draft} setDraft={setDraft} next={() => setStep("launch")} />}
      {step === "launch" && <LaunchStep draft={draft} setDraft={setDraft} />}
    </section>
  );
}

// ------------------------------------------------------------------ details

function DetailsStep({ draft, setDraft, next }: { draft: Draft; setDraft: (d: Draft) => void; next: () => void }) {
  const f = draft.details;
  const locked = !!draft.collection;
  const set = (k: keyof Draft["details"]) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setDraft({ ...draft, details: { ...f, [k]: e.target.value } });
  return (
    <div className="form-grid">
      <div className="card-lite">
        <div className="mode-pick">
          <button className={f.mode === "onchain" ? "on" : ""} disabled={locked} onClick={() => setDraft({ ...draft, details: { ...f, mode: "onchain" } })}>
            <b>On-chain pixel traits</b>
            <span>Upload or draw 32x32 layers. Art, traits and metadata live on-chain forever.</span>
          </button>
          <button className={f.mode === "uri" ? "on" : ""} disabled={locked} onClick={() => setDraft({ ...draft, details: { ...f, mode: "uri" } })}>
            <b>Hosted metadata</b>
            <span>Already have art and JSON on IPFS? Point to the folder.</span>
          </button>
        </div>
        {locked && <div className="small muted">This draft already created its collection; settings are locked.</div>}
        <div className="row">
          <label>Name<input value={f.name} onChange={set("name")} maxLength={LIMITS.colName} disabled={locked} /></label>
          <label>Symbol<input value={f.symbol} onChange={set("symbol")} maxLength={LIMITS.symbol} disabled={locked} /></label>
        </div>
        <label>
          Description
          <textarea rows={3} value={f.description} onChange={set("description")} maxLength={LIMITS.description} disabled={locked} />
        </label>
        {f.mode === "uri" && (
          <label>Base URI (token N reads BASE + N)<input placeholder="ipfs://CID/" value={f.baseURI} onChange={set("baseURI")} disabled={locked} /></label>
        )}
      </div>
      <div className="card-lite">
        <div className="row">
          <label>Supply<input type="number" min={1} value={f.maxSupply} onChange={set("maxSupply")} disabled={locked} /></label>
          <label>Mint price (ETH)<input value={f.price} onChange={set("price")} disabled={locked} /></label>
        </div>
        <div className="row">
          <label>Max per wallet<input type="number" min={1} value={f.maxPerWallet} onChange={set("maxPerWallet")} disabled={locked} /></label>
          <label>Creator royalty % (0-10)<input value={f.royalty} onChange={set("royalty")} disabled={locked} /></label>
        </div>
        <div className="row">
          <label>Mint opens (empty = when sealed)<input type="datetime-local" value={f.start} onChange={set("start")} disabled={locked} /></label>
          <label>Mint closes (empty = never)<input type="datetime-local" value={f.end} onChange={set("end")} disabled={locked} /></label>
        </div>
        <div className="small muted">
          Collections are immutable: no owner, no upgrades. Mint revenue and royalties are paid into your PQ account.
        </div>
        <div className="right">
          <button className="btn" onClick={next}>Next</button>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ traits

function TraitsStep({ draft, setDraft, next }: { draft: Draft; setDraft: (d: Draft) => void; next: () => void }) {
  const [catId, setCatId] = useState(draft.categories[0]?.id ?? "");
  const [traitId, setTraitId] = useState<string | null>(null);
  const [pick, setPick] = useState<number[]>(() => draft.categories.map(() => 0));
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

  return (
    <div className="traits-ui">
      <aside className="cats">
        <div className="h small-h">Layers (bottom → top)</div>
        {draft.categories.map((c, i) => (
          <button key={c.id} className={`cat ${c.id === cat?.id ? "on" : ""}`} onClick={() => { setCatId(c.id); setTraitId(null); }}>
            <span className="grow">{c.name}</span>
            <span className="muted">{c.traits.length}</span>
            {i === ci && !locked && (
              <span className="cat-ops">
                <i onClick={(e) => { e.stopPropagation(); moveCat(-1); }}>▲</i>
                <i onClick={(e) => { e.stopPropagation(); moveCat(1); }}>▼</i>
              </span>
            )}
          </button>
        ))}
        {!locked && draft.categories.length < LIMITS.categories && (
          <button className="btn secondary wide" onClick={addCategory}>+ Layer</button>
        )}
        <div className="small muted">
          {pal.length}/{LIMITS.colours} colours
        </div>
        {pal.length > LIMITS.colours && (
          <button className="btn purple wide" onClick={() => setDraft(reduceColours(draft))}>Reduce colours</button>
        )}
        <div className="preview-mini">
          <Thumb layers={layersFor(draft, pick)} />
          <button className="btn secondary wide" onClick={() => setPick(roll(draft))}>Shuffle preview</button>
        </div>
      </aside>

      {cat && (
        <div className="cat-main">
          <div className="cat-bar">
            <input
              className="cat-name"
              value={cat.name}
              disabled={locked}
              maxLength={LIMITS.name}
              onChange={(e) => setCat({ ...cat, name: e.target.value })}
            />
            {!locked && (
              <>
                <button className="btn" onClick={() => fileRef.current?.click()}>Import PNGs</button>
                <button className="btn secondary" onClick={() => addTrait("New trait")}>Draw</button>
                <button className="btn secondary" onClick={() => addTrait("None")} title="An empty layer, for 'no hat' and similar">+ None</button>
                <button
                  className="btn danger"
                  onClick={() => {
                    if (confirm(`Delete layer "${cat.name}" and its traits?`)) {
                      setCats(draft.categories.filter((c) => c.id !== cat.id));
                      setCatId(draft.categories[0]?.id ?? "");
                    }
                  }}
                >
                  Delete layer
                </button>
              </>
            )}
            <input ref={fileRef} type="file" accept="image/png,image/gif,image/webp" multiple hidden onChange={(e) => e.target.files && void importFiles(e.target.files)} />
          </div>
          {cat.traits.length === 0 && (
            <div
              className="dropzone"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (!locked) void importFiles(e.dataTransfer.files);
              }}
            >
              Drop transparent PNGs here (32x32, or any size: one pixel is sampled per cell), or draw one.
            </div>
          )}
          <div className="trait-cards">
            {cat.traits.map((t, ti) => (
              <div key={t.id} className={`trait-card ${t.id === traitId ? "on" : ""}`} onClick={() => { setTraitId(t.id); setPick(pick.map((p, i) => (i === ci ? ti : p))); }}>
                <Thumb layers={[...under, t.pixels, ...over]} />
                <input
                  value={t.name}
                  disabled={locked}
                  maxLength={LIMITS.name}
                  onChange={(e) => setCat({ ...cat, traits: cat.traits.map((x) => (x.id === t.id ? { ...x, name: e.target.value } : x)) })}
                />
                <div className="weight">
                  <input
                    type="number"
                    min={1}
                    max={LIMITS.weight}
                    value={t.weight}
                    disabled={locked}
                    onChange={(e) =>
                      setCat({ ...cat, traits: cat.traits.map((x) => (x.id === t.id ? { ...x, weight: Math.round(Number(e.target.value)) || 0 } : x)) })
                    }
                  />
                  <span className="muted">{total ? ((t.weight / total) * 100).toFixed(1) : 0}%</span>
                </div>
                {!locked && (
                  <div className="card-ops">
                    <button onClick={(e) => { e.stopPropagation(); addTrait(`${t.name} copy`, t.pixels.slice()); }}>Copy</button>
                    <button onClick={(e) => { e.stopPropagation(); setCat({ ...cat, traits: cat.traits.filter((x) => x.id !== t.id) }); }}>Delete</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="edit-col">
        {trait && cat && !locked ? (
          <>
            <div className="h small-h">
              {cat.name} / {trait.name}
            </div>
            <PixelEditor
              key={trait.id}
              pixels={trait.pixels}
              under={under}
              over={over}
              swatches={pal}
              onChange={(p) => setCat({ ...cat, traits: cat.traits.map((x) => (x.id === trait.id ? { ...x, pixels: p } : x)) })}
            />
          </>
        ) : (
          <div className="small muted hint">
            Pick a trait to edit it. Layers stack in order, so draw the body in a lower layer and hats or items above it. Weights set how
            often each trait is drawn when someone mints.
          </div>
        )}
        <div className="right">
          <button className="btn" onClick={next}>Preview & launch</button>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ launch

function LaunchStep({ draft, setDraft }: { draft: Draft; setDraft: (d: Draft) => void }) {
  const { chain, session, run, connectWallet } = useApp();
  const [seed, setSeed] = useState(1);
  const [progress, setProgress] = useState<{ label: string; done: number; total: number } | null>(null);
  const [launched, setLaunched] = useState<`0x${string}` | null>(null);
  const issues = problems(draft);
  const onchain = draft.details.mode === "onchain";

  const rand = (s: number) => () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x80000000;
  };
  const samples = useMemo(() => {
    if (!onchain || draft.categories.some((c) => c.traits.length === 0)) return [];
    const r = rand(seed * 7919);
    return Array.from({ length: 12 }, () => layersFor(draft, roll(draft, r)));
  }, [draft, seed, onchain]);
  const pal = palette(draft);
  const traitCount = draft.categories.reduce((s, c) => s + c.traits.length, 0);

  const go = () =>
    run("Launch", async (step) => {
      let d = draft;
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

  return (
    <div className="launch">
      {onchain && (
        <div className="card-lite">
          <div className="block-head">
            <div className="h small-h">Random mints from your traits</div>
            <button className="btn secondary" onClick={() => setSeed(seed + 1)}>Shuffle</button>
          </div>
          <div className="sample-grid">
            {samples.map((layers, i) => (
              <Thumb key={i} layers={layers} />
            ))}
          </div>
        </div>
      )}
      <div className="card-lite">
        <div className="h small-h">Checklist</div>
        <ul className="checklist">
          <li className={issues.length ? "bad" : "good"}>{issues.length ? `${issues.length} thing(s) to fix` : "Ready to launch"}</li>
          {issues.map((p) => (
            <li key={p} className="bad">{p}</li>
          ))}
          {onchain && (
            <li className="muted">
              {draft.categories.length} layers · {traitCount} traits · {pal.length} colours · about{" "}
              {2 + draft.categories.length + Math.ceil(traitCount / 6) + 1} transactions
            </li>
          )}
          <li className="muted">After sealing, nothing about the art or traits can change, by anyone.</li>
        </ul>
        {progress && (
          <div>
            <div className="small">{progress.label}</div>
            <div className="meter">
              <div style={{ width: `${(progress.done / progress.total) * 100}%` }} />
            </div>
          </div>
        )}
        {launched ? (
          <Link to={colLink(launched)} className="btn wide">Open your collection</Link>
        ) : !chain ? (
          <button className="btn wide" onClick={connectWallet}>Connect wallet</button>
        ) : !session ? (
          <Link to="/me" className="btn wide">Unlock your PQ vault first</Link>
        ) : (
          <button className="btn purple wide" disabled={issues.length > 0} onClick={() => void go()}>
            {draft.collection ? "Resume launch" : "Launch collection"}
          </button>
        )}
        {draft.collection && !launched && (
          <div className="small muted">
            Collection {draft.collection.slice(0, 10)}… exists; resuming continues the upload where it stopped.
          </div>
        )}
      </div>
    </div>
  );
}
