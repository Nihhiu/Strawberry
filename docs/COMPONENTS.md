# Componentes a generalizar para toda a aplicação

Análise do ficheiro Penpot **“Strawberry — Brand OS & App”** (página 02 — *App Mockup Idea 1 —
Traditional*, 24 boards, 7 122 objetos; página 01 — *Brand Identity* + *Primary Actions*).
Objetivo: transformar os ecrãs “Inbox” num sistema de componentes reutilizável, com
variantes e estados consistentes em Light/Dark e com qualquer cor de marca.

> **Conclusão principal:** apesar do mockup ser muito rico, só existem **3 conjuntos de
> componentes Penpot nativos**: `Sidebar` (6 variantes), `Account Card` (2) e `Tab` (4).
> Todo o resto são frames/grupos com nomes de camada (“Button / …”, “Bubble / …”,
> “Nav / …”, “Option / …”, etc.). A lista abaixo é o inventário a promover a componentes
> reais, agrupado por família, com prioridade, evidência no Penpot e estado neste repo.
>
> Legenda de estado: **✅ implementado** (neste repo, em `src/components/ui`), **🧩 demo**
> (existe no ecrã de showcase mas ainda não é primitivo isolado), **⬜ a criar**.

---

## 1. Resumo executivo por prioridade

| Prioridade | Componentes | Porquê |
| --- | --- | --- |
| **P0 — MVP do inbox** | Button, IconButton, Input/SearchField, Composer, Switch, Tabs/FilterTab, Badge/CountPill, Avatar, Keycap, MessageBubble, MessageMeta, MessageGroup, DateDivider, CatchUpStrip, ReplyHeader, ScheduledStrip, FileChip, Sidebar, AccountCard, ConversationHeader, ConversationRow, Dropdown/Menu, Tooltip, Toast, Drawer/Sheet, EmptyState, Spinner/Skeleton | Aparecem em quase todos os boards; sem eles não há inbox navegável nem estados de envio/IA. |
| **P1 — aplicação completa** | Select, Popover, Dialog/Modal, CommandPalette (⌘K), AttachmentTray, ContactInfoDrawer, MessageToolbar, Calendar/DatePicker, Checkbox, Radio, Slider, Progress, VoiceRecorder, EmojiPicker, Credential/PlatformIcon, Banner/Alert, AvatarGroup, SegmentedControl | Necessários para pesquisa, agendamento, definições, anexos e gestão de contas. Alguns são sugeridos pelo mockup (⌘K, “Next send”, “Preferences”, “Edit time”), outros são lacunas claras. |
| **P2 — polimento** | VirtualizedList, RichTextComposer, LinkPreview, CodeBlock/TokenTable, DataTable, FilePreview/AttachmentViewer, ShortcutsSheet, ThemePicker (já existe como Theme Studio), ContextMenu, Tooltip avançado, DragAndDropOverlay | Escala, acessibilidade e power-user; podem esperar. |

> **Onboarding de primeiro arranque:** ✅ implementado em `src/components/onboarding/Onboarding.tsx`
> (3 passos + live preview, `src/lib/profile.ts`, `src/lib/i18n.ts`) e reeditável em Settings
> («Rever boas-vindas»). Os controlos partilhados vivem em `src/components/preferences/`.

---

## 2. Inventário detalhado

### 2.1 Ações & botões

