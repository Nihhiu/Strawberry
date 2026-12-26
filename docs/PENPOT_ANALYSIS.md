# Análise do ficheiro Penpot

Fonte: projeto **Strawberry**, ficheiro **“Strawberry — Brand OS & App”**
(`id d7d3fe31-df8c-8014-8009-1f991695adf8`, `revn 819`), servido em `http://localhost:9001`.
Features ativas: design tokens v1, styles v2, components v2, variants v1, layout grid.

## 1. Método

O MCP do Penpot não tinha nenhum plugin/instância ligado (“No Penpot plugin instances are
currently connected”), por isso a extração foi feita pela API RPC do próprio Penpot:

1. Sessão autenticada no browser (`localhost:9001`, utilizador Gabriel) → `POST /api/rpc/command/get-file`
   com `{"id": "<file-id>"}` devolveu ~10,7 MB em Transit+JSON.
2. O payload foi descodificado com `transit-js` (keywords, UUIDs, tagged values) para um JSON
   plano (`file-decoded.json`), a partir do qual foram agregados shapes, textos, tokens e
   componentes. Os scripts auxiliares ficaram fora do repositório, em
   `C:\Users\Gabriel\AppData\Local\Temp\opencode\penpot\`.

Os valores exatos extraídos (cores, tipografia, raios, shadows, Aurora, plataformas, contratos)
estão aplicados em `src/index.css` e documentados em [`THEME.md`](THEME.md).

## 2. Páginas e boards

| Página | Conteúdo |
| --- | --- |
| `01 · Brand Identity` | Brand board 1600×5800 (`c9737470-…-1f9e6404912d`) + **Primary Actions — Strawberry Aurora** 1600×1500. Hero/app icon, CTA “Meet Strawberry”, 01 The Idea (3 pilares), 02 Logo (lockup, app icon, monochrome, wordmark), 03 Colour (neutros, Brand spectrum, Semantic states, On dark surfaces), 04 Typography (Instrument Serif, Geist, Geist Mono, type scale), 05 Components (Button DEFAULT/HOVER/PRESSED/FOCUS/DISABLED, Secondary, AI action, Destructive), bordas, chips de princípios. Também `Panel / Anatomy`, `Card / Primary action`, `Card / Navigation`, `Button / Meet Strawberry`, `Button / Ask Strawberry`, `Button / New message`, keycaps `⌘N`/`⌘↵`, `Voice / Card`. |
| `02 · App Mockup Idea 1 — Traditional` | 24 boards, 7 122 objetos, todos 1440×900 exceto os boards de spec/anatomy. Inbox Light e Dark em 5 variantes: **Kitchen Sink**, **Traditional**, **Email**, **Typing**, **Reply**. Exemplos: `Typing & reply example`, `Messages, replies & edits example`, `Schedule & attachments example`, `Contact info drawer example`. Specs: `States & Content Contract` (1520×1420), `Design Tokens / Core`, `Naming & Grouping`, `Variants Matrix`, `Anatomy / Sidebar Variants` (1120×2300). Guias: `Sidebar` (1040×1960), `Components / Sidebar — Guide`, `Account Card`, `Tab`, `Components / Primitives — Guide`. |

## 3. Componentes Penpot nativos

Só existem **3 conjuntos de componentes** (13 entradas em `data.components`, incluindo um
`Light` apagado):

| Conjunto | Variantes | Notas |
| --- | --- | --- |
| **Sidebar** | Type `Email` / `Traditional` / `Kitchen Sink` × Theme `Light` / `Dark` = 6 | 288×900; instanciada em 10 boards do inbox |
| **Account Card** | Theme `Light` / `Dark` = 2 | 248×56: avatar, iniciais, nome, meta, settings |
| **Tab** | State `Active` / `Default` × Size `Sm` / `Md` = 4 | 68 / 84 px de largura; filtros `All · 6`, `Unread · 3`, `Scheduled · 2` |

Todo o resto — botões, composer, bolhas, nav items, opções de anexo, etc. — são **frames/grupos
com convenção de nomes por camada** (`Button / …`, `Bubble / …`, `Nav / …`, `Option / …`).
Isso explica a lista de generalização em [`COMPONENTS.md`](COMPONENTS.md): o design é rico, mas
os componentes reais ainda têm de ser promovidos no código (e, se desejado, no Penpot).

## 4. Tokens e decisões de design

- **Neutros:** light `canvas #FBF7F4`, `panel #FFFFFF`, `inset #F2EBE6`, `ink #1C1518`; dark
  `canvas #171214`, `panel #231B20`, `inset #191317`, `ink #FBF7F4`; sidebar sempre escura
  (`#1A1418` light / `#110C0F` dark, raised `#2A1F24`).
- **Marca:** Berry `#FF2D55`; escala `#FF5A86 → #FF7C9F → #FFC7DB → #FFF2EF → #FFE0D2 → #FFB1A3`;
  texto sobre acento `#2B0F18`.
- **Aurora:** gradiente de 9 stops (`#FF2D55 → #FF3A66 → #FF5A86 → #FF8FB2 → #FFC7DB → #FFF2EF →
  #FFA9C9 → #FF7C9F → #FFE3DA`), 4 véus desfocados, rim glass 72% branco, keyline `#7A1330` a 14%,
  specular no topo e 3 bloom shadows.
- **Estados semânticos (light → dark):** success `#0E9F6E → #4ADE9B`, warning `#D98A1C → #F7C65B`,
  error `#D7264C → #FF8FA3`, info `#3E6FD8 → #A5B4FF`, com fundos suaves.
