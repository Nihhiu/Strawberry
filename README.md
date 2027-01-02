<div align="center">
  <img src="docs/assets/icon.png" alt="Strawberry app icon" width="112" height="112">
  <h1>Strawberry</h1>
  <p><strong>The calm inbox for every conversation.</strong></p>
  <p>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-FF2D55?style=flat-square&labelColor=1C1518" alt="License: GPL-3.0"></a>
    <img src="https://img.shields.io/badge/Tauri-v2-FF5A86?style=flat-square&labelColor=1C1518" alt="Tauri v2">
    <img src="https://img.shields.io/badge/React-19-3E6FD8?style=flat-square&labelColor=1C1518" alt="React 19">
    <img src="https://img.shields.io/badge/TypeScript-6-0E9F6E?style=flat-square&labelColor=1C1518" alt="TypeScript 6">
    <img src="https://img.shields.io/badge/Tailwind_CSS-v4-D98A1C?style=flat-square&labelColor=1C1518" alt="Tailwind CSS v4">
  </p>
  <p>Strawberry is a desktop messaging app built with Tauri 2, React 19 and Tailwind CSS 4. It brings connected platforms into one inbox and gives each person a profile across chats.</p>
</div>

![Strawberry inbox in light mode with an open WhatsApp conversation](docs/assets/screenshots/inbox-light.png)

## Features

### One inbox for every chat

Connected platforms share one conversation list, grouped by day and filterable by unread or platform. The sidebar keeps Inbox, People, Scheduled and Archive within reach, with unread counts, and search finds conversations from the keyboard. Each chat offers the actions the connected platform actually supports.

### A profile for each person

Direct chats with the same person across platforms can be linked into one profile. From there you can switch between their chats, set a private note and avatar, copy contact details or unlink a conversation. Group conversations list their members, and each member opens their direct chat when one exists.

![People view with a linked profile, chat switcher and contact details drawer](docs/assets/screenshots/people.png)

### Extensions for platforms

Platforms are installed as extensions. Install them from the official catalog, point the app at a custom catalog URL, or import a manifest or `.zip` package on desktop. Every manifest declares the platform, authentication, capabilities and permissions; Strawberry shows those permissions before install and renders only the features the bridge provides. Official extensions run a local bridge that translates each platform into the app's Bridge protocol. Extensions that declare `webLogin` can sign in through a browser window opened by Strawberry, with pasting the cookie still available as a fallback.

![Extensions settings showing the official Strawberry extensions](docs/assets/screenshots/extensions.png)

The official extensions live in [Nihhiu/strawberry-extensions](https://github.com/Nihhiu/strawberry-extensions):

- [WhatsApp](https://github.com/Nihhiu/strawberry-extension-whatsapp) links an account through Linked Devices with a Rust sidecar (no Node). It relies on an unofficial API and is marked experimental.
- [Signal](https://github.com/Nihhiu/strawberry-extension-signal) links as a device with a Rust sidecar. Nothing else to install — no signal-cli or Java.
- [Instagram](https://github.com/Nihhiu/strawberry-extension-instagram) connects through browser sign-in or the `sessionid` cookie from a logged-in browser. It uses an unofficial endpoint and may break when Instagram changes; on Android it runs natively inside the app.
- [Messenger](https://github.com/Nihhiu/strawberry-extension-messenger) is an experimental extension that connects through the Messenger web protocol for chats, groups, sending, read receipts and attachments. It is unofficial and may break or put the account at risk.

### An interface that adapts

Choose light, dark or system appearance, seven accent colors or a custom hex value, and seven glass materials with Liquid as the default. The layout scales down to phone widths. Instrument Serif sets display headings, Geist handles interface text and Geist Mono covers labels and metrics.

Performance presets turn liquid refraction, backdrop blur, ambient animations and typing glow up or down, and accounts can be suspended while the window is hidden. Settings search (`Ctrl`/`⌘` + `K`) jumps directly to an option.

![Strawberry in dark mode showing a group conversation](docs/assets/screenshots/inbox-dark.png)

### More in the box

- **Voice notes** record from the composer and play back with a waveform and speed controls.
- **Scheduled messages** wait in a queue, can be edited or cancelled, and send while the app is running.
- **Undo send** holds outbound messages for a configurable delay; pause, edit or send immediately before it expires.
- **Join send** merges short consecutive lines into one message (Settings → Features, off by default).
- **Message tools** cover replies, edits, reactions, pinned messages, delete for everyone, link previews and per-conversation search.
- **Attachments and images** support drag and drop, image previews and optional compression with three quality levels.
- **Read receipts and typing indicators** appear when the connected platform reports them.
- **Notifications** include system alerts, previews, an unread icon badge and four built-in sounds.
- **Spellcheck** ships dictionaries for Portuguese, English, Spanish, French, German, Italian, Dutch and Polish, working offline after download.

## Getting started

### Prerequisites

- [Node.js](https://nodejs.org/) 20.19 or newer
- [pnpm](https://pnpm.io/) 10 or newer
- [Rust](https://www.rust-lang.org/tools/install) 1.77 or newer
- [Tauri 2 platform dependencies](https://v2.tauri.app/start/prerequisites/):
  - Windows: WebView2 runtime and Microsoft C++ Build Tools
  - macOS: Xcode Command Line Tools
  - Linux: `webkit2gtk-4.1` and the Tauri packages for your distribution

### Run the desktop app

```bash
pnpm install
pnpm tauri:dev
```

To work on the interface in a browser, start the Vite dev server:

```bash
pnpm dev
```

It serves the app at `http://localhost:1420` with the built-in simulator provider and demo conversations.

### Commands

| Command | Description |
| --- | --- |
| `pnpm dev` | Start the Vite dev server at `http://localhost:1420` |
| `pnpm tauri:dev` | Start the desktop app in development |
| `pnpm build` | Type-check and build the web bundle |
| `pnpm typecheck` | Run `tsc --noEmit` |
| `pnpm preview` | Preview the production web build |
| `pnpm tauri:build` | Build desktop installers |
| `pnpm android:init` / `android:dev` / `android:build` | Set up and run the Android target |
| `pnpm ios:init` / `ios:dev` / `ios:build` | Set up and run the iOS target (macOS and Xcode required) |

## Documentation

The documentation is currently written in Portuguese.

| Document | Contents |
| --- | --- |
| [`docs/EXTENSIONS.md`](docs/EXTENSIONS.md) | Bridge protocol, manifest fields, endpoints, capabilities, media, formatting and a walkthrough for building an extension |
| [`docs/THEME.md`](docs/THEME.md) | Theme tokens, runtime persistence, Tailwind CSS v4 usage, glass materials and custom accents |
| [`docs/COMPONENTS.md`](docs/COMPONENTS.md) | Component inventory and interaction behavior |
| [`docs/BRIDGES.md`](docs/BRIDGES.md) | Protocol notes from the real WhatsApp, Signal, Instagram and Messenger bridges |
| [`docs/EXTENSION_REVIEW.md`](docs/EXTENSION_REVIEW.md) | Security, protocol and UX checklist for extensions entering the official catalog |

The [sample echo bridge](samples/echo-bridge/) is a minimal reference implementation. Validate a manifest with:

```bash
node scripts/validate-extension.mjs samples/echo-bridge/manifest.json
```

## Contributing

Bug reports and pull requests are welcome on [GitHub](https://github.com/Nihhiu/Strawberry). If you plan to submit an extension to the official catalog, read the review checklist first.

## License

Strawberry is released under the [GNU General Public License v3.0](LICENSE). The official extensions are separate repositories under the same license.

Built by [Nihhiu](https://github.com/Nihhiu).