| Componente | Variantes / estados observados | Evidência no Penpot | Estado |
| --- | --- | --- | --- |
| **Button** (primary) | Strawberry Aurora, 9 stops + 4 véus + rims + bloom; estados DEFAULT / HOVER / PRESSED / FOCUS / DISABLED; alturas 44 (base), 56 (side/nav), 80 (hero); raio 14 (base) / 22 (hero); label 14/600; ícone 16; keycap ink | `Primary Actions — Strawberry Aurora`, `Button / Meet Strawberry`, `Button / Ask Strawberry`, `Button / New message`, secção 05 de Brand Identity, `Send button` (18×), `New message` (13×) | ✅ `Button` (`primary`, `secondary`, `ghost`, `destructive`, `glass`; tamanhos `sm/md/lg/hero/icon/icon-sm`) |
| **Button** (secundário) | “Cancel”, “Open full profile”, “Send now” (chip de texto), “Preferences” | Brand board `Button Secondary`; `Contact info drawer example`; `Schedule & attachments example` | ✅ variantes `secondary`, `ghost`; “Send now” 🧩 |
| **Button** (AI action) | Texto `#D7264C`/`#C92A4A` + ícone Sparkles; “AI draft”; também em chip com keycap “Tab” | Brand board `AI action`; `AI draft` (18×); `AI ghost suggestion`; `States & Content Contract` | ⬜ fora de âmbito por agora (AI draft removido da UI) |
| **Button** (destrutivo) | “Delete” `#C92A4A`; “Block or report Ana”; “Not delivered · Retry” | Brand board `Destructive`; `Contact info drawer example` | ✅ `variant="destructive"`; “Block or report” 🧩 |
| **IconButton** | Ações de header (`search`, `phone`, `video`, `info`), composer (`Attach`, `Emoji`, `Voice`), `Profile / Settings`, `Dismiss`, `Close` | `Header action / *` (16× cada), `Action / smile`, `Action / more`, `Action / reply`, `Action / edit`, `Action / forward`, `Action / Mute`, `Action / Call`, `Action / Video`, `Profile / Settings` (13×) | ✅ `IconButton` (`ghost`, `panel`, `glass`, `inverse`) |
| **Icon** | Biblioteca Lucide-like: inbox, archive, clock, calendar, search, users, settings, sparkles, plus, send, paperclip, mic, lock, bell, panel-left, chevronRight, sliders | Nomes de camada `Icon / *`, `Icon · *`, `sparkles`, `Plus`, `Clock`, `Arrow`, `Bell`, `Lock` | ✅ via `lucide-react` |
| **Keycap / Key** | `⌘N`, `N`, `⌘K`, `⌘↵`, `Enter ↵`, `Shift`, `Enter`, `⌘ K`; variantes ink (sobre Aurora/branco), soft/outline (em light) | `Keycap ⌘N`, `Keycap ⌘↵`, `Key / Enter 1|2`, `Key / Shift`, `Cmd K key`, `Keybind / ⌘ N`, `Key hints` (18×) | ✅ `Keycap` (`ink`, `soft`, `outline`, `inverse`) |
| **Link / text action** | “Edit”, “Send now”, “Open full profile”, “Retry” | `Scheduled strip` no board `Schedule & attachments example`; drawer; estados de erro | 🧩 |
| **Floating action / CTA** | “Meet Strawberry”, “Ask Strawberry”, “New message” com keycap | Página 01 e 02 | ✅ `Button` + tamanhos `hero`/`md`; composições 🧩 |

### 2.2 Inputs & controlos

| Componente | Variantes / estados | Evidência | Estado |
| --- | --- | --- | --- |
| **Input / SearchField** | 248 px com ícone de lupa + keycap `⌘K`/`⌘ K`; placeholder “Search people…” / “Search people or messages”; foco com anel gradiente Aurora animado (`focus-ring-in`) + glow exterior ao escrever (`useTypingGlow`); versão sobre sidebar escura | `Search / Field`, `Search bar`, `Search / Keycap`, `Search icon` (9×) | ✅ `Input` (com `leading`, `trailing`, `inputSize`, `.focus-gradient`) |
| **Textarea / Composer** | Raio 22, borda `border/soft`, foco com anel gradiente animado + glow ao escrever, placeholder “Message Ana on WhatsApp…”, draft real, cursor, toolbar (anexo / voz / Schedule / Send), estado Reply e Edit com `ReplyHeader` no mesmo sheet/outline | `Composer` (18×), `Typing / Composer`, `Reply / Composer`, `Input hit area`, `Draft text`, `Cursor` (5×) | 🧩 composição no `InboxPreview` (textarea controlada + `.focus-gradient` + sheet partilhado com `ReplyHeader` + envio/reply/edit) — extrair para `Composer` |
| **Switch / Toggle** | Ligado/desligado; knob; “Focus mode”, “Mute notifications”; `Toggle` no drawer | `Toggle`, `Knob` (fundo de `Contact info drawer example`); `Account Card`/sidebars (estado IA) | ✅ `Switch` (Radix; `tooltip`, `tooltipSide`, `tooltipAlign`, `tooltipDelayDuration` opcionais) |
| **Tabs / FilterTab** | Conjunto nativo `Tab`: State (Active/Default) × Size (Sm 68 / Md 84); filtros All · 6 / Unread · 3 / Scheduled · 2; variantes de sidebar | `Tab` (4 variantes), `Tab / All · 6`, `Tab / Unread · 3`, `Tab / Scheduled · 2`, `Tab / Scheduled · 2`; `Tabs` na sidebar Traditional | ✅ `Tabs` (Radix, pill); filtro de inbox 🧩 |
| **Search field (inbox list)** | Campo da coluna Inbox list / filtros `Filter / Priority`, `Filter / Unread`, `Filter / Scheduled`, `Filter / All` | Boards `Inbox - Light (Email)` / `(Traditional)` | ⬜ variante `FilterChip` |
| **Select / Dropdown** | Não existe como controlo nativo; o menu de anexos é um painel de opções; “tabs”/menus implícitos em filtros | `Panel / Attachment tray`, `Option / Photos & files`, `Option / Document`, `Option / Voice note`, `Option / Contact card` | ✅ `Dropdown` (Radix `DropdownMenu`; trigger, items, radio/checkbox, label, separador) |
| **Calendar / DatePicker / TimePicker** | Não desenhado; há `Icon / calendar`, `Next send card` (“Today, 20:00 · Ana Martins”), `Scheduled strip` (“Today, 17:30”, Edit), `Edit time` | `Sidebar` kitchen sink (`Card / Next send`), `Schedule & attachments example`, `Contact info drawer example` | ⬜ P1 — usar `react-day-picker` (ou Radix Popover + calendário) |
| **Checkbox / Radio** | Não aparecem no mockup; necessários para preferências, privacidade, seleção de contas | Lacuna | ⬜ P1 (Radix Checkbox/RadioGroup) |
| **Slider** | Não aparece; útil para volume, brilho de glass, etc. | Lacuna | ⬜ P2 (Radix Slider) |
| **SegmentedControl** | Usado neste tema (Light/Dark/System), não no Penpot | — | ✅ composição no Theme Studio; extrair ⬜ |
| **FormField / Label / Helper** | Labels de secção e hints existem visualmente; sem componente | `Input hit area`, labels de tokens | ⬜ P1 |

