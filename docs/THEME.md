# Tema Strawberry — tokens, Tailwind v4 e personalização

Fonte de verdade: ficheiro Penpot **“Strawberry — Brand OS & App”** (revn 819), páginas
`01 · Brand Identity` e `02 · App Mockup Idea 1 — Traditional`, em particular os boards
`Design Tokens / Core`, `Primary Actions — Strawberry Aurora` e `Strawberry — Brand Identity`.

O tema é 100% CSS-first (Tailwind v4). Não existe `tailwind.config.js`: os tokens vivem em
`src/index.css`, são expostos ao Tailwind via `@theme inline` e mudam em runtime através de
`data-theme`, `data-accent`, `data-glass` e da variável `--brand`.

---

## 1. Como funciona em runtime

| Atributo / variável | Valores | O que controla |
| --- | --- | --- |
| `data-theme` (`<html>`) | `light` \| `dark` | Valores dos tokens semânticos (superfícies, tinta, bordas, estados). `system` é resolvido por `matchMedia("(prefers-color-scheme: dark)")` em `ThemeProvider`. |
| `data-accent` (`<html>`) | `berry` (omissão), `rose`, `peach`, `gold`, `lilac`, `sky`, `mint`, `custom` | Preset do acento. `custom` usa o valor inline de `--brand`. |
| `--brand` (`<html>` inline ou CSS) | qualquer HEX | Semente da escala de marca. Em `berry`, os valores exatos do Penpot são aplicados por `:root[data-accent="berry"]`; nos restantes casos a escala é derivada com `color-mix(in oklab, ...)`. |
| `data-glass` (`<html>`) | `liquid` (omissão) \| `frost` \| `mica` \| `clear` \| `tinted` \| `smoked` \| `prism` | Material usado pela classe `.glass` em toda a plataforma (header, cartões flutuantes, painel do Theme Studio, botões glass). As classes `.glass-frost`, `.glass-mica`, `.glass-liquid`, `.glass-clear`, `.glass-tinted`, `.glass-smoked` e `.glass-prism` também podem ser usadas individualmente. |
| `data-refract` (`<html>`) | `on` (definido por JS) | Ligado por `LiquidOpticsDefs` quando o browser suporta SVG filters em `backdrop-filter` (Chromium/WebView2). Ativa a refração do material Liquid (preset Standard); noutros motores fica o fallback de blur equivalente. |
| `--radius-*` | `xs 6`, `sm 10`, `md 12`, `button 14`, `lg 16`, `xl 18`, `2xl 22`, `3xl 28`, `pill 999` | Utilitários `rounded-*`. |
| `--font-display` / `--font-sans` / `--font-mono` | Instrument Serif / Geist Variable / Geist Mono Variable | Utilitários `font-display`, `font-sans`, `font-mono`. |

### Store e persistência

`src/lib/theme.ts` contém um store Zustand com middleware `persist`:

```ts
type ThemeState = {
  mode: "light" | "dark" | "system";
  accent: "berry" | "rose" | "peach" | "gold" | "lilac" | "sky" | "mint" | "custom";
  customColor: string; // HEX #RRGGBB
  glass: "frost" | "mica" | "liquid" | "clear" | "tinted" | "smoked" | "prism";
};
```

- Chave de `localStorage`: **`strawberry-theme`** (versão **2**). Defaults: `system` / `berry` /
  `liquid`; o `migrate` do Zustand promove estados v1 (que tinham `frost` por omissão) para
  `liquid` uma única vez.
- `index.html` tem um script inline mínimo que aplica o tema antes do primeiro paint
  (evita *flash* de claro/escuro) e replica a migração v1 → `liquid` antes de o store hidratar.
- `ThemeProvider` (`src/lib/theme-provider.tsx`) ouve alterações do sistema e aplica
  `applyThemeToDocument(...)`; expõe `useResolvedTheme()` para componentes que precisam do
  tema efetivo (`"light" | "dark"`), como o `Toaster` do Sonner ou o demo do Liquid Glass.
- A UI para tudo isto é `src/components/showcase/ThemeCustomizer.tsx` (Theme Studio).

### Como consumir em Tailwind

```tsx
// Exemplos de utilitários disponíveis
<div className="bg-canvas text-ink border border-line">
  <aside className="bg-sidebar text-sidebar-ink">…</aside>
  <button className="aurora aurora-button aurora-interactive shadow-aura text-ink-on-accent">
    Send
  </button>
  <span className="text-[12px] font-semibold text-berry">Label</span>
</div>
```

