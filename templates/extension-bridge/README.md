# Your first Strawberry extension

An extension is a tiny local server that normalizes **one** messaging platform
into the Bridge v1.1 contract (`docs/EXTENSIONS.md`). It runs outside the app,
removable with one click in the Extensions panel.

## 5 steps

1. **Copy this folder** and pick a free port (official ones: 8787–8794 →
   use another, e.g. 8899+, and put it in the manifest).
2. **Edit `manifest.json`**: reverse-domain `id` (`com.your.name`), name,
   platform color, **real** capabilities, required network permissions.
3. **Wire your upstream in `server.mjs`**: replace the TODO in sending and, when
   your platform emits new messages, call
   `broadcast({type:"message.created", conversationId, message})` to the
   already-connected SSE clients. If there is a login (QR/cookie/token), implement
   `/auth/status`, `/auth/qr`, `/auth/cookie`, `/auth/logout`.
4. **Normalize in pure functions**: the official extension repos
   (`Nihhiu/strawberry-extension-*`) separate `normalize.mjs` (testable
   without network) from `server.mjs`. Do the same.
5. **Validate and import**:
   ```powershell
   node test.mjs
   node ../../scripts/validate-extension.mjs manifest.json --live
   ```
   Then, in the app: Extensions → **Add extension** → install from a catalog
   (`packageUrl` + `packageSha256`) or import your `.zip` package → Connect.
   A local bridge is extracted under `.strawberry-extensions/<id>/` in the app
   data directory; without a package, run it externally and import `manifest.json`.

## Rules that keep the extension publishable

- Bind to `127.0.0.1` **only**. Secrets in environment variables or the bridge's
  local session folder — **never** in the manifest or the app.
- Declare only capabilities that work. What you don't support: omit it from
  `/capabilities` and answer `501` — never fake success.
- Errors with readable messages (the app shows them on the extension card).
- An honest `README.md`: how to run, how to link the account, limits, and **how
  to remove everything** (stop process + delete session folder + remove in the panel).
- `node test.mjs` green with a simulated/local upstream.

Full review checklist: `docs/EXTENSION_REVIEW.md`.
