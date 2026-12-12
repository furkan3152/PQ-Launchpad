import { useEffect } from "react";
import type { Route } from "../router";

export const SITE_TITLE = "Qwaddle · NFT marketplace with post-quantum vault accounts";

/** Browser tab title for a page name ("Create" -> "Create · Qwaddle"). */
export function docTitle(name?: string | null): string {
  const n = name?.trim();
  return n ? `${n} · Qwaddle` : SITE_TITLE;
}

/** Title for a route before its data loads; pages that know a name refine it. */
export function titleFor(route: Route): string {
  switch (route.page) {
    case "explore":
      return SITE_TITLE;
    case "collection":
      return docTitle("Collection");
    case "item":
      return docTitle(`Item #${route.tokenId.toString()}`);
    case "create":
      return docTitle("Create");
    case "me":
      return docTitle("Vault");
    case "admin":
      return docTitle("Admin");
    case "treasury-keys":
      return docTitle("Treasury keys");
    case "treasury":
      return docTitle("Treasury");
    case "docs":
      return docTitle("Docs");
    case "pebbles":
      return docTitle("Pebbles");
    case "wl":
      return docTitle("Genesis WL");
    case "notfound":
      return docTitle("Nothing here");
  }
}

/** Sets the tab title once a page knows its own name (null keeps the route title). */
export function useDocTitle(name: string | null | undefined) {
  useEffect(() => {
    if (name) document.title = docTitle(name);
  }, [name]);
}