> **Proibido: eyebrows.** A app não usa micro-labels em maiúsculas, monospace ou
> tracking largo por cima de títulos, secções ou grupos. Não existe `.eyebrow`
> nem `--text-eyebrow`; usa texto normal em caixa de frase.

> **Sinais visuais (ícone + tooltip).** Um glifo convencional substitui texto
> redundante em papéis, estados e ações binárias (coroa de proprietário, escudo
> de administrador, megafone de comunicados, sino de silenciado). O ícone leva
> sempre `Tooltip` do DS e nome acessível (`role="img"` + `aria-label` ou
> `sr-only`); nunca `title` nativo. Ícones interativos têm alvo ≥ 32 px. Ações
> de navegação, destrutivas, primárias e controlos que precisam de rótulo
> (voltar, arquivar, silenciar) mantêm o texto visível.

Mapeamento principal (`@theme inline`):

| Utilidade Tailwind | Variável semântica | Light | Dark |
| --- | --- | --- | --- |
| `bg-canvas` | `--surface-canvas` | `#FBF7F4` | `#171214` |
| `bg-panel` | `--surface-panel` | `#FFFFFF` | `#231B20` |
| `bg-inset` | `--surface-inset` | `#F2EBE6` | `#191317` |
| `bg-sidebar` | `--surface-sidebar` | `#1A1418` | `#110C0F` |
| `bg-sidebar-raised` | `--surface-sidebar-raised` | `#2A1F24` | `#2A1F24` |
| `border-sidebar-line` | `--sidebar-border` | `#FFFFFF14` | `#FFFFFF0A` |
| `border-line` | `--border-subtle` | `#EFE5DF` | `#352930` |
| `border-line-soft` | `--border-soft` | `#E8DCD6` | `#3A2E33` |
| `text-ink` | `--text-primary` | `#1C1518` | `#FBF7F4` |
| `text-ink-secondary` | `--text-secondary` | `#756B70` | `#C9BFC3` |
| `text-ink-muted` | `--text-muted` | `#8A7F83` | `#8F858A` |
| `text-ink-on-accent` | `--text-on-accent` | `#2B0F18` | `#2B0F18` |
| `text-sidebar-ink` | `--sidebar-text-primary` | `#FBF7F4` | `#FBF7F4` |
| `text-sidebar-ink-secondary` | `--sidebar-text-secondary` | `#C9BFC3` | `#C9BFC3` |
| `text-sidebar-ink-muted` | `--sidebar-text-muted` | `#8F858A` | `#8F858A` |
| `bg-berry` / `text-berry` | `--accent-berry` | `#FF2D55` | idem |
| `bg-rose` | `--accent-rose` | `#FF5A86` | idem |
| `bg-pink` | `--accent-pink` | `#FF7C9F` | idem |
| `bg-blush` | `--accent-blush` | `#FFC7DB` | idem |
| `bg-milk` | `--accent-milk` | `#FFF2EF` | idem |
| `bg-peach` | `--accent-peach` | `#FFE3DA` | idem |
| `bg-coral` | `--avatar-coral` | `#FF9A8F` | idem |
| `bg-plum` / `bg-deep` | `--ink-plum` / `--ink-deep` | `#4A1F2A` / `#2B0F18` | idem |
| `bg-success` / `bg-success-bg` | `--semantic-success` / `-bg` | `#147A55` / `#DDF5EA` | `#4ADE9B` / 14% alpha |
| `bg-warning` / `bg-warning-bg` | `--semantic-warning` / `-bg` | `#8A5A08` / `#FFF0D6` | `#F7C65B` / 14% alpha |
| `bg-error` / `bg-error-bg` | `--semantic-error` / `-bg` | `#C92A4A` / `#FFE4EA` | `#FF8FA3` / 14% alpha |
| `bg-info` / `bg-info-bg` | `--semantic-info` / `-bg` | `#4C5FD7` / `#E8EBFF` | `#A5B4FF` / 14% alpha |
| `bg-whatsapp`, `bg-telegram`, `bg-slack`, `bg-instagram`, `bg-signal`, `bg-email` | `--platform-*` | `#25D366`, `#2AABEE`, `#E01E5A`, `#E1306C`, `#3A76F0`, `#E8A33D` | idem |

> Nota sobre estados semânticos no escuro: o board `Design Tokens / Core` lista os pares
> Light (FG/BG). Para Dark, o Penpot usa `#4ADE9B` para sucesso, `#FF8FA3` para erro
> e os mesmos acentos; os fundos escuros foram derivados com `color-mix` a 14%. Ao alterar
> estes valores, atualizar `src/index.css` e esta tabela.

