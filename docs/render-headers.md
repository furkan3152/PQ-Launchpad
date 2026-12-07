# Security headers for the Render static site

The live app (https://qwaddle-testnet.onrender.com, Render service `srv-dcapir0jo6nc73c7ohmg`)
is a Render static site created in the dashboard. It is **not** managed by `render.yaml`, and
Render does not read `vercel.json`. Do not add a static site to `render.yaml` for this: a
Blueprint would create a second site instead of changing this one.

Set the headers below by hand in the Render dashboard:
**Dashboard > qwaddle-testnet (static site) > Settings > Headers > Add Header**.

## Headers for path `/*`

| Header | Value |
| --- | --- |
| `Content-Security-Policy` | see below |
| `X-Frame-Options` | `DENY` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `no-referrer` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` |

`Content-Security-Policy` value (one line):

```
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://rpc.mainnet.chain.robinhood.com https://rpc.testnet.chain.robinhood.com; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'
```

`connect-src` must list every RPC origin the build reads from (`VITE_RPC_URL` and, when set,
`VITE_RPC_FALLBACK_URL`). If the Render build uses a different RPC host, copy the
`connect-src` part from the `<meta http-equiv="Content-Security-Policy">` tag in the built
`app/dist/index.html` and add `frame-ancestors 'none'` to it. A wrong `connect-src` breaks
every chain read, so check the site loads collections after saving.

`frame-ancestors 'none'` and `X-Frame-Options: DENY` both stop other sites from framing the
app (clickjacking). Keep both: older browsers only know `X-Frame-Options`.

## Header for path `/deployments/*`

| Header | Value |
| --- | --- |
| `Cache-Control` | `no-store` |

The app reads contract addresses from `/deployments/<chainId>.json`; a cached copy after a
redeploy would point the app at old contracts.

## Header for path `/assets/*`

| Header | Value |
| --- | --- |
| `Cache-Control` | `public, max-age=31536000, immutable` |

Every file under `/assets` has a content hash in its name, so a new build never reuses a
name: browsers can keep them for good and skip revalidating the 750 KB bundle on each visit.

## Header for paths `/` and `/index.html`

| Header | Value |
| --- | --- |
| `Cache-Control` | `no-cache` |

`index.html` names the current hashed bundle, so it is always revalidated: a deploy shows on
the next load.

## What the app does without these headers

- The build puts the same CSP (without `frame-ancestors`, which a meta tag cannot carry) in a
  `<meta>` tag.
- `index.html` sets `<meta name="referrer" content="no-referrer">`.
- `src/lib/frame.ts`: when the page is loaded inside a frame, the app does not start. It shows
  a short message with a link that opens the site in its own tab.

These are fallbacks. The headers above are still needed: a script check can be worked around
by a sandboxed frame, and `nosniff` and `Permissions-Policy` can only be sent as headers.

## Check after saving

```
curl -sI https://qwaddle-testnet.onrender.com/ | grep -iE 'content-security|x-frame|x-content-type|referrer|permissions'
curl -sI https://qwaddle-testnet.onrender.com/deployments/46630.json | grep -i cache-control
```

Keep these values the same as the `headers` block in `vercel.json` when either one changes.