### 2.3 Navegação & shell

| Componente | Variantes / estados | Evidência | Estado |
| --- | --- | --- | --- |
| **Sidebar** | **Componente nativo**: Type (Email · Traditional · Kitchen Sink) × Theme (Light · Dark) = 6 variantes, 288×900; instâncias em 10 boards (Inbox ×6, Typing ×2, Reply ×2) | `Sidebar` (1040×1960), `Components / Sidebar — Guide`, `Anatomy / Sidebar Variants` | 🧩 reconstruída no `InboxPreview`; extrair como componente paramétrico ⬜ |
| **Brand / Logo** | Berry Bubble (bolha de fala com sementes) + palavra `strawberry` em Instrument Serif; tagline `UNIFIED INBOX`; variantes app icon / monochrome / wordmark | Página 01 secção 02; `Brand / Logo` (25×), `Brand / Berry Bubble` (12×), `Berry Bubble` (37×) | ✅ `BrandMark` + wordmark; favicon/ícones Tauri gerados |
| **WorkspaceSwitch** | “strawberry · trocar workspace” (chevron) | `Workspace switch` (13×) | ⬜ |
| **NewMessageButton** | CTA Aurora + keycap `N`/`⌘N` (248 px) | `New message` (13×), `CTA / New message` | 🧩 no `InboxPreview` |
| **NavItem** | Inbox / Priority / Scheduled / Archive / People / AI / All messages; ativo com `bg-sidebar-raised` + count pill Aurora; ícone + label + count | `Nav / Inbox`, `Nav / Priority`, `Nav / Scheduled`, `Nav / Archive`, `Nav / AI`, `Active bar` (22×), `Count` (13×) | 🧩 preferir `NavItem` reutilizável ⬜ |
| **PlatformRow / PlatformList** | All messages (dot gradiente) + WhatsApp 2 · Telegram 1 · Slack 4 · Instagram 1 · Email 2 · Signal 2; dot colorido | Sidebars (blocos “PLATFORMS”), `Platform / * dot` | 🧩 no `InboxPreview` + tokens de plataforma ✅ |
| **ConversationRow / ChatRow** | Avatar + iniciais + dot de plataforma + nome + preview + hora + unread badge; ativo e não-lido | `Chat row / Ana Martins`, `Chat row / Design Team`, `Chat row / Sofia Ribeiro`, … (9×), `Inbox list` (9×), `Row divider` (54×) | ⬜ |
| **RecentItem / RecentList** | Avatar + badge de plataforma + nome + preview + hora + unread; agrupado `TODAY`/`YESTERDAY`; barra ativa | `Recent / Ana Martins` (6×), `Recent / *` (Kitchen Sink) | ⬜ |
| **NextSendCard** | “NEXT SEND” eyebrow, “Today, 20:00 · Ana Martins”, “Final files · v2”, relógio | `Card / Next send` (6×), `Next send / Clock disc` | ⬜ |
| **IntelligenceStatus** | Ícone Sparkles em bloco, “Strawberry Intelligence”, “On · suggestions only”, dot verde | `Intelligence status` (13×) | 🧩 no `InboxPreview` e Components |
| **AccountCard** | **Componente nativo**: Theme (Light · Dark) ×2; 248×56; Avatar · Initials · Name · Meta · Icon / settings | `Account Card` (608×120), `Avatar · Initials · Name · Meta · Icon / settings` | ✅ `Avatar` + `IconButton`; extrair `AccountCard` ⬜ |
| **ConversationHeader** | Avatar grande + online + nome + `WhatsApp · online` + ações (search, phone, video, info) | Todos os boards `Inbox *` (`Header action / *`, `Header avatar / Online`) | 🧩 no `InboxPreview` |
| **AppWindow / WindowChrome** | Janela 1440×900, três dots, título | Boards `Inbox` e `App window` (3×), `Window dot 1/2/3` | 🧩 no `InboxPreview` |
| **Radio rail / Profile** | Rail de opções (contact info, navegação de perfil) | `Rail` (3×), `Profile` (3×) | ⬜ P2 |