### Adicionar um token novo

1. Adicionar `--meu-token` em `:root, [data-theme="light"]` **e** em `[data-theme="dark"]`.
2. Mapear em `@theme inline` → `--color-meu-token: var(--meu-token)` (ou `--shadow-*`,
   `--radius-*`, `--text-*`).
3. Usar como `bg-meu-token`, `text-meu-token`, `border-meu-token`, etc.

---

## 2. Tokens extraídos do Penpot

### 2.1 Cor — papéis semânticos (`Design Tokens / Core`)

| Papel | Light | Dark | Uso documentado no Penpot |
| --- | --- | --- | --- |
| `surface/canvas` | `#FBF7F4` | `#171214` | Fundo da conversa |
| `surface/panel` | `#FFFFFF` | `#231B20` | Bolhas, cards, composer |
| `surface/inset` | `#F2EBE6` | `#191317` | Chips, date divider, trilho |
| `surface/sidebar` | `#1A1418` | `#110C0F` | Fundo da sidebar (**escura mesmo no tema claro**) |
| `surface/sidebar-raised` | `#2A1F24` | `#2A1F24` | Item ativo / nav ativa |
| `border/subtle` | `#EFE5DF` | `#352930` | Borda de bolha e divisor |
| `border/soft` | `#E8DCD6` | `#3A2E33` | Borda de composer / input |
| `text/primary` | `#1C1518` | `#FBF7F4` | Títulos, mensagens |
| `text/secondary` | `#756B70` | `#C9BFC3` | Corpo secundário, labels |
| `text/muted` | `#8A7F83` | `#8F858A` | Timestamps, hints |
| `text/on-accent` | `#2B0F18` | `#2B0F18` | Texto sobre gradiente (ink, nunca branco) |

### 2.2 Marca — acentos & gradientes

| Token | Valor | Nota |
| --- | --- | --- |
| `accent/berry` | `#FF2D55` | Gradiente start |
| `accent/rose` | `#FF5A86` | Rose midtone |
| `accent/pink` | `#FF7C9F` | Pink return |
| `accent/blush` | `#FFC7DB` | Light veil |
| `accent/milk` | `#FFF2EF` | Cream core |
| `accent/peach` | `#FFE3DA` | Soft finish / blush light |
| `avatar/coral` | `#FF9A8F` | Avatares, glow |
| `ink/plum` | `#4A1F2A` | Plum |
| `ink/deep` | `#2B0F18` | Keycap ink / labels sobre Aurora |
| `seed/deep` (Brand board) | `#9B1B43` | Anchor do espectro, não usado em botões |

**Strawberry Aurora — receita oficial (`Primary Actions — Strawberry Aurora`):**

- Base: 9 stops, gradiente vertical (`to bottom`, 0% → 100%):
  `#FF2D55 0% → #FF3A66 12% → #FF5A86 28% → #FF8FB2 44% → #FFC7DB 58% →
  #FFF2EF 68% → #FFA9C9 80% → #FF7C9F 92% → #FFE3DA 100%`.
- 4 véus coloridos (coral, lilac, cream, gold) desfocados entre 16–40 px para dobrar o matiz.
- Glass rims: rim branco 72% a 1.3 px + keyline `#7A1330` a 14% + linha especular no topo.
- Bloom externo: 3 sombras cor-de-rosa desfocadas (32/22/14 px; ou 36/26/16).
- Tinta de label e ícone: `#2B0F18` (**nunca branco**). Keycap: `#2B0F18` a 92% com texto `#FFF8F4`.
- Um único primary Aurora por vista.
- Estados: DEFAULT, HOVER, PRESSED, FOCUS, DISABLED. Foco = borda `#FF5A86` 1.6 px +
  glow `#FF2D55` (dark 28% blur 26 · light 16% blur 24). Disabled = superfície neutra,
  texto cinza, sem glow.