- **Tipografia:** Instrument Serif 400 (+itálico) para display; Geist para UI; Geist Mono para
  labels/metadados. Type scale 12 → 94 px. Nota: o mockup Penpot tinha eyebrows
  uppercase com tracking largo, mas a app proíbe esse estilo (ver THEME.md).
- **Raios:** 6, 10, 12, 16, 18, 22, 28, 999; botão 14. Espaçamentos base 4/8; mensagens gap 4;
  padding de conversa 28; composer 24.
- **Foco:** borda `#FF5A86` 1.6 px + glow.
- **Plataformas:** WhatsApp `#25D366`, Telegram `#2AABEE`, Slack `#E01E5A`, Instagram `#E1306C`,
  Signal `#3A76F0`, Email `#E8A33D`.
- **Vidro:** o ficheiro tem um cartão `Voice / Card` e panéis “glass”; a receita prática usada no
  app são três materiais CSS (`frost`, `mica`, `liquid`) + `@nkzw/liquid-glass` para refração.

## 5. Contratos de conteúdo e layout

- **Personas canónicas:** Marina Silva (`MS`, owner) e Ana Martins (`AM`, WhatsApp · online).
  Nunca reutilizar dados da referência (ex.: “Alex Ferreira”).
- **Layouts:** Email = 3 colunas `288 + 376 + 776`; Traditional e Kitchen Sink = 2 colunas
  `288 + 1152`. `Inbox list` só existe em Email. Mobile: sidebar colapsa, conversa a 100%.
- **Tema:** Light/Dark partilham tokens; a sidebar é sempre escura em ambos. Não duplicar
  componentes por tema.
- **Mensagens:** agrupadas por remetente, sem avatar repetido, gap 4 px, raio 18 com canto 6,
  um único meta/timestamp por grupo; estados Sending / Delivered / Edited / Error.
- **Composer:** `Send` só ativo (Aurora) com draft; `Enter` envia, `Shift+Enter` nova linha.
- **IA:** “AI draft” e “AI draft ready · Tab to insert” sempre rotulados, editáveis, nunca enviados
  automaticamente; “Strawberry Intelligence · On · suggestions only”.
- **Agendamento:** `Scheduled strip` acima do composer com hora, preview, `Edit` / `Send now`.
- **Anexos:** chip removível acima do input; nada é enviado antes de `Send`; tray com Photos &
  files, Document, Voice note, Contact card e Recent.
- **Reply:** header no mesmo sheet do composer, com a receita Aurora em camadas do
  Primary Button (padrão + 4 véus + vidro), cantos inferiores direitos, raio 22, citação
  da última mensagem, X para descartar; o outline/glow envolve reply/edit + composer.
- **Catch-up:** faixa de resumo IA no topo da conversa, dispensável.
- **Contagens canónicas:** Kitchen Sink 12/3/6; Traditional 6/3/2.

## 6. Lacunas face ao produto

O mockup cobre muito bem o inbox, mas **não desenha** vários controlos essenciais que a
aplicação real vai precisar. Estes estão marcados como `⬜` em [`COMPONENTS.md`](COMPONENTS.md):

- **Calendário / DatePicker / TimePicker** — o Penpot só tem ícone de calendário, `Next send card`
  (“Today, 20:00 · Ana Martins”), `Scheduled strip` e `Edit time`; no app existe agora
  `ui/Calendar` + `SchedulePopover` (agendamento real com texto inteligente e hora).
- **Select / DropdownMenu** — não há controlo nativo; só o `Panel / Attachment tray` com
  opções empilhadas, que sugere um menu.
- **Popover** — inferido de painéis ancorados (agendamento, tooltips).
- **Dialog / Modal / AlertDialog** — nenhum modal explícito no ficheiro; necessário para
  preferências, confirmações destrutivas e previews.
- **Drawer / Sheet** — desenhado apenas como `Contact info drawer example`; falta o primitivo e o
  comportamento mobile.
- **Tooltip** — `Tooltip / Reply` generalizado em `src/components/ui/Tooltip.tsx` (Radix, cream/ink
  do Penpot); `TooltipProvider` montado no `App`. `MessageToolbar` combina-o com o Popover.
  `Button`, `IconButton` e `Switch` aceitam `tooltip`/`tooltipSide`/`tooltipAlign`/`tooltipDelayDuration`.
- **Loading** — há `Typing / …` e `Sending`, mas não spinner/skeleton/progress bar.
- **EmptyState** — não desenhado (sem conversas, sem resultados, arquivo vazio).
- **Formulários** — sem Checkbox, Radio, Slider, FormField/Label/Helper.
- **Toast** — não desenhado; foi integrado com Sonner e tokens do tema.
- **CommandPalette / ShortcutsSheet** — as keybinds `⌘K`, `⌘N`, `⌘↵`, `Tab` aparecem, mas não há
  palette nem folha de atalhos.

## 7. Relação com o repositório

- Tokens e tema → `src/index.css`, [`THEME.md`](THEME.md).
- Inventário de componentes e prioridades → [`COMPONENTS.md`](COMPONENTS.md).
- Primitivos já implementados → `src/components/ui/`.
- Reconstrução viva do board `Inbox — Kitchen Sink` → `src/components/showcase/InboxPreview.tsx`
  (sidebar escura, conversa com Ana Martins, catch-up, composer com AI draft, envio, scheduled
  strip e anexos).
