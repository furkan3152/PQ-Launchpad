/**
 * The user's "disconnected" choice. Kept in localStorage so Disconnect sticks across tabs and
 * browser restarts: no silent reconnect on load until the user connects again.
 */
export const DISCONNECTED_KEY = "qwaddle:wallet:disconnected";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const local = (): Store | null => {
  try {
    return window.localStorage;
  } catch {
    return null; // storage blocked (privacy settings)
  }
};

export function isDisconnected(store: Store | null = local()): boolean {
  try {
    return store?.getItem(DISCONNECTED_KEY) === "1";
  } catch {
    return false;
  }
}

export function setDisconnected(on: boolean, store: Store | null = local()): void {
  try {
    if (on) store?.setItem(DISCONNECTED_KEY, "1");
    else store?.removeItem(DISCONNECTED_KEY);
  } catch {
    /* quota or blocked storage: the choice then lasts for this page only */
  }
}

/** True for a storage event from another tab that recorded a Disconnect. */
export function isDisconnectEvent(e: Pick<StorageEvent, "key" | "newValue">): boolean {
  return e.key === DISCONNECTED_KEY && e.newValue === "1";
}