Implementação: `.aurora` + `.aurora-interactive` + `.aurora-button` em `src/index.css` e
componente `Button` (`variant="primary"`). O primary em camadas (`.aurora-layered`) segue
o CTA do Penpot em três níveis: contentor de padrão `.aurora-pattern` (base vertical +
4 véus posicionados em `%` com blur `cqh`) → `.aurora-glass` por cima (blur 10 px,
saturação 145%, specular sheen + rims suavizados) → `.aurora-content` (texto, ícones, keycap).
O cursor de escrita (`input`, `textarea`, `[contenteditable]`) usa `caret-color: var(--brand)`.
Por cima, `useThickCaret` desenha uma barra de 3 px na posição exata da seleção e, enquanto
o campo está focado, segue a sua geometria por frame para acompanhar animações de layout
(popovers e alturas animadas) sem ficar deslocada.
O foco de `Input` e do composer usa `.focus-gradient`: um anel de 2 px em
gradiente Aurora (`::after` mascarado, `inset: -1px`). Ao entrar em `:focus-within`
o anel aparece com `focus-ring-in` (240 ms, opacidade + escala 0.992 → 1). Enquanto o
utilizador escreve, `useTypingGlow` marca o contentor `.focus-gradient` com
`data-typing="true"` e o anel ganha glow exterior (dois `drop-shadow`, 6 px rose +
18 px berry) que desaparece 650 ms depois da última tecla. O antigo `border-rose` +
glow animado foi removido destes controlos (`.focus-aura` continua para botões/ícones).

### 2.3 Estados semânticos

| Estado | Light FG | Light BG | Dark FG (uso) | Exemplos de copy |
| --- | --- | --- | --- | --- |
| Success | `#147A55` | `#DDF5EA` | `#4ADE9B` | Sent · Delivered · Synced |
| Warning | `#8A5A08` | `#FFF0D6` | `#F7C65B` | Scheduled · Slow network |
| Error | `#C92A4A` | `#FFE4EA` | `#FF8FA3` | Not delivered · Retry |
| Info | `#4C5FD7` | `#E8EBFF` | `#A5B4FF` | New platform |

Cores extra de atenção usadas nos ecrãs: destrutivo `#D7264C` / `#C92A4A`;
agendado `#F7C65B` no escuro.

### 2.4 Tipografia

| Papel | Fonte | Peso | Tamanho / linha | Uso |
| --- | --- | --- | --- | --- |
| Display | Instrument Serif | 400 | 64 / 1.05 (brand board usa 72–132) | Voz de marca, títulos de secção |
| Heading | Geist | 600 | 28 / 1.25 | Títulos de UI |
| Body | Geist | 400 | 15 / 1.55 | Mensagens, copy |
| Label | Geist | 600 | 11.5 / 1.35 | Títulos de grupo e labels — sempre em caixa de frase |

> **Sem eyebrows:** nunca usar uppercase + monospace + tracking largo em labels.
> Geist Mono fica reservado para tokens, contadores, timestamps e keycaps.

A UI de produto no mockup usa Geist 10.5–18 px, pesos 400/500/600/700, e Geist Mono
7.2–12.8 px para tokens, contadores, tempos e keycaps. Instrument Serif aparece na
wordmark, títulos de contacto e superfícies de marca.

Fontes self-hosted via `@fontsource`: `@fontsource/instrument-serif` (400 + italic),
`@fontsource-variable/geist`, `@fontsource-variable/geist-mono`.

### 2.5 Raio, espaçamento & ritmo

- Base **4 px**, ritmo **8 px**.
- Gaps de mensagens agrupadas **4 px**; padding lateral da conversa **28 px**; composer **24 px**; secções 24–32 px.
- Raios: **6, 10, 12, 16, 18, 22, 999** (tokens oficiais) + **14** para botões,
  **18** bolhas (canto “tail” 6 px), **22** composer, **7** keycap.
- Layout base do mockup: 1440×900. Email = 3 colunas `288 + 376 + 776 = 1440`;
  Traditional/Kitchen Sink = 2 colunas `288 + 1152`. Sidebar 288×900.

### 2.6 Sombras & elevação

| Uso | Receita |
| --- | --- |
| Aurora bloom (default) | `#FF2D55 50% 0 12 32`, `#FF8FB3 42% 0 6 22`, `#FF7A59 20% 0 2 14` |
| Aurora stronger / hero | `#FF2D55 56% 0 14 36`, `#FF8FB3 46% 0 7 26`, `#FF7A59 24% 0 3 16` |
| Card (light) | `#4A1F2A 4% 0 4 12`, `#4A1F2A 6% 0 10 28`, `#2B0F18 8% 0 18 44` |
| Card (dark) | `#000000 22% 0 10 24`, `#000000 50% 0 18 44` |
| Overlay (light) | `#2B0F18 16% 0 24 60` |
| Overlay (dark) | `#080407 50% 0 24 60` |

No CSS atual: `shadow-aura`, `shadow-aura-hover`, `shadow-aura-sm`, `shadow-card`,
`shadow-float`, definidos por tema em `:root` / `[data-theme="dark"]`.

### 2.7 Glass materials

