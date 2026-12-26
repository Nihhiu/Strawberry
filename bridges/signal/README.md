# Signal Bridge (experimental)

A Strawberry extension that connects your Signal account through
[signal-cli](https://github.com/AsamK/signal-cli) in `jsonRpc` mode
(signal-cli ≥ 0.14), speaking the Bridge v1.1 protocol (REST + SSE at
127.0.0.1). **Status: experimental** — the real path (install, read the QR,
receive messages) is validated with your phone; the automated tests use
a fake RPC, without a real account.

## Prerequisites (usually automatic)

The Signal bridge needs **Node ≥ 18** (to run the bridge itself, zero npm
dependencies), **signal-cli ≥ 0.14** and **Java 25** (JRE; signal-cli's JVM
build won't start on Java 17). Node is already required by Strawberry for
local bridges; the other two can be installed by Strawberry on Connect.

### Automatic setup on Connect (Windows, macOS, Linux)

When you click **Connect**, the bridge starts and probes the machine. If
`signal-cli` or Java 25 are missing, the app shows a permission card listing
exactly what will be downloaded, from where, the size, license and destination.
Nothing is downloaded until you press **Instalar e continuar**.

| Platform | signal-cli | Java (Temurin JRE) |
|---|---|---|
| Windows x64 | `signal-cli-0.14.11.tar.gz` (GitHub, GPL-3.0) | `OpenJDK25U-jre_x64_windows_hotspot_25.0.5.1_2.zip` (Adoptium, GPL-2.0+CE) |
| macOS Intel / Apple Silicon | same signal-cli | Temurin JRE 25.0.5.1+2 `x64` / `aarch64` |
| Linux x64 / arm64 | same signal-cli | Temurin JRE 25.0.5.1+2 `x64` / `aarch64` |

- Versions and SHA-256 checksums are pinned in `setup.mjs`. Each archive is
  downloaded to `<tools>/.tmp/`, verified against its SHA-256, extracted to a
  staging folder and moved into place atomically. A checksum mismatch rejects
  the archive and installs nothing.
- Everything goes to `~/.strawberry-tools/` (`signal-cli-0.14.11/` and
  `jre25-25.0.5.1+2/`; override with `STRAWBERRY_TOOLS_DIR` for isolated
  installs/tests). Nothing is added to `PATH`, no administrator rights are
  requested, and nothing is written outside that folder (plus the app's own
  bridge session under `bridges/signal/session/`).
- The bridge invokes Java directly for the extracted signal-cli launcher
  (`--enable-native-access=ALL-UNNAMED -cp "<lib>/*" org.asamk.signal.Main`),
  which also avoids the official `.bat` launcher's "input line too long" bug
  on Windows. The downloaded JRE is used in preference to a system `JAVA_HOME`
  that is older than 25.
- **Cancelar** before installing downloads nothing and leaves the extension
  off. **Cancelar** during a download aborts it and removes the temporary
  files; the card returns to the permission prompt next time you Connect.
- If a host has no pinned archive (e.g. an unsupported OS/arch), the card
  explains the blocker instead of installing something broken; install
  signal-cli/Java 25 manually as below. `SIGNAL_CLI_BIN` pointing to a missing
  file is also reported honestly instead of being overridden.

### Manual installation (optional)

If you prefer to manage the tools yourself (or use a native build), the probe
still accepts:

1. **signal-cli ≥ 0.14** — e.g. the official JVM archive
   (`signal-cli-<version>.tar.gz` from the
   [releases](https://github.com/AsamK/signal-cli/releases)), which ships
   `bin\signal-cli.bat` + `lib\*.jar`, or a native `signal-cli` on `PATH`.
2. **Java 25 runtime** in `JAVA_HOME` or on `PATH` (a JRE 17 won't start
   signal-cli 0.14+).

`SIGNAL_CLI_BIN` and `JAVA_HOME` are respected when set. A launcher with a
sibling `lib/` folder (Windows `.bat`/`.cmd` or POSIX `bin/signal-cli`) is
started through the resolved Java with
`--enable-native-access=ALL-UNNAMED -cp "<lib>/*" org.asamk.signal.Main`;
`.jar` uses `java -jar`; `.mjs` fixtures run with `node`.

## Connect (in the app)

1. **Extensions → Signal → Connect.** Since the manifest declares
   `localBridgeDir: bridges/signal`, the app starts this bridge for you
   (`node server.mjs`) and waits for `/health`.
2. If signal-cli/Java 25 are missing, accept (or cancel) the dependency card
   described above. While installing, the card shows per-file progress and a
   Cancel button; `/auth/status` carries the `setup` block.
3. With dependencies ready and no account linked, the card shows the **QR**:
   scan it in Signal (**Settings → Linked devices → +**) and approve on your
   phone. The QR is the provisioning URI as text; the app draws the image.
   While the connection is pending, the bridge always returns the same QR.
4. Once approved, the bridge syncs contacts/groups (requesting a sync from the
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

Dev/test overrides: `STRAWBERRY_TOOLS_DIR` changes the tools folder;
`SIGNAL_SETUP_CATALOG` points to a JSON file overriding artifact URLs/hashes
(the integration tests use it to serve fake archives from a local HTTP server —
never set it in normal use). `SIGNAL_CLI_BIN` pointing to a `.mjs` fixture
skips the signal-cli/Java preflight so the fake-RPC tests work on machines
without Java 25.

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
- If signal-cli or Java 25 are missing, `/auth/status` returns `error` with the
  reason and a `setup` block, so the app can show the permission card and
  install them — the bridge never downloads by itself and never pretends to be
  connected.
- Requires a recent signal-cli (0.14+): the multi-account `jsonRpc` mode with
  `startLink`/`finishLink` does not exist in old `daemon`-based versions.

## Test

```powershell
node test.mjs   # fake RPC: login, reusable QR, messages, reactions, send, reply, edit, delete, media, timeout recovery
                # + setup: permission artifacts, install, cancel, checksum mismatch, already installed
```

The setup tests serve fake tar.gz archives from a local HTTP server and use an
isolated temp `STRAWBERRY_TOOLS_DIR`, so they never touch the real
`~/.strawberry-tools`.

## Complete removal

1. In the app: Extensions → Signal → **Disconnect** (the app stops the bridge) and Remove.
2. On the phone: remove the linked device, if any.
3. Optional: delete `bridges/signal/session/`, signal-cli's data folder, and
   `~/.strawberry-tools/` (the tools auto-installed on Connect live there; other
   extensions may share the folder).