### 2.4 Conversa & mensagens

| Componente | Variantes / estados | Evidência | Estado |
| --- | --- | --- | --- |
| **MessageBubble** | Recebida (painel + borda) / enviada no mockup: light `#1C1518` com texto `#FBF7F4`; dark gradiente `#4A1F2E → #2C1922` com stroke `#FF8FA3` a 24%; agrupada; raio 18 com canto 6; edited, delivered, “Sending…”, erro; tamanhos até 432 px | `Bubble / *` (várias), `Bubble / Ana grouped 1–3`, `Bubble / Marina reply + edit`, `Rules` em `States & Content Contract` | 🧩 no `InboxPreview` + demo (`.message-bubble-out`); extrair `MessageBubble` ⬜ |
| **MessageGroup** | Mesmo remetente: sem avatar repetido, gap 4 px, um único meta/timestamp por baixo da última | `Bubble / Ana grouped 1–3`, `Meta / grouped` | 🧩 lógica no `InboxPreview` |
| **MessageMeta** | `10:45 · WhatsApp`, `10:44 · Delivered`, `Edited · 10:47 · Delivered`, check | `Meta / grouped`, `MessageMeta` nas bolhas | 🧩 |
| **DateDivider** | Linha + label (`Today`), `Divider left/right`, `Date divider` (15×) | `Inbox *` boards | 🧩 |
| **TypingIndicator** | Três pontos animados, avatar do remetente; “Ana is typing…”; também “AI draft ready · Tab to insert” | `Typing / *`, `States / Typing`, `Typing & reply example` | 🧩 no `InboxPreview` + demo |
| **CatchUpStrip** | Faixa IA `Catch up` + resumo + X; borda/tinge berry; light/dark | `Catch-up strip` (13×), `States & Content Contract` | 🧩 no `InboxPreview` + demo |
| **ReplyHeader / Quote** | “Replying to Ana Martins”, citação, X, ícone ↩; mesmo fundo em camadas do Primary Button (padrão Aurora 9 stops + 4 véus + rims + vidro suavizado); quote é uma superfície `.glass` que segue o material escolhido (`data-glass`: blur/saturação/refração Liquid) e o respetivo ink; 100 px com raio 22 no topo e cantos inferiores direitos, revelado num slot de 80 px; partilha sheet e `.focus-gradient` com o composer; entrada/saída animadas (`AnimatePresence`: altura 0↔80 px + y/opacity, só fade em reduced motion). Modo Edit reutiliza o header: Pencil + “Editing message” + quote original | `Reply header`, `Reply badge`, `Reply icon`, `Dismiss reply`, `Quote card`, `Reply / Header/Quote glass`, CTA `Meet Strawberry` (receita Aurora em camadas) | ✅ `ReplyHeader` (`label`, `quote`, `icon`, `onDismiss`, `dismissLabel`); usado no composer em reply/edit |
| **AIBadge / AIDraftChip** | "AI draft" (texto + sparkles), chip "AI draft ready [Tab]", ghost suggestion | `AI badge`, `AI draft` (18×), `AI ghost suggestion` | ⬜ removido por agora (sem AI draft) |
| **ScheduledStrip** | “Scheduled · Today, 17:30”, preview do draft, Edit, Send now; aparece acima do composer | `Scheduled strip`, `Panel / Schedule above composer`, `Schedule & attachments example` | 🧩 no `InboxPreview` + demo |
| **AttachmentTray** | Painel “ADD TO MESSAGE”: Photos & files, Document, Voice note, Contact card; Recent; drag & drop; fecha ao escolher | `Attachment tray`, `Panel / Attachment tray`, `Option / *`, `Recent / Berry_tokens.fig`, `File / *` | 🧩 demo estática (chips); tray interativa ⬜ |
| **FileChip / FileRow** | Nome + meta (PDF · 8.4 MB) + X; ficheiros partilhados; recentes | `File / Brand_handoff_v4.pdf`, `File / Berry_tokens.fig`, `Recent / *`, `Shared files` | 🧩 demo |
| **MessageToolbar** | Ações em hover/contexto: react, reply, edit (próprias), forward, more; hover abre após 260 ms e fecha 160 ms depois de sair de mensagem+toolbar; botão direito/teclado fixam até ação, Escape ou clique fora; popover anima entrada/saída (`.overlay-popover`: 180 ms in / 130 ms out, opacity + scale + translate side-aware) | `Message toolbar`, `Action / reply`, `Action / edit`, `Action / forward`, `Action / more`, `Tooltip / Reply` | ✅ `MessageToolbar` (Radix Popover + Portal, ações genéricas, Tooltip por ação) no `InboxPreview` |
| **ContactInfoDrawer** | Drawer à direita: header, avatar, “Brand Lead · Lisbon”, ações Call/Video/Mute, Shared files, Notes, Linked platforms, Privacy & notifications com Toggle, Open full profile, Block or report | `Contact info drawer example`, `Contact info drawer`, `Drawer shadow line`, `Open full profile`, `Linked / *`, `Mute row` | 🧩 visual no board (não implementado no app demo); extrair `Drawer`/`Sheet` + conteúdo ⬜ |
| **Voice note** | Gravador (até 5:00), bolha de voz (“Voice message · 0:24”) | `Voice / Card` (página 01), `Option / Voice note`, `Voice` (18×) | ⬜ |
| **EncryptionNote** | Lock + “Encrypted in transit on WhatsApp” | `Encryption` (5×), `Encryption icon` (13×) | 🧩 no `InboxPreview` |
| **KeyHints** | “Enter ↵ to send · Shift Enter new line” | `Key hints` (18×) | 🧩 no `InboxPreview` |
| **InboxList** | Coluna 376×900 exclusiva da variante Email; header, pesquisa, filtros, lista de conversas | `Inbox list` (9×), `Inbox - * (Email)` | ⬜ |
| **NoteCard / Note** | Notas e cartões de destaque (ex.: “Note card”, “Note / grouping”) | `Note card`, `Note` (2×) | ⬜ P2 |
| **Attachment/FilePreview** | Preview de imagem/PDF antes de enviar (não desenhado; inferido do tray) | — | ⬜ P2 |