Adicionados pelo projeto (o Penpot descreve “vidro branco”, rims e blur, mas não fixa
materiais completos). **Importante:** `backdrop-filter` só faz blur/saturação/cor — não
dobra geometria. A distorção tipo lente exige um mapa de deslocamento SVG.

| Classe | Blur / saturação | Tinta base | Uso |
| --- | --- | --- | --- |
| `.glass` + `data-glass="liquid"` (omissão) | 10 px · 145%; em Chromium `url(#sg-liquid)` + blur 10 px | painel ~18% (light) / 32% (dark) + sheen | **Preset Standard suavizado** aplicado a todas as superfícies transparentes |
| `.glass-frost` | 24 px · 165% | painel ~70% (light) / 64% (dark) | Vidro fosco clássico |
| `.glass-mica` | 38 px · 120% | painel ~84% + gradiente | Painéis densos, estilo Mica/Windows |
| `.glass-liquid` | 10 px · 145%; em Chromium `url(#sg-liquid)` + blur 10 px | painel ~18% + sheen (dark: ~32%) | Vidro refrativo suavizado com distorção geométrica (Chromium) |
| `.glass-clear` | 2 px · 112% brightness 1.04 | painel ~8% + rim forte | Vidro ótico quase transparente, fundo nítido |
| `.glass-tinted` | 20 px · 155% | `--brand` 20% + painel 34% | Vidro colorido com a cor de marca |
| `.glass-smoked` | 32 px · 115% brightness 0.86 | `#140E12` 80% | Overlay escuro para media/modais; texto claro (`--glass-label-ink`) |
| `.glass-prism` | 16 px · 190% brightness 1.04 | painel 24% + gradiente iridescente | Sheen prismático e rim colorido |

Cada material define variáveis (`--glass-bg`, `--glass-bg-image`, `--glass-blur`,
`--glass-saturation`, `--glass-highlight`, `--glass-label-ink`, …) e partilha a mesma
declaração base. Os seletores globais são **scoped** a `[data-glass="x"] .glass` para não
contaminarem as classes standalone `.glass-*`; o Theme Studio escreve `data-glass` no
`<html>` e todas as superfícies transparentes usam `.glass` — header sticky, cartões
flutuantes do hero, painel do Theme Studio (`GlassPanel variant="liquid"`), botões
`Button/IconButton variant="glass"` e o material card do Glass Lab. Em dark, o override do
Liquid usa o seletor composto `[data-theme="dark"][data-glass="liquid"] .glass` (ambos os
atributos vivem no mesmo `<html>`).

**Distorção real (dois caminhos, mesma receita Standard):**

1. **CSS `Liquid` = preset Standard** — `LiquidOpticsDefs` (montado em `App.tsx`) renderiza
   `<filter id="sg-liquid">` espelhando o `GlassFilter` do `@nkzw/liquid-glass`: mapa de
   deslocamento Standard (`src/lib/liquidGlassStandardMap.ts`), máscara de borda radial,
   três `feDisplacementMap` (R/G/B com escalas `-84`, `-84×(1−0,12)`, `-84×(1−0,24)` para
   `aberrationIntensity = 2.4`) e blur de aberração. Os parâmetros vivem em
   `LIQUID_GLASS_STANDARD` (`mode: "standard"`, `displacementScale: 84`,
   `blurAmount: 0.1875`, `saturation: 145`, `aberrationIntensity: 2.4`, `elasticity: 0.2`);
   o blur efetivo é `4 + blurAmount × 32 = 10 px`. `supportsBackdropRefraction()` deteta o
   suporte antes de ligar `data-refract="on"`.
   Em Chromium, tal como no `@nkzw/liquid-glass`, o filtro SVG **não** vai dentro de
   `backdrop-filter`: o elemento `.glass` fica com `backdrop-filter: none` e
   `isolation: isolate`, e uma camada `::before` absoluta (`inset: 0`, `z-index: -1`,
   `border-radius: inherit`) recebe `backdrop-filter: blur(10px) saturate(145%)` e
   `filter: url(#sg-liquid)`. É esta separação que distorce realmente o fundo (borda +
   aberração cromática) em vez de apenas aplicar blur. Nos restantes motores fica o
   fallback `blur(10px) saturate(145%)` diretamente no `.glass`. Como a camada é absoluta,
   o elemento `.glass` tem de ser posicionado (`relative`/`absolute`); os seletores do
   override têm de ser compostos (`[data-refract="on"][data-glass="liquid"] .glass`), pois
   `data-refract` e `data-glass` vivem ambos no mesmo `<html>`.
