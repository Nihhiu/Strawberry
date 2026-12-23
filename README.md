# Strawberry — Design OS

Base de frontend para o **Strawberry**, o inbox unificado e “calm” desenhado no Penpot
(*Strawberry — Brand OS & App*). Este repositório arranca o projeto em **Tauri 2** (desktop +
mobile), **React 19**, **Tailwind CSS v4** e um tema completo extraído do ficheiro Penpot, com
um Theme Studio ao vivo, fundamentos visuais, preview de componentes e uma reconstrução
funcional do ecrã **Inbox — Kitchen Sink**.

O frontend atual é uma *showcase* viva do sistema de design: define tokens, materiais de vidro,
tipografia e primitivos, e serve de ponto de partida para o produto real.

---

## Stack

| Camada | Escolha | Versão |
| --- | --- | --- |
| Shell desktop/mobile | Tauri 2 + plugin opener | `@tauri-apps/cli` 2.13.1 / `@tauri-apps/api` 2.13.0 |
| UI | React + TypeScript (strict) | 19.3.1 / ~6.0.3 |
| Build | Vite + `@vitejs/plugin-react` | 8.4.5 / 6.3.1 |
| Estilos | Tailwind CSS v4 (CSS-first, `@tailwindcss/vite`) | 4.3.5 |
| Animações | **Motion** (pré-definidas via `tw-animate-css`) | motion 15.0.3 / tw-animate-css 1.5.0 |
| Ícones | **Lucide React** | 1.94.0 |
| Primitivos acessíveis | **Radix UI** (`radix-ui`) + CVA + clsx + tailwind-merge | 1.9.1 / 0.7.1 |
| Vidro líquido | **@nkzw/liquid-glass** (refração real) + SVG `feDisplacementMap` + `.glass-*` CSS (7 materiais) | 1.3.0 |
| Estado do tema | Zustand com `persist` | 5.1.0 |
| Toasts | Sonner | 2.0.8 |
| Tipografia | Instrument Serif, Geist Variable, Geist Mono Variable (`@fontsource`, self-hosted) | 5.3.1 |

Não existe `tailwind.config.js`: todos os tokens estão em `src/index.css` e são expostos via
`@theme inline` (ver [`docs/THEME.md`](docs/THEME.md)).

---

## Requisitos

- **Node.js** ≥ 20.19 (testado com 24.13.1) e **pnpm** ≥ 10 (testado com 11.9.0)
- **Rust** estável ≥ 1.77 (testado com 1.95.0) + toolchain do sistema
- **Windows:** WebView2 (já incluído em Windows 10/11) e Visual Studio Build Tools (C++)
- **Linux:** `webkit2gtk-4.1`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `patchelf`, etc.
  (ver documentação Tauri)
- **macOS:** Xcode Command Line Tools

### Mobile (opcional)

O projeto já está preparado para Tauri 2 mobile (ícones Android/iOS gerados, scripts prontos),
mas a inicialização nativa ainda não foi executada nesta máquina.

- **Android:** Android Studio + Android SDK/NDK, `JAVA_HOME`, e os targets Rust Android
  (`rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android`).
  Depois: `pnpm android:init` (uma vez) e `pnpm android:dev`.
- **iOS:** requer macOS + Xcode; targets iOS (`rustup target add aarch64-apple-ios aarch64-apple-ios-sim`).
  Depois: `pnpm ios:init` e `pnpm ios:dev`.

> Nesta máquina o Rust só tem `x86_64-pc-windows-msvc` instalado. No Windows, `android:init` e
> `ios:init` só funcionam depois de instalar o SDK/Xcode respetivos.

---

## Começar

```bash
pnpm install
```

### Web (Vite)

```bash
pnpm dev          # http://localhost:1420
pnpm build        # tsc + vite build
pnpm typecheck
pnpm preview
```

### Desktop (Tauri)

```bash
pnpm tauri:dev
pnpm tauri:build
```