### 2.5 Overlays, menus & feedback

| Componente | Variantes / estados | Evidência | Estado |
| --- | --- | --- | --- |
| **DropdownMenu / Menu** | Lista de opções, secções, itens com ícone e descrição; usado no menu de anexos e (previsto) em “more” | `Option / *`, `Action / more`, `Panel / Attachment tray` | ✅ `Dropdown` (`radix-ui` `DropdownMenu`; aplicado no seletor de som em Settings → Notificações) |
| **Popover** | Painel flutuante não-modal; previsto para agendar, preview de contacto, pickers | `Panel / Schedule above composer` (mais um painel ancorado), `Tooltip / Reply` | ✅ primitivo Radix usado pelo `MessageToolbar`; pickers/agendamento ⬜ |
| **Dialog / Modal** | Não há nenhum modal explícito; necessário para “Preferences”, partilhar contacto, confirmar “Delete”/“Block”, preview de anexo | `Button / Preferences`; `Option / Contact card`; ações destrutivas | ⬜ P1 (`radix-ui` `Dialog`/`AlertDialog`) |
| **Drawer / Sheet** | Painel lateral do contacto; overlays em mobile | `Contact info drawer` | ⬜ P0/P1 (Radix Dialog estilizado como sheet; `vaul` é opção mobile) |
| **Tooltip** | Balão de ajuda sobre ações (ex.: “Reply”); cream `#FBF7F4`, ink `#1C1518`, Geist 600 10.5 px, raio 7, 24 px de altura, sem seta | `Tooltip / Reply` | ✅ `Tooltip` (`radix-ui` `Tooltip`, `TooltipProvider` no `App`)
| **Toast / Notification** | Confirmações de envio/agendamento, erros, sync | Não desenhado no mockup | ✅ `sonner` integrado (`Toaster` com tokens do tema); falta um `useToast` semântico ⬜ |
| **Loading / Spinner / Skeleton** | Estados de envio/“Sending…”, IA a gerar, sync, upload, carregamento da lista | `Typing / *` (pontos); `Sending` em `MessageMeta`; sem spinner/skeleton explícito | ⬜ P0 (spinner/skeleton) |
| **Progress** | Upload de ficheiros, gravação de voz, sincronização | `Voice note · Record up to 5:00`; sem barra desenhada | ⬜ P1 (Radix Progress) |
| **CommandPalette (⌘K)** | Pesquisa global / saltar para conversa / ações rápidas; keybind `⌘ K` aparece na pesquisa | `Cmd K key` (9×), `Search / Field`, `Keybind / ⌘ N` | ⬜ P1 (`cmdk`) |
| **Banner / Alert** | Erro offline, slow network, sync, update; variantes semânticas | `Semantic states` (página 01), `Catch-up strip` como caso específico | ⬜ P1 |
| **EmptyState** | Sem conversas, sem resultados, sem notificações, arquivo vazio | Não desenhado | ⬜ P0 |
| **ContextMenu** | Botão direito em conversas/mensagens | `Message toolbar` (provável origem) | 🧩 botão direito integrado no `MessageToolbar`; menu genérico reutilizável ⬜ P2 |
| **Onboarding / ShortcutsSheet** | Descoberta de atalhos (`⌘N`, `⌘K`, `⌘↵`, Tab) | Keycaps/key hints; página 01 “Accessible by default” | ⬜ P2 |