2. **Componente `RefractiveGlass` / `RefractiveButton`** (`src/components/ui/RefractiveGlass.tsx`)
   — wrapper de `@nkzw/liquid-glass` com lente de borda + aberração cromática; os defaults
   dos dois componentes são `LIQUID_GLASS_STANDARD`, pelo que os botões em modo Standard e o
   material Liquid da plataforma são a mesma receita. O **Refraction lab** usa os 4 botões
   para comparar `standard`, `polar` (displacement 136, blur 0.14) e `prominent`
   (displacement 148, blur 0.18). O wrapper interno posiciona os filhos com
   `position:absolute` + `translate(-50%,-50%)`; para centrar, usar
   `style={{ position: "absolute", left: "50%", top: "50%", width: 0, height: 0 }}`.
   O `RefractiveButton` usa um clone invisível (`aria-hidden`) para o `<button>` nativo
   ter o tamanho da pílula e o focus ring seguir a forma.

> **Armadilha do Chromium (resolvida):** um wrapper com `position: relative; z-index: 10`
> à volta do conteúdo cria um stacking context que impede os descendentes de amostrar o
> fundo que está atrás (o `backdrop-filter` fica sem efeito visível). No Glass Lab, o
> artwork SVG está por baixo e o conteúdo é apenas `relative` (sem `z-index`), pelo que
> `frost`, `liquid`, `mica` e os botões refrativos funcionam. Ao compor novas secções com
> vidro, nunca colocar `z-*`/`isolate`/`opacity`/`transform` num antepassado entre o vidro
> e o fundo.

**Mica nativo (opcional, não ativado):** o Tauri 2 suporta `windowEffects` (Windows:
`mica`, `blur`, `acrylic`, `tabbed`; macOS 26: `liquidGlassRegular` / `liquidGlassClear`),
mas exige janela transparente (`transparent: true`) e tratamento de chrome por plataforma.
Ficou fora do template para manter a janela opaca e previsível em desktop, mobile e web;
para ativar, adicionar em `src-tauri/tauri.conf.json`:

```jsonc
// janela
"transparent": true,
"windowEffects": { "effects": ["mica"], "state": "followsWindowActiveState" }
// macOS 26+: usar "liquidGlassRegular" com fallback via "underWindowBackground"
```

e remover os fundos opacos do `html`/`body` ou expor o material nativo como `data-glass="native"`.

---

## 3. Contrato de conteúdo relevante para o tema

- Personas canónicas: **Marina Silva (MS)** — owner; **Ana Martins (AM)** — contacto.
- Dark: bolha recebida `#231B20` com stroke `#352930` (light: `#FFF` / `#EFE5DF`);
  bolha enviada light `#1C1518` com texto `#FBF7F4`; dark gradiente `#4A1F2E → #2C1922`
  com stroke `#FF8FA3` a 24% (mockups Penpot).
- Texto e ícones diretamente sobre Aurora são sempre `#2B0F18`; raio 22 no composer/reply.
- Reply / Edit acima do composer: `ReplyHeader` mantém a receita Aurora em camadas
  (`.aurora-pattern` 9 stops + 4 véus + rims → `.aurora-glass`), mas o cartão de vidro
  `.reply-quote` por trás de “Replying / Editing” é preenchido com a cor do canvas
  (`--surface-canvas`: creme `#FBF7F4` no light, `#171214` no dark) em vez de vidro
  transparente, com `--glass-bg-image: none`, tinta `--text-primary`/`--text-secondary`
  e raio 16; o badge/dismiss sobre Aurora mantém `#2B0F18`.
  O header e o composer vivem num único `.composer-sheet` (raio 22,
  `overflow-hidden`, borda e sombra próprias) dentro do `.focus-gradient`: o
  outline gradiente e o glow de escrita abrangem reply/edit + composer. O header tem
  100 px (raio 22 topo, cantos inferiores direitos) revelado num slot animado de 80 px
  com `overflow-hidden` (`h-20`), pelo que a superfície flui sem costura nem cantos
  visíveis sobre o composer. O modo Edit reutiliza o header com ícone Pencil, label
  “Editing message” e a mensagem original citada; a edição acontece na própria textarea
  (pré-preenchida, botão Save), nunca inline na bolha. Entrada/saída animadas com
  `AnimatePresence` (`height` 0↔80, `y` + `opacity`, 260 ms; fade sem altura/deslocamento
  com `prefers-reduced-motion`).
- Alvo de edição: `.message-frame[data-editing="true"]::after` desenha um anel berry
  de 2.5 px com `inset: -4px` e halo suave, explícito em ambos os temas (fade 100 ms;
  120 ms em reduced motion).
