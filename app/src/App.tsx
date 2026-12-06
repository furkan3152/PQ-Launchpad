import { useState } from "react";
import { useApp } from "./state";
import { KeyPanel } from "./components/KeyPanel";
import { Launchpad } from "./components/Launchpad";
import { Market } from "./components/Market";
import { VaultPanel } from "./components/VaultPanel";
import { Security } from "./components/Security";

const TABS = ["Launchpad", "Market", "Vault", "Security"] as const;
type Tab = (typeof TABS)[number];

export function App() {
  const { chain, busy, message, connectWallet } = useApp();
  const [tab, setTab] = useState<Tab>("Launchpad");

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <img className="mascot" src="/qelvin-512-transparent.png" alt="Qelvin the penguin" />
          <img className="word" src="/qwaddle-wordmark-4x.png" alt="Qwaddle" />
          <span className="beta">UNAUDITED BETA</span>
        </div>
        {chain ? (
          <div className="small mono">
            {chain.account.slice(0, 6)}…{chain.account.slice(-4)} · chain {chain.chainId}
          </div>
        ) : (
          <button className="btn" onClick={connectWallet} disabled={!!busy}>
            Connect wallet
          </button>
        )}
      </header>

      {!chain ? (
        <section className="panel">
          <h2>NFTs in a post-quantum vault</h2>
          <p>
            Mint and trade NFTs that sit in a vault controlled by a hash-based post-quantum signature (LMS, NIST SP
            800-208). In this beta every move needs that signature <b>and</b> your wallet, so neither key works alone.
          </p>
          <p className="small muted">
            What stays classical: the chain itself, your normal wallet, ETH you send in, and anything you take out of the
            vault.
          </p>
        </section>
      ) : (
        <>
          <KeyPanel />
          <nav className="tabs">
            {TABS.map((t) => (
              <button key={t} className={`tab ${tab === t ? "on" : ""}`} onClick={() => setTab(t)}>
                {t}
              </button>
            ))}
          </nav>
          {tab === "Launchpad" && <Launchpad />}
          {tab === "Market" && <Market />}
          {tab === "Vault" && <VaultPanel />}
          {tab === "Security" && <Security />}
        </>
      )}

      {(busy || message) && (
        <div className="toast" role="status">
          <div className="h">{busy ? "WORKING" : message?.kind === "ok" ? "DONE" : "ERROR"}</div>
          <div className={busy ? "" : message?.kind === "ok" ? "ok" : "err"}>{busy ?? message?.text}</div>
        </div>
      )}
      <footer>Qwaddle · unaudited beta · contracts have no admin key</footer>
    </div>
  );
}