### 2.6 Identidade & apresentação de dados

| Componente | Variantes / estados | Evidência | Estado |
| --- | --- | --- | --- |
| **Avatar** | Iniciais em gradiente (ex.: `#FFE0D2 → #FFB1A3`), texto `#4A1420`, tamanhos 24–80, dot online, badge de plataforma | `Avatar` (62×), `Avatar / Online` (27×), `Avatar · MS/AM/TA/…` | ✅ `Avatar` (xs–2xl, tons, online, platformColor) |
| **PlatformDot / PlatformBadge** | Dot circular por plataforma + “All” gradiente; badge sobre avatar | `Platform dot` (58×), `Platform / * dot`, `Platform badge · *` (6×) | ✅ tokens + demo; extrair `PlatformDot` ⬜ |
| **Badge / CountPill / UnreadBadge** | Count pill Aurora em camadas (padrão 9 stops + 4 véus + vidro suavizado + gloss Berry Bubble, 22 px), unread badge, chip de estado (Delivered/Scheduled/Error/Info), chip de filtro | `Unread badge` (54×), `Badge` (13×), `Count` (13×), `Tab / All · 6` | ✅ `Badge` (`count`, `soft`, `outline`, `berry`, `success`, `warning`, `error`, `info`) |
| **Chip / Pill** | “Catch up”, “NO ORNAMENTS”, “BLUR + COLOR BEND”, “VISIBLE KEYBINDS”, “Lagoon…”, radius/spec chips | Página 01 e 02 | 🧩 usado em vários sítios; extrair `Chip` com `onDismiss`/`selected` ⬜ |
| **Card / Panel** | Card de superfície, card glass, card de onboarding, `Voice / Card`, `Metrics / Card` | `Card / Primary action`, `Card / Navigation`, `Voice / Card`, `Panel / Anatomy` | ✅ `GlassPanel` (`plain`, `frost`, `mica`, `liquid`, `clear`, `tinted`, `smoked`, `prism`; `liquid` = Standard suavizado) |
| **SectionLabel / Eyebrow** | `01 — EYEBROW`, `STRAWBERRY · …`, uppercase Geist Mono; linha + label | Página 01 e 02 | ✅ utilitário `.eyebrow`; `SectionHeading` 🧩 |
| **Divider / Rule** | Divisores horizontais/verticais, header rule, row divider | `Row divider` (54×), `Header rule` (16×), `Rule / *` | ⬜ componente `Separator` (simples) |
| **AccountCard** | Ver 2.3 | — | 🧩 |
| **TokenSwatch / SwatchRow** | Apenas no Design OS (documentação de tokens); não é UI de produto | `Design Tokens / Core` | 🧩 Foundations (não generalizar para a app) |
| **DataTable / KeyValue** | Tabelas de especificações/tokens apenas na documentação | `Specs / Variants Matrix`, `Design Tokens / Core` | ⬜ P2 se houver página de definições |
| **RichText / Markdown** | Mensagens com formatação, links, código, listas (não desenhado; texto simples no mockup) | — | ⬜ P2 |