- Agrupamento: mensagens seguidas da mesma pessoa só agrupam se o intervalo local for
  ≤ 5 min; acima disso há apenas maior separação vertical (`pt-7`, sem separador de hora),
  e o meta/timestamp é mostrado em ambos os lados do corte.
- Painel lateral de mensagem (`MessageInspectorDrawer`): mesmo padrão do
  `ContactDrawer` (direita, `bg-panel`, backdrop, mutuamente exclusivo com contacto,
  pesquisa e pins); dois modos — *Detalhes* (enviada, editada, reações, leitura) e
  *Histórico de edições* (clique em “Edited” no meta). Mostra apenas eventos guardados
  localmente, sem inventar autores nem horas de recibos ausentes. Timestamps em Geist Mono.
- Detalhes de grupo/comunidade (`ContactDrawer`): cabeçalho com avatar, título,
  meta, descrição e fecho (X) com tooltip; o cartão da comunidade no modo grupo é
  compacto (mosaico, nome, contagem e chevron, sem a descrição da comunidade).
  A vista (grupo/comunidade) faz fade por baixo de um **voo de identidade**
  (`GroupMorphHero`): o avatar e o título do grupo viajam por cima, sem
  desaparecer, entre o cabeçalho (avatar 56 px sem badge, título 17 px) e a linha
  da comunidade (avatar 32 px com badge, título 12.5 px), em 380 ms
  `cubic-bezier(0.16, 1, 0.3, 1)`. Abrir a comunidade, voltar ao grupo e escolher
  qualquer grupo da lista usam o mesmo voo; origem/destino são medidos no DOM
  (`data-hero-avatar`, `data-hero-title`, `data-hero-row`), a identidade real fica
  `invisible` enquanto o hero está por cima e o conteúdo da nova vista entra
  140 ms depois (220 ms) para não competir com o voo. A linha ativa é trazida
  para a área visível por scroll antes de medir o destino. Sem destino (ex.: tab
  Ficheiros) ou com a origem fora da área visível, cai para o fade simples. O
  `ContactDrawer` recebe a conversa urgente de `ConversationView` (não a
  `displayedConversation` adiada) para o cabeçalho do grupo escolhido existir no
  primeiro frame. As tabs Info/Ficheiros
  usam um painel único controlado (`role="tabpanel"` com `aria-controls` nos
  triggers) para ter saída (100 ms) e entrada (280 ms), em vez do `TabsContent`
  que desmonta de imediato. O rodapé de ações é fixo (fora da zona scrollável):
  «Arquivar conversa» no modo grupo/pessoa e «Voltar ao grupo» no modo
  comunidade. Comunicados usam o megafone só com tooltip (`CommunityAnnounceIcon`,
  partilhado com o painel do sidebar); «Marcar todos como lidos» é um `CheckCheck`
  com tooltip no cabeçalho da lista. Em reduced motion: drawer com fade curto em
  vez de mola/`x`, sem voo de identidade, e as vistas/tabs apenas com fade de 0.01 s.
- Popover do `MessageToolbar`: `Popover.Content` anima com `.overlay-popover`
  (`popover-in` 180 ms / `popover-out` 130 ms, opacity + scale + translate por `data-side`) para
  o Radix Presence esperar a saída; em reduced motion a duração global fica em 0.01 ms.
