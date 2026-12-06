import { useState } from "react";
import { useApp } from "./state";
import { useRoute } from "./router";
import { Explore } from "./pages/Explore";
import { CollectionPage } from "./pages/CollectionPage";
import { ItemPage } from "./pages/ItemPage";
import { Studio } from "./pages/Studio";
import { Profile } from "./pages/Profile";
import { Link, short } from "./components/ui";

export function App() {
  const { chain, session, busy, message, connectWallet } = useApp();
  const route = useRoute();
  const [query, setQuery] = useState("");

  return (
    <div className="app">
      <header className="top">
        <Link to="/" className="brand">
          <img src="/qwaddle-lockup.png" alt="Qwaddle" />
        </Link>
        <input
          className="search"
          placeholder="Search collections"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (route.page !== "explore") location.hash = "/";
          }}
        />
        <nav className="main-nav">
          <Link to="/" className={route.page === "explore" ? "on" : ""}>Explore</Link>
          <Link to="/create" className={route.page === "create" ? "on" : ""}>Create</Link>
          <Link to="/me" className={route.page === "me" ? "on" : ""}>Vault</Link>
        </nav>
        {chain ? (
          <Link to="/me" className="acct">
            <span className={`dot ${session ? "on" : ""}`} />
            {session ? `PQ #${session.accountId}` : "Locked"} · {short(chain.account)}
          </Link>
        ) : (
          <button className="btn" onClick={connectWallet} disabled={!!busy}>
            Connect
          </button>
        )}
      </header>

      <main>
        {route.page === "explore" && <Explore query={query} />}
        {route.page === "collection" && <CollectionPage address={route.address} tab={route.tab} />}
        {route.page === "item" && <ItemPage address={route.address} tokenId={route.tokenId} />}
        {route.page === "create" && <Studio />}
        {route.page === "me" && <Profile tab={route.tab} />}
      </main>

      {(busy || message) && (
        <div className="toast" role="status">
          <div className="h">{busy ? "WORKING" : message?.kind === "ok" ? "DONE" : "ERROR"}</div>
          <div className={busy ? "" : message?.kind === "ok" ? "ok" : "err"}>{busy ?? message?.text}</div>
        </div>
      )}
      <footer>
        <img src="/qwaddle-mark.png" alt="" />
        <span>Qwaddle · unaudited beta · NFTs kept in a vault behind post-quantum LMS signatures · contracts have no admin key</span>
      </footer>
    </div>
  );
}
