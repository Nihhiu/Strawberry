# WhatsApp Bridge — Strawberry (experimental extension)

Connects your personal WhatsApp account to Strawberry via **Baileys** (multi-device
WhatsApp Web protocol), exposing the Bridge v1.1 contract at
`http://127.0.0.1:8791`. It is a **removable extension**: the app core does not
depend on it; if it stops working, uninstall it from the Extensions panel.

## Run

```powershell
cd bridges/whatsapp
npm install
npm start
```

Then, in the app: **Extensions → WhatsApp → Connect** and scan the QR with your phone
(WhatsApp → Settings → Linked devices). The session lives in
`bridges/whatsapp/session/` (Baileys credentials, **do not commit**, treat as
a secret).

## What it does / honest limits

- Chats and groups, real-time messages, text sending, edit/delete,
  reactions, typing and read receipts as per the protocol.
- History: whatever WhatsApp syncs on login (`messages.upsert` append);
  no deep per-conversation backfill in the MVP.
- Media sending is **not** supported yet (501) — the app only stores attachment
  references (`name`/`meta`), without bytes.
- Unofficial client: there is a (low but real) risk that WhatsApp restricts the
  account for automation. Personal use, human volume.

## Remove completely

1. App: Extensions → WhatsApp → remove (deletes conversations/session in the app).
2. Disk: delete `bridges/whatsapp/session/` (the app does not delete processes or
   folders of external bridges — this changes in the Rust/sidecars phase).
3. Optional: revoke the linked device in WhatsApp settings.

## Development

`normalize.mjs` is pure and testable (`npm test` — Baileys fixtures + offline
boot with `STRAWBERRY_OFFLINE=1`). The design — personal session + QR — is the
same pattern extension developers should follow; see
`docs/EXTENSIONS.md` and `templates/extension-bridge/`.
