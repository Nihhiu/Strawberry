# Messenger Bridge — SPIKE

> **Status: spike.** This bridge proves the extension flow (import cookie →
> local session → login state → clean removal) but **does not yet talk to
> Messenger for real**: `/conversations` returns `[]`, the declared capabilities
> are `[]` and send/edit/react return **501**. This is not a hidden
> limitation — it is in the manifest and in `GET /capabilities`.

## Run the spike

```powershell
node server.mjs          # http://127.0.0.1:8794
```

In the app: Extensions → Messenger (spike) → Connect, paste the `c_user` and `xs`
cookies from messenger.com (DevTools → Application → Cookies). They are stored only in
`bridges/messenger/session/cookie.txt`.

## Next steps to leave the spike

1. Validate an upstream client (Messenger web API/GraphQL) against a mockable `MESSENGER_API_BASE`, as in Instagram.
2. Map threads/items into `normalize.mjs` (pure, testable functions).
3. Declare real capabilities in the manifest only once they actually work — including what E2EE chats do not allow.
4. Only then wire up `send` and remove the 501.

In the meantime, the value of this spike is being the **minimal mold for an extension with
cookie login**: manifest, local session, auth states and clean removal,
without the app core depending on it for anything.
