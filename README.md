# Strawberry

Strawberry is a unified inbox that tries to stay calm: your messaging apps in one place, without the noise.

This repo is the frontend. It runs on Tauri 2 (desktop and mobile), React 19, TypeScript and Tailwind CSS v4, with a theme taken from the Penpot file the product was designed in. It's early: the design system is real and the Inbox screen is a working preview, but the app is still mostly a showcase.

## What's in it

- **Theme Studio** (`#theme`) — light, dark or system, seven brand colors or any custom one, and seven glass materials (`liquid` is the default). Everything persists in `localStorage`.
- **Foundations and components** — tokens, type, radii, the Glass Lab and every primitive in one place.
- **Inbox preview** — a functional Kitchen Sink screen: draft, send, simulated typing and reply, scheduling, attachments, a message toolbar with reactions on hover, right-click or keyboard, and edit in place.

The bridges under `bridges/` (WhatsApp, Instagram, Signal, Messenger) are separate, removable extensions that speak a small local HTTP contract. The frontend runs fine without any of them.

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
- Fill the gaps: date picker, command palette, dropdown, tooltip, dialog.
- Run the mobile builds on a machine with the SDK and test on a device.
