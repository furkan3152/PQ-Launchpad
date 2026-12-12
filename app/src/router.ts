import { useEffect, useState } from "react";
import { leaveOverlaysTo } from "./lib/overlayHistory";

/** Tiny hash router: #/, #/c/<address>, #/c/<address>/<tokenId>, #/create, #/me (alias #/vault), #/me/<tab>, #/admin, #/admin/treasury-keys, #/treasury, #/pebbles, #/wl, #/docs, #/docs/<section>. */
export type Route =
  | { page: "explore" }
  | { page: "collection"; address: `0x${string}`; tab: "items" | "activity" }
  | { page: "item"; address: `0x${string}`; tokenId: bigint }
  | { page: "create" }
  | { page: "me"; tab: string }
  | { page: "admin" }
  | { page: "treasury-keys" }
  | { page: "treasury" }
  | { page: "docs"; section?: string }
  | { page: "pebbles" }
  | { page: "wl" }
  | { page: "notfound" };

export function parse(hash: string): Route {
  // A query after the hash (#/?ref=CODE, a referral link) is not part of the route.
  const parts = hash.replace(/^#\/?/, "").replace(/\?.*$/, "").split("/").filter(Boolean);
  const addr = (s?: string) => (s && /^0x[0-9a-fA-F]{40}$/.test(s) ? (s as `0x${string}`) : null);
  if (parts[0] === "c") {
    const a = addr(parts[1]);
    if (!a || parts.length > 3) return { page: "notfound" };
    if (parts[2] && /^\d+$/.test(parts[2])) return { page: "item", address: a, tokenId: BigInt(parts[2]) };
    if (parts[2] && parts[2] !== "activity" && parts[2] !== "items") return { page: "notfound" };
    return { page: "collection", address: a, tab: parts[2] === "activity" ? "activity" : "items" };
  }
  if (parts[0] === "create") return { page: "create" };
  if (parts[0] === "me" || parts[0] === "vault") return { page: "me", tab: parts[1] ?? "collected" };
  if (parts[0] === "admin" && parts[1] === "treasury-keys") return { page: "treasury-keys" };
  if (parts[0] === "admin") return { page: "admin" };
  if (parts[0] === "treasury") return { page: "treasury" };
  if (parts[0] === "pebbles" && parts.length === 1) return { page: "pebbles" };
  if (parts[0] === "wl" && parts.length === 1) return { page: "wl" };
  if (parts[0] === "docs") {
    if (!parts[1]) return { page: "docs" };
    try {
      return { page: "docs", section: decodeURIComponent(parts[1]) };
    } catch {
      return { page: "notfound" };
    }
  }
  if (parts.length === 0) return { page: "explore" };
  return { page: "notfound" };
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parse(location.hash));
  useEffect(() => {
    const on = () => {
      setRoute(parse(location.hash));
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}

/** Navigates; from inside an open dialog the new page replaces the dialog's history entry. */
export const go = (path: string) => {
  if (!leaveOverlaysTo(`#${path.replace(/^#/, "")}`)) location.hash = path;
};
