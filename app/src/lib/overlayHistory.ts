/**
 * History entries owned by open dialogs and sheets, innermost last. Each open dialog pushes
 * one entry with the same URL (no hashchange, so the router is unaffected); the phone or
 * browser back button then pops it and closes the top dialog instead of leaving the page.
 *
 * Navigating from inside an open dialog (a link in it, or go()) replaces the dialogs'
 * entries with the new page instead of pushing on top of them, so back from the new page
 * goes to the page under the dialog, not to a dead copy of it.
 */
export interface BackEntry {
  id: string;
  popped: boolean;
  close: () => void;
  dismissible: () => boolean;
}

const backStack: BackEntry[] = [];
/** popstate events caused by our own history.back()/go() calls. */
let ownPops = 0;
let listening = false;
/** Dialogs just closed from the UI whose entry is about to be dropped (timer pending). */
const closing = new Map<BackEntry, number>();

const stateId = () => (history.state as { qwOverlay?: string } | null)?.qwOverlay;

function onPopState() {
  if (ownPops > 0) {
    ownPops--;
    return;
  }
  const top = backStack[backStack.length - 1];
  if (!top || stateId() === top.id) return;
  if (top.dismissible()) {
    top.popped = true;
    top.close();
  } else {
    // Waiting for a signature or confirmation: back does nothing until it settles.
    history.pushState({ qwOverlay: top.id }, "", location.href);
  }
}

/** In-app links ("#/c/..."), clicked plainly, while a dialog's entry is the current one. */
function onClick(e: MouseEvent) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
  const href = a.getAttribute("href") ?? "";
  if (!href.startsWith("#/") || href === location.hash) return;
  if (leaveOverlaysTo(href)) e.preventDefault();
}

function listen() {
  if (listening) return;
  window.addEventListener("popstate", onPopState);
  document.addEventListener("click", onClick, true);
  listening = true;
}

/** Called when a dialog opens: pushes its history entry. */
export function pushOverlay(entry: BackEntry) {
  listen();
  history.pushState({ qwOverlay: entry.id }, "", location.href);
  backStack.push(entry);
}

/** Called when a dialog closes: drops its entry if it is still the current one. */
export function popOverlay(entry: BackEntry) {
  const i = backStack.lastIndexOf(entry);
  if (i >= 0) backStack.splice(i, 1);
  // Closed from the UI (X, scrim, Esc, success): drop the entry it pushed. Checked after the
  // current event, so a navigation that already happened is left alone.
  if (entry.popped) return;
  const t = window.setTimeout(() => {
    closing.delete(entry);
    if (stateId() !== entry.id) return;
    ownPops++;
    history.back();
  }, 0);
  closing.set(entry, t);
}

/**
 * Navigates to `hash` ("#/me") from inside open dialogs: closes them and puts the new page in
 * place of their history entries. Returns false (caller navigates normally) when no dialog
 * entry is current, or a dialog is waiting for a signature and must not be left.
 */
export function leaveOverlaysTo(hash: string): boolean {
  const open = backStack.filter((e) => !e.popped);
  // Entries still in history: open dialogs, plus ones just closed whose entry is not yet dropped.
  const owned = [...open, ...closing.keys()];
  const cur = stateId();
  if (!cur || !owned.some((e) => e.id === cur)) return false;
  if (open.some((e) => !e.dismissible())) return false;
  const count = owned.length;
  for (const t of closing.values()) window.clearTimeout(t);
  closing.clear();
  for (const e of open) {
    e.popped = true;
    backStack.splice(backStack.indexOf(e), 1);
  }
  for (const e of open.reverse()) e.close();
  if (count === 1) {
    location.replace(hash);
  } else {
    // Back to the outermost dialog's entry (same URL as the page, so no hashchange), then
    // replace it with the new page.
    ownPops++;
    const done = () => {
      window.removeEventListener("popstate", done);
      location.replace(hash);
    };
    window.addEventListener("popstate", done);
    history.go(-(count - 1));
  }
  return true;
}