### 2.7 Fundações visuais (não são componentes de produto, mas reutilizáveis)

| Padrão | Implementação |
| --- | --- |
| **Aurora surface / veils / bloom** | `.aurora`, `.aurora::before`, `.aurora::after`, `.aurora-interactive`, `.aurora-button`, `.aurora-wash`; primary em camadas `.aurora-layered` (`.aurora-pattern` + `.aurora-veil-*` + `.aurora-rims` → `.aurora-glass` → `.aurora-content`) em `src/index.css` |
| **Glass materials** | `.glass` (segue `data-glass`; default `liquid` Standard), `.glass-frost`, `.glass-mica`, `.glass-liquid`, `.glass-clear`, `.glass-tinted`, `.glass-smoked`, `.glass-prism`, `RefractiveGlass`/`RefractiveButton`, `LiquidOpticsDefs`, `@nkzw/liquid-glass` |
| **Focus ring** | `:focus-visible` global (2 px outline rose, offset 2) + `.focus-aura` (box-shadow glow) em botões/ícones + `.focus-gradient` em `Input` e composer: anel gradiente Aurora com entrada animada `focus-ring-in` (240 ms, opacity + scale) e glow exterior enquanto se escreve (`data-typing` via `useTypingGlow`, 650 ms após a última tecla) |
| **Bloom/Backdrop decorativo** | Círculos desfocados com `--accent-*` e `blur-[90–130px]`; classes `.animate-float`, `.animate-float-slow`, `.animate-breathe` |
| **Grain** | `.grain::after` (ruído SVG subtil) para superfícies de marca |
| **Motion** | `Reveal` (scroll reveal), `AnimatePresence` (catch-up, scheduled, mensagens, typing, ReplyHeader reply/edit), `motion` springs (swatch), popover `.overlay-popover` (entrada/saída CSS), focus ring `focus-ring-in` (240 ms) + transição do glow de escrita; `tw-animate-css` disponível para `animate-in`, `fade-in`, `slide-in-from-*` (evitar `transform` em `Popover.Content`/`Tooltip.Content` Radix) |

---

## 3. Contratos de comportamento a preservar

Extraídos de `Specs / States & Content Contract`, `Specs / Naming & Grouping` e
`Specs / Variants Matrix`:

1. **Temas:** Light e Dark partilham os mesmos nomes de tokens; a sidebar é sempre escura
   em ambos (superfícies plum), com texto claro. Não duplicar componentes por tema.
2. **Variantes estruturais:** Email = 3 colunas (`288 + 376 + 776`), Traditional e Kitchen
   Sink = 2 colunas (`288 + 1152`). A `Inbox list` só existe em Email; nas outras a lista
   vive na Sidebar. No mobile, a sidebar colapsa (drawer) e a conversa ocupa 100%.
3. **Mensagens agrupadas:** mesmo remetente, sem avatar repetido, bolhas com raio 18
   (canto “tail” 6 px), gap 4 px, **um único meta/timestamp** por grupo.
4. **Envio:** `Send` só fica ativo em Aurora quando o draft tem conteúdo; caso contrário
   fica neutro/desativado. `Enter` envia, `Shift+Enter` nova linha. O composer em foco usa
   `.focus-gradient` (anel gradiente Aurora animado na entrada + glow exterior ao escrever,
   abrangendo o sheet inteiro quando reply/edit está aberto).
5. **IA:** AI draft não existe por agora (botão/chips removidos); mantém-se apenas
   “Strawberry Intelligence · On · suggestions only” como estado informativo.
6. **Agendamento:** `Scheduled strip` vive imediatamente acima do composer até ser enviado
   ou editado; mostra hora, preview e ações `Edit` / `Send now`.
7. **Anexos:** escolher ou arrastar um ficheiro cria um chip removível acima do input;
   nada é enviado até `Send`.
8. **Reply / Edit:** header encaixa 20 px atrás do composer; X descarta; citação da última
   mensagem; texto e ícones sobre Aurora são `#2B0F18`; raio 22. Edit usa o mesmo header
   (Pencil, “Editing message”, quote original) e edita a textarea; Save atualiza a bolha
   e marca `Edited`.
