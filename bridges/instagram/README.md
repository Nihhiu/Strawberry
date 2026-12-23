# Instagram Bridge (experimental, unofficial)

Strawberry extension for Instagram DMs through the web API (`direct_v2`),
with login via **session cookie**. Zero dependencies (only Node `fetch`).

## Run

```powershell
node server.mjs          # http://127.0.0.1:8793
```

In the app: **Extensions → Instagram → Connect**, then paste the value of the
`sessionid` cookie (browser DevTools, on instagram.com → Application → Cookies).
The cookie is stored only in `bridges/instagram/session/cookie.txt` (outside the
app) and never leaves the machine except in requests to the Instagram API.

## Honest limits

- **Unofficial**: Meta may change endpoints, expire the session or ask for a
  checkpoint (browser verification). If that happens, `/auth/status` shows
  `error` with the reason — re-import a new cookie.
- Only text sending is implemented; received media is listed, not downloaded.
  Edit/react return 501 (declared in the capabilities).
- History comes from the web API inbox/threads; 60s polling (`INSTAGRAM_POLL_MS`).
- Account risk: automation with a cookie can lead to a checkpoint/ban. Use a secondary account.

## Complete removal

1. Close this process.
2. Delete `bridges/instagram/session/` (it contains the cookie).
3. In the app: Extensions → Instagram → Remove.