- Tray de anexos (clipe do composer): `Dropdown` da plataforma **não-modal** (`modal={false}`,
  como o popover de emojis: um clique fora — Emoji, microfone, Enviar, mensagem — fecha o menu e
  executa a ação na mesma interação) — `DropdownTrigger asChild` no `IconButton` do clipe,
  `DropdownContent` (`.overlay-popover` + `.attach-tray`, `side="top"`, `sideOffset={10}`,
  `collisionPadding={12}`, 340 px, `max-w-[calc(100vw-24px)]`, raio 20, `p-1.5`) e 6
  `DropdownItem` reais (ícone 16 px `text-ink-secondary`, título 13 px medium, `description`
  11 px `text-ink-secondary`: `chat.photosMeta` no ativo e `chat.comingSoon` nos desativados)
  numa grelha 2×3 `grid-cols-2 gap-1.5` — sem cabeçalho nem rodapé, sem cartões bespoke, sem
  tile, sem vidro/glaze, sem tingimento berry nem hover glow; o realce é o do sistema
  (`data-[highlighted]:bg-inset`). Os itens “em breve” usam `disabled` do `DropdownItem`:
  `pointer-events-none` (sem realce nem hover, saltados no teclado) e **cores AA em vez de
  opacidade no item** — título e descrição `text-ink-secondary` (5.13:1 claro / 9.39:1 escuro)
  e ícone `text-ink-muted` (3.86:1 claro / 4.72:1 escuro, decorativo); o `onSelect` de
  *Fotos & ficheiros* fecha o menu e abre o `input[type=file]` escondido (clique ou Enter).
  Itens: Fotos & ficheiros, Câmara, Documento, Localização, Sondagem e Cartão de contacto;
  nota de voz fica fora (o composer já tem o botão dedicado de microfone). Só os itens do tray
  recebem `gap-2 px-2` para o rótulo PT mais longo caber em 340 px. Cada item vive num wrapper
  `.attach-option` com `--i` e entra em cascata row-major (`attach-option-in` 280 ms
  `cubic-bezier(0.16, 1, 0.3, 1)`, stagger 32 ms + 20 ms de arranque → cascata completa em
  ~460 ms, opacity + blur 4 px + `translate` 6 px + `scale` 0.97, fill both); na saída os itens
  desvanecem em 100 ms sem atrasar o unmount. `prefers-reduced-motion` no bloco do tray remove
  animação, blur, translate e scale (tudo visível de imediato). `mediaGate()` continua no
  `onOpenChange` (sem capability `media`, só toast). O tooltip do clipe (`ui/Tooltip`, portaled
  em `z-[100]`) fica acima do menu aberto (`DropdownContent` em `z-[95]`), como qualquer
  tooltip sobre popovers/menus.
- Dropdown partilhado (`ui/Dropdown`): o item (`DropdownItem`/`RadioItem`/`CheckboxItem`, com
  `group`) deixou de usar `data-[disabled]:opacity-45` — desativado fica `pointer-events-none`
  e muda por tokens: título/descrição `text-ink-secondary` e ícone `text-ink-muted`. A
  `description` passa a `text-ink-secondary` por omissão (5.13:1 claro / 9.39:1 escuro) e sobe a
  `text-ink` em `data-highlighted` (15.22:1 / 17.19:1 sobre `bg-inset`) para passar AA também
  na linha realçada; o lockup mantém 13 px/500 + ícone 16 px + descrição 11 px e os menus sem
  descrição (ex.: som das Notificações) ficam iguais. O contentor (`.dropdown-popover`,
  partilhado com o `ContextMenu`) limita a altura a
  `--radix-*-menu-content-available-height` com scroll vertical interno: listas longas
  mostram os itens que cabem no ecrã e fazem scroll do resto, sem sair do viewport.
- Superfície escura opt-in (`surface="sidebar"`): `DropdownContent`/`DropdownItem`/`DropdownLabel`/
  `DropdownSeparator`/`DropdownItemShell` usam `bg-sidebar`, `border-sidebar-line`,
  `text-sidebar-ink*` e highlight `bg-sidebar-raised` — nos dois temas a mesma superfície
  ameixa da sidebar (no claro `#1A1418`), usada pelos menus de comunidades e pelo
  `PersonChatSwitcher`. O painel de comunidades do sidebar usa `.sidebar-popover` +
  `.dropdown-popover` (wrapper com `drop-shadow` de `--shadow-float-drop`, sem
  `shadow-float` no content), `max-height: min(520px, available)`, clip-path/cascata
  de 240/150 ms e reduced motion. A seleção das linhas dos painéis de chats
  (comunidades e `PersonChatSwitcher`) replica a linha ativa da sidebar (pill
  `bg-sidebar-raised` + realce interior + barra Aurora berry à esquerda + título
  `text-rose`), sem check; trocar de chat mantém o painel/menu aberto.
  `--color-sidebar-line` mapeia `--sidebar-border`.
- Popover de emojis do composer: tablist manual igual à do Schedule (324 px,
  igual nos dois separadores) por cima da grelha — troca Emoji<->Stickers com
  altura medida animada (280 ms expo-out) e crossfade scale/blur, como
  sugestões<->calendário; *Emoji* ativo (`bg-panel`, `aria-selected`) com
  pesquisa, rail de categorias (transição snappy de 130 ms) e grelha do catálogo
  Unicode completo;
  *Stickers* ativo (biblioteca local, pesquisa + recentes). Sem separador GIF.
- Nunca usar dados da referência (“Alex Ferreira”, 4 accounts connected, etc.).

Mais detalhes de comportamento e inventário em [`COMPONENTS.md`](./COMPONENTS.md).
