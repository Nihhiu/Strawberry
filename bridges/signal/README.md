# Signal Bridge (experimental)

A Strawberry extension that connects your Signal account through
[signal-cli](https://github.com/AsamK/signal-cli) in `jsonRpc` mode
(signal-cli ≥ 0.14), speaking the Bridge v1.1 protocol (REST + SSE at
127.0.0.1). **Status: experimental** — the real path (install, read the QR,
receive messages) is validated with your phone; the automated tests use
a fake RPC, without a real account.

## Prerequisites

1. **signal-cli ≥ 0.14** installed. There is no official Windows binary: use the
   official JVM archive (`signal-cli-<version>.tar.gz` from the
   [releases](https://github.com/AsamK/signal-cli/releases)), which ships
   `bin\signal-cli.bat` + `lib\*.jar`.
2. **Java 25 (runtime)** in `JAVA_HOME` or on `PATH` — the current signal-cli JVM
   build requires JRE 25 (a JRE 17 won't start). E.g. Temurin JRE 25
   unpacked into a folder of your choice.
3. Node ≥ 18 to run this bridge (zero npm dependencies).

> The official `.bat` launcher fails with "input line too long" on long
> paths. So, when `SIGNAL_CLI_BIN` points to a `.bat` with a `lib\` folder
> next to it, the bridge invokes
> `java -cp "<lib>\*" org.asamk.signal.Main` directly (via `JAVA_HOME`). If you prefer,
> point `SIGNAL_CLI_BIN` to the `.jar` or put a native `signal-cli` on PATH.

## Connect (in the app)

1. **Extensions → Signal → Connect.** Since the manifest declares
   `localBridgeDir: bridges/signal`, the app starts this bridge for you
   (`node server.mjs`) and waits for `/health`.
2. With no account linked, the card shows the **QR**: scan it in Signal
   (**Settings → Linked devices → +**) and approve on your phone.
   The QR is the provisioning URI as text; the app draws the image.
   While the connection is pending, the bridge always returns the same QR.
3. Once approved, the bridge syncs contacts/groups (requesting a sync from the
   phone if it comes back empty) and conversations/messages appear in the
   inbox, with real-time events over SSE.

## Run manually (optional)

```powershell
$env:SIGNAL_CLI_BIN="C:\path\signal-cli-0.14.11\bin\signal-cli.bat"
$env:JAVA_HOME="C:\path\jre-25"             # JRE 25 folder (contains bin\java.exe)
$env:PORT="8792"                                # optional
node server.mjs
```

`SIGNAL_ACCOUNT` (number or ACI) is only used to choose an account when there are
several linked on this machine. Without it, the bridge uses the first one.

## Local data

- `bridges/signal/session/bridge-store.json` — conversations/messages already
  received (signal-cli does not resend history on reconnect). Overridable
  with `SIGNAL_SESSION_DIR`. It is in `.gitignore`.
- signal-cli's own data folder stores the keys of the linked account.
  **Logging out in the app does not unlink the device**: to end the link
  for good, remove "Strawberry" in **Settings → Linked devices** on the
  phone (and, if you want, delete signal-cli's data folder).

## Typing indicators (both ways)

- **Incoming:** `typingMessage` envelopes (`START_TYPING`/`STOP_TYPING`)
  are broadcast as SSE `typing` events — the app shows "a escrever…".
  DM senders known only by UUID are canonicalized to their number via the
  contact aliases, so the indicator lands on the open conversation.
- **Outgoing:** typing in the app calls signal-cli's `sendTyping` RPC
  (`{recipient:[id]}` for DMs, `{groupId:id}` for groups, `{stop:true}` to
  stop — param names verified against the 0.14.11 jar). Signal indicators
  expire after 15s, so the app refreshes while you type and sends STOP on
  send/blur/idle. Note: some signal-cli versions have had upstream bugs
  where `sendTyping` reported success without the indicator reaching the
  other client — verify on a real device if it seems silent.

## Honest limits

- **Images** (`media` capability): sending attaches the bytes as a data URI to
  signal-cli's `send` (text may be empty; max. 10 MB/image); received images
  are shown in the app with the bytes served lazily at
  `GET /media/:id` (cached in `session/media/`). Video and other
  files remain metadata-only (name/type/size chip) until there is
  validated download for them.
- **Editing** own messages is supported through signal-cli's `send` with
  `editTimestamp` (the original timestamp); edited messages show an "edited"
  marker. Only outgoing messages can be edited.
- If a signal-cli JSON-RPC request times out (e.g. the process is stuck waiting
  for another instance's config lock), the bridge terminates that process and
  relaunches it for the next request, so sending/editing recovers without
  restarting the extension.
- If signal-cli or Java 25 are missing, `/auth/status` returns `error`
  with the reason — the bridge never pretends to be connected.
- Requires a recent signal-cli (0.14+): the multi-account `jsonRpc` mode with
  `startLink`/`finishLink` does not exist in old `daemon`-based versions.

## Test

```powershell
node test.mjs   # fake RPC: login, reusable QR, messages, reactions, send, reply, edit, delete, media, timeout recovery
```

## Complete removal

1. In the app: Extensions → Signal → **Disconnect** (the app stops the bridge) and Remove.
2. On the phone: remove the linked device, if any.
3. Optional: delete `bridges/signal/session/` and signal-cli's data folder.
