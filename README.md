# Strawberry

Strawberry is a unified inbox that tries to stay calm: your messaging apps in one place, without the noise.

This repo is the frontend. It runs on Tauri 2 (desktop and mobile), React 19, TypeScript and Tailwind CSS v4, with a theme taken from the Penpot file the product was designed in. It's early: the design system is real and the Inbox screen is a working preview, but the app is still mostly a showcase.

## What's in it

- **Theme Studio** (`#theme`) — light, dark or system, seven brand colors or any custom one, and seven glass materials (`liquid` is the default). Everything persists in `localStorage`.
- **Foundations and components** — tokens, type, radii, the Glass Lab and every primitive in one place.
- **Inbox preview** — a functional Kitchen Sink screen: draft, send, simulated typing and reply, scheduling, attachments, a message toolbar with reactions on hover, right-click or keyboard, and edit in place.
- **Schedule** - real local scheduling in the composer: a smart date/time popover (natural PT/EN input with clickable suggestions, quick presets, compact calendar + time), several scheduled messages per conversation, edit time / send now / cancel, local dispatch every 15 s while the app is open, and a 60-minute grace window for sends missed while it was closed.
- **Undo send** - optional composer-after-click countdown (immediate / 5 / 10 / 20 s, default 5 s) with a pill above the composer to pause, edit, send now or cancel before a message leaves; works with attachments and restores the draft, reply and attachments on cancel. Pending sends live in memory: closing the app drops the timer and leaves the text in the draft. Settings live under Features → Sending.
- **Join send** - optional, off by default (Features → Sending). A short plain single-line message (up to 120 characters, no attachments, reply, schedule or edit) is held for 3 s instead of leaving on Enter; typing the next line and pressing Enter merges it as another paragraph of the same message. The countdown waits while there is unconfirmed text in the composer, so a half-written line is never sent or discarded; the pill can pause, edit, send now or cancel, and canceling returns both the joined text and any unconfirmed line to the composer. Closing or reloading the app returns held messages to the draft. It takes precedence over undo send for eligible short messages, so there is no second countdown on top.

- **Read receipts** - on by default (Features). When you read a message here, bridges that declare the `readReceipts` capability (WhatsApp, Signal, Matrix) confirm the read upstream so the sender sees it as read; turn it off to read without the sender knowing. Only newly-read messages count — there is no retroactive receipt when you turn it back on — and bridges without the capability simply send nothing. Local read state never depends on it.
- Official extensions (WhatsApp, Instagram, Signal, Messenger) are no longer bundled: each lives in its own public GPL-3.0 repo (`Nihhiu/strawberry-extension-*`) and is listed by the catalog repo [`Nihhiu/strawberry-extensions`](https://github.com/Nihhiu/strawberry-extensions). They speak a small local bridge contract and are installed/updated from the in-app catalog (or a `.zip` package); the app runs with no extensions installed.

## Stack

Tauri 2, React 19, TypeScript (strict), Tailwind CSS v4, Radix UI, Motion, Zustand for theme state, and `@nkzw/liquid-glass` for the refraction in the glass surfaces. There is no `tailwind.config.js` — the tokens live in `src/index.css` and are exposed through `@theme inline`.

## Running it

You'll need Node 20.19+, pnpm 10+, and Rust 1.77+ with your platform's toolchain: WebView2 and the C++ build tools on Windows, webkit2gtk-4.1 on Linux, Xcode Command Line Tools on macOS.

```bash
pnpm install
pnpm dev          # web at http://localhost:1420
pnpm tauri:dev    # desktop window
```

`pnpm build` runs the strict TypeScript check and the Vite build. `pnpm typecheck` and `pnpm preview` are there too.

Mobile goes through Tauri as well, once the SDK (or Xcode) and the matching Rust targets are installed: `pnpm android:init` / `pnpm ios:init` once, then `pnpm android:dev` / `pnpm ios:dev`.

## Docs

- [`docs/THEME.md`](docs/THEME.md) — tokens, customization, glass, native Mica.
- [`docs/COMPONENTS.md`](docs/COMPONENTS.md) — what still needs to become a component.
- [`docs/PENPOT_ANALYSIS.md`](docs/PENPOT_ANALYSIS.md) — how the Penpot file was read.

## Next

- Move the P0 components from the docs into `src/components/ui`.
- Build the real conversation flow, the inbox list and the contact drawer.
- Fill the gaps: command palette, dialog, remaining pickers.
- Run the mobile builds on a machine with the SDK and test on a device.