A janela desktop abre a 1440×920 (mínimo 960×640). Em Windows podes ativar **Mica nativo** na
janela — o snippet de `windowEffects` está em [`docs/THEME.md`](docs/THEME.md); o theme studio
oferece **sete materiais** de vidro (`frost`, `mica`, `liquid`, `clear`, `tinted`, `smoked`,
`prism`). O material **Liquid** é o default e segue o preset **Standard suavizado** dos botões refrativos
(`@nkzw/liquid-glass`), aplicado a todas as superfícies transparentes `.glass` — header, cartões
do hero, painel do Theme Studio, botões glass e Glass Lab. O Glass Lab demonstra ainda os modos
`standard`, `polar` e `prominent` com distorção real do fundo.

### Android / iOS

```bash
pnpm android:init
pnpm android:dev
pnpm android:build

pnpm ios:init
pnpm ios:dev
pnpm ios:build
```

---

## Estrutura

```
.
├── index.html                    # pre-paint script do tema (evita flash) + favicon
├── public/strawberry.svg         # ícone-fonte Berry Bubble (gerou src-tauri/icons)
├── src/
│   ├── index.css                 # tokens, @theme inline, Aurora, vidro, animações
│   ├── App.tsx                   # landing / Design OS (hero, secções, footer)
│   ├── lib/
│   │   ├── theme.ts              # store Zustand + presets + applyThemeToDocument
│   │   ├── theme-provider.tsx    # matchMedia(prefers-color-scheme) + contexto
│   │   └── cn.ts
│   ├── components/
│   │   ├── ui/                   # primitivos reutilizáveis (Button, Avatar, …)
│   │   └── showcase/             # Theme Studio, Foundations, Components, InboxPreview
│   └── assets/                   # (scaffold removido; os ícones são SVGs inline)
├── src-tauri/
│   ├── src/                      # lib.rs com mobile_entry_point + main.rs
│   ├── icons/                    # ícones desktop + android/ + ios/
│   ├── Cargo.toml
│   └── tauri.conf.json
├── docs/
│   ├── THEME.md                  # especificação do tema e personalização
│   ├── COMPONENTS.md             # inventário de componentes a generalizar
│   └── PENPOT_ANALYSIS.md        # análise do ficheiro Penpot (boards, tokens, lacunas)
└── package.json
```

---

## Tema e personalização

Disponível no **Theme Studio** (`#theme`) e persistido em `localStorage` (`strawberry-theme`):

- **Aparência:** Light, Dark ou System (segue o SO em tempo real, sem flash no reload).
- **Cor de marca:** 7 presets — Berry (`#FF2D55`, valores exatos do Penpot), Rose, Peach, Gold,
  Lilac, Sky, Mint — ou **qualquer cor personalizada** (`<input type="color">`), que recompõe a
  escala de acento e a Aurora de 9 stops com `color-mix(in oklab, …)`.
- **Materiais de vidro (7):** `liquid` (**omissão**, preset Standard suavizado: blur 10 px,
  saturação 145%, displacement 84, aberração 2,4; em Chromium o `#sg-liquid` é aplicado numa
  camada `::before` com `backdrop-filter` + `filter: url(...)`, como no `@nkzw/liquid-glass`,
  para dobrar o fundo com aberração cromática), `frost` (blur
  24 px), `mica` (38 px, denso), `clear` (ótico, blur 2 px), `tinted` (tingido com a cor de
  marca), `smoked` (overlay escuro) e `prism` (sheen iridescente). Em modo Liquid, todas as
  superfícies `.glass` — header, cartões flutuantes do hero, painel do Theme Studio, botões
  glass e material cards — usam a mesma receita Standard suavizada do `RefractiveButton`. O Glass Lab
  mostra os sete materiais sobre arte pontilhada e quatro botões com refração de borda real
  (`RefractiveGlass` / `@nkzw/liquid-glass`: standard, polar e prominent).
- **Tokens Penpot:** superfícies, tinta, bordas, estados semânticos, tipografia, raios, sombras,
  cores por plataforma (WhatsApp, Telegram, Slack, Instagram, Signal, Email) e a receita Aurora
  (9 stops + 4 véus + rims + bloom).

Exemplo de consumo:

```tsx
<div className="bg-canvas text-ink border border-line">
  <aside className="bg-sidebar text-sidebar-ink">…</aside>
  <button className="aurora aurora-button aurora-interactive shadow-aura text-ink-on-accent">
    Send
  </button>
  <span className="glass rounded-2xl">…</span>
</div>
```

Tabela completa de tokens e instruções para adicionar novos: [`docs/THEME.md`](docs/THEME.md).

---

## Componentes

- **Primitivos implementados** em `src/components/ui/`: `Button`, `IconButton`, `Keycap`, `Badge`,
  `Avatar`, `Switch`, `Tabs`, `Input`, `GlassPanel`, `RefractiveGlass`/`RefractiveButton` + `LiquidOpticsDefs`,
  `BrandMark`, `Reveal`, `Tooltip`, `MessageToolbar`, `ReplyHeader` (parâmetros `tooltip`
  opcionais em `Button`, `IconButton` e `Switch`).
- **Showcase:** Theme Studio, Foundations (tokens, tipografia, raios, Glass Lab),
  Components Preview (botões, inputs com foco gradiente animado + glow ao escrever, switches com tooltip, tabs, bolhas, anexos, badging) e
  **Inbox Preview** funcional (rascunho, envio com typing/resposta simulada,
  agendamento, catch-up dispensável, anexos/voz com toast, atalhos `Enter` / `Shift+Enter`,
  toolbar de mensagem em hover/botão direito/teclado com reply/edit/reações, header de reply
  com o mesmo fundo Aurora em camadas do primary Button, integrado no sheet/outline do
  composer e modo edição na própria textarea).
- **Lista completa a generalizar** (P0/P1/P2, evidência no Penpot e contratos de comportamento):
  [`docs/COMPONENTS.md`](docs/COMPONENTS.md).

Resumo: o Penpot só tem **3 conjuntos de componentes nativos** (`Sidebar`, `Account Card`,
`Tab`); o resto são frames/grupos nomeados que devem ser promovidos a componentes. Prioridade
P0 inclui `Composer`, `ConversationRow`, `NavItem`, `Sidebar`, `MessageBubble`/`MessageGroup`,
`CatchUpStrip`, `ScheduledStrip`, `FileChip`, `AccountCard`,
`ConversationHeader`, `DropdownMenu`, `Drawer`, `EmptyState`, `Spinner/Skeleton`.
Lacunas claras no mockup: calendário/date picker, select/dropdown, dialog, loading,
empty state e formulários (checkbox/radio/slider).

---

## Documentação

- [`docs/THEME.md`](docs/THEME.md) — tokens, Tailwind v4, personalização, vidro, Mica nativo.
- [`docs/COMPONENTS.md`](docs/COMPONENTS.md) — componentes a generalizar, prioridades e contratos.
- [`docs/PENPOT_ANALYSIS.md`](docs/PENPOT_ANALYSIS.md) — como o ficheiro Penpot foi analisado,
  páginas/boards, tokens e lacunas.

---

## Verificação

- `pnpm build` (TypeScript strict + Vite) — passa; únicos avisos são de tamanho de chunk.
- `cargo check` em `src-tauri` — compila (dev profile).
- Testado no browser: temas light/dark/system, presets, cor personalizada, materiais de vidro,
  persistência após reload, reset, inbox (envio, typing, resposta, scheduled strip),
  toasts, sem erros de consola, e viewport mobile a 390 px.

## Próximos passos

1. Extrair os componentes P0 de [`docs/COMPONENTS.md`](docs/COMPONENTS.md) para `src/components/ui`.
2. Implementar o fluxo real de conversas e a coluna `Inbox list` (variante Email 288+376+776) e
   o drawer de contacto.
3. Adicionar `Calendar/DatePicker` (ex.: `react-day-picker` + Popover), `CommandPalette` (`cmdk`),
   `DropdownMenu`/`Tooltip`/`Dialog` com Radix.
4. Executar `tauri android init` / `ios init` numa máquina com SDK/Xcode e testar em dispositivo.
5. Opcional: ativar Mica nativo no Windows e empacotar/assinar builds de distribuição.
