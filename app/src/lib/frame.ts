/**
 * Frame guard. The app must never run inside another site's frame: a hidden frame over a
 * fake page could trick a click on Mint, Buy or a vault action (clickjacking). The HTTP
 * headers (frame-ancestors 'none', X-Frame-Options DENY) block this where the host sets
 * them; this check covers hosts that do not.
 */
export function isFramed(win: { top: unknown; self: unknown }): boolean {
  try {
    return win.top !== win.self;
  } catch {
    // Reading `top` can throw in some sandboxed frames; that is still a frame.
    return true;
  }
}