9. **Catch-up:** faixa de resumo IA no topo da conversa, fecha com X.
10. **Dados canónicos:** contactos de demonstração (Ana Martins, AM) e identidade do utilizador
    definida no onboarding (`profile.name`, iniciais dinâmicas, contagem real de
    `authByExtension`). Nunca “Alex Ferreira” nem “4 accounts connected” da referência.
11. **Ordem dos blocos da sidebar (contrato com a miniatura):** a sidebar real
    (`src/components/app/Sidebar.tsx`) e a miniatura sem texto
    (`SidebarWireframe` em `src/components/preferences/SidebarLayoutPicker.tsx`) seguem
    exatamente esta sequência: 1 BrandMark + barra do nome · 2 botão primário (CTA) ·
    3 campo de search · 4 grupo de navegação Inbox · People · Scheduled · Archive
    (4 linhas ícone + barra/pill) · 5 título Recent + linhas de mensagens · 6 cartão de
    conta no fundo (avatar circular + 2 linhas). Qualquer alteração de ordem na sidebar
    real tem de ser replicada na miniatura e vice-versa. A sidebar é sempre ameixa escura
    nos dois temas; não existem variantes de cor nem `data-sidebar`.

---

## 4. O que já existe neste repositório

```
src/components/ui/
  Avatar.tsx       ✅ Avatar (tons, tamanhos, online, platformColor)
  Badge.tsx        ✅ Badge (count Aurora em camadas + gloss Berry Bubble, soft, outline, semantic)
  BrandMark.tsx    ✅ Berry Bubble SVG (gradiente ligado aos tokens)
  Button.tsx       ✅ Button + IconButton (Aurora/secondary/ghost/destructive/glass; tooltip opcional)
  Dropdown.tsx     ✅ Dropdown (Radix DropdownMenu: trigger, content, item, radio/checkbox, label, separator, group)
  GlassPanel.tsx   ✅ GlassPanel (plain + 7 materiais glass; liquid = suavizado)
  RefractiveGlass.tsx ✅ RefractiveGlass/RefractiveButton + LiquidOpticsDefs (lente suavizada)
  Input.tsx        ✅ Input (leading/trailing, foco `.focus-gradient` animado + glow ao escrever)
  Keycap.tsx       ✅ Keycap (ink/soft/outline/inverse)
  MessageToolbar.tsx ✅ Trigger hover/contexto/teclado + Popover Radix reutilizável (ações via `actions`)
  ReplyHeader.tsx  ✅ ReplyHeader (Aurora em camadas igual ao primary Button; quote `.glass` segue o material escolhido; reply + edit)
  Reveal.tsx       ✅ Wrapper Motion (scroll reveal)
  Switch.tsx       ✅ Switch (Radix; tooltip opcional)
  Tabs.tsx         ✅ Tabs (Radix: Root/List/Trigger/Content)
  Tooltip.tsx      ✅ Tooltip (`Tooltip / Reply`; Radix + Provider)
src/components/showcase/
  ThemeCustomizer.tsx   Theme Studio (aparência, acento, custom colour, glass)
  Foundations.tsx       Tokens, tipografia, raios, Glass Lab
  ComponentsPreview.tsx Demo de primitivos e padrões de mensagem
  InboxPreview.tsx      Composição viva do inbox (envio, schedule, catch-up, reply/edit)
src/components/preferences/
  NameField.tsx         Nome (onboarding + Settings)
  LanguagePicker.tsx    PT-PT / EN (onboarding + Settings)
  ThemePicker.tsx       Light / Dark / System
  GlassPicker.tsx       7 swatches de vidro
  SidebarLayoutPicker.tsx / SidebarWireframe  Layout Strawberry + miniatura
  AccountConnectCard.tsx / ExtensionLogin     Login QR (3 s) / cookies real
src/components/onboarding/
  Onboarding.tsx        Fluxo de primeiro arranque (3 passos + live preview)
src/lib/
  profile.ts            Zustand persist strawberry-profile-v1
  i18n.ts               Dicionário tipado PT-PT / EN
  useTypingGlow.ts      Hook global: data-typing no .focus-gradient mais próximo (glow ao escrever)
```

**Próximos componentes a extrair por ordem sugerida:** `Composer`, `ConversationRow`,
`NavItem`, `Sidebar`, `MessageBubble`/`MessageGroup`, `CatchUpStrip`,
`ScheduledStrip`, `AttachmentTray`, `Drawer/Sheet`,
`Dialog/AlertDialog`, `Calendar/DatePicker`, `CommandPalette`, `EmptyState`,
`Spinner/Skeleton`, `Progress`, `Checkbox/Radio/Slider`.
