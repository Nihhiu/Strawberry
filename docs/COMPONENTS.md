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
| **P0 — MVP do inbox** | Button, IconButton, Input/SearchField, Composer, Switch, Tabs/FilterTab, Badge/CountPill, Avatar, Keycap, MessageBubble, MessageMeta, MessageGroup, DateDivider, ReplyHeader, ScheduledStrip, FileChip, Sidebar, AccountCard, ConversationHeader, ConversationRow, Dropdown/Menu, Tooltip, Toast, Drawer/Sheet, EmptyState, Spinner/Skeleton | Aparecem em quase todos os boards; sem eles não há inbox navegável nem estados de envio. |
| **P1 — aplicação completa** | Select, Popover, Dialog/Modal, CommandPalette (⌘K), AttachmentTray, ContactInfoDrawer, MessageToolbar, Checkbox, Radio, Slider, Progress, VoiceRecorder, EmojiPicker, Credential/PlatformIcon, Banner/Alert, AvatarGroup, SegmentedControl | Necessários para pesquisa, agendamento, definições, anexos e gestão de contas. Alguns são sugeridos pelo mockup (⌘K, “Next send”, “Preferences”, “Edit time”), outros são lacunas claras. Calendar e o agendamento real já existem (`ui/Calendar`, `SchedulePopover`). |
| **P2 — polimento** | VirtualizedList, RichTextComposer, LinkPreview, CodeBlock/TokenTable, DataTable, FilePreview/AttachmentViewer, ShortcutsSheet, ThemePicker (já existe como Theme Studio), ContextMenu, Tooltip avançado, DragAndDropOverlay | Escala, acessibilidade e power-user; podem esperar. |

> **Onboarding de primeiro arranque:** ✅ implementado em `src/components/onboarding/Onboarding.tsx`
> (ecrã de boas-vindas com letras animadas e 5 passos: perfil, personalização + som, extensões,
> contas e visita às definições numa miniatura minimalista sem texto; cartão com altura animada e
> conteúdo em fade; `src/lib/profile.ts`, `src/lib/i18n.ts`) e reeditável em Settings («Rever
> boas-vindas»). Os controlos partilhados vivem em `src/components/preferences/`.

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
| **Tabs / FilterTab** | Conjunto nativo `Tab`: State (Active/Default) × Size (Sm 68 / Md 84); filtros All · 6 / Unread · 3 / Scheduled · 2; variantes de sidebar | `Tab` (4 variantes), `Tab / All · 6`, `Tab / Unread · 3`, `Tab / Scheduled · 2`, `Tab / Scheduled · 2`; `Tabs` na sidebar Traditional | ✅ `Tabs` (Radix, pill); `TabsTrigger` disabled com `pointer-events-none` e texto AA por `color-mix` de tokens (sem opacidade); filtro de inbox 🧩 |
| **Search field (inbox list)** | Campo da coluna Inbox list / filtros `Filter / Priority`, `Filter / Unread`, `Filter / Scheduled`, `Filter / All` | Boards `Inbox - Light (ThreeColumn)` / `(Traditional)` | ⬜ variante `FilterChip` |
| **Select / Dropdown** | Não existe como controlo nativo; o menu de anexos é um painel de opções; “tabs”/menus implícitos em filtros | `Panel / Attachment tray`, `Option / Photos & files`, `Option / Document`, `Option / Voice note`, `Option / Contact card` | ✅ `Dropdown` (Radix `DropdownMenu`; trigger, items, radio/checkbox, label, separador; item desativado sem opacidade: título/descrição `text-ink-secondary`, ícone `text-ink-muted`; `description` `text-ink-secondary` e `text-ink` em `data-highlighted`; `modal` passthrough, por omissão modal; `surface="sidebar"` opt-in porta a superfície escura da sidebar + `.sidebar-popover` para menus ancorados no header/sidebar, com `DropdownItemShell` para linhas bespoke) |
| **Accordion / Details card** | Cartão de cabeçalho + acção de detalhes com chevro e conteúdo expansível; usado em Contas (com secção aninhada «Avançado») e Extensões | Definições (`Accounts`, `Extensions`) | ✅ `ui/AccordionCard` (`AccordionCard`, `AccordionSection`, `AccordionCollapse`, `AccordionChevron`; height 0↔auto + fade com as curvas do dropdown e do welcome, reduced motion) |
| **Calendar / DatePicker / TimePicker** | Não desenhado no Penpot; havia `Icon / calendar`, `Next send card` (“Today, 20:00 · Ana Martins”), `Scheduled strip` (“Today, 17:30”, Edit) e `Edit time` | `Sidebar` kitchen sink (`Card / Next send`), `Schedule & attachments example`, `Contact info drawer example` | ✅ `ui/Calendar` (grelha mensal compacta, semana a começar na segunda, navegação por teclado, seleção em tokens `berry` do tema, dias passados desativados por tokens) + `SchedulePopover` (só inputs e botões: campo livre PT/EN cuja zona de opções são botões — presets quando vazio, sugestão interpretada clicável quando se escreve — e abas `Sugestões`/`Calendário` com calendário + hora `HH:MM`). Sem dependência externa. |
| **Checkbox / Radio** | Não aparecem no mockup; necessários para preferências, privacidade, seleção de contas | Lacuna | ⬜ P1 (Radix Checkbox/RadioGroup) |
| **Slider** | Não aparece; útil para volume, brilho de glass, etc. | Lacuna | ⬜ P2 (Radix Slider) |
| **SegmentedControl** | Usado neste tema (Light/Dark/System), não no Penpot | — | ✅ composição no Theme Studio; extrair ⬜ |
| **FormField / Label / Helper** | Labels de secção e hints existem visualmente; sem componente | `Input hit area`, labels de tokens | ⬜ P1 |

### 2.3 Navegação & shell

| Componente | Variantes / estados | Evidência | Estado |
| --- | --- | --- | --- |
| **Sidebar** | **Componente nativo**: Type (ThreeColumn · Traditional · Kitchen Sink) × Theme (Light · Dark) = 6 variantes, 288×900; instâncias em 10 boards (Inbox ×6, Typing ×2, Reply ×2) | `Sidebar` (1040×1960), `Components / Sidebar — Guide`, `Anatomy / Sidebar Variants` | 🧩 reconstruída no `InboxPreview`; extrair como componente paramétrico ⬜ |
| **Brand / Logo** | Berry Bubble (bolha de fala com sementes) + palavra `strawberry` em Instrument Serif; tagline `UNIFIED INBOX`; variantes app icon / monochrome / wordmark | Página 01 secção 02; `Brand / Logo` (25×), `Brand / Berry Bubble` (12×), `Berry Bubble` (37×) | ✅ `BrandMark` + wordmark; favicon/ícones Tauri gerados |
| **WorkspaceSwitch** | “strawberry · trocar workspace” (chevron) | `Workspace switch` (13×) | ⬜ |
| **NewMessageButton** | CTA Aurora + keycap `N`/`⌘N` (248 px) | `New message` (13×), `CTA / New message` | 🧩 no `InboxPreview` |
| **NavItem** | Inbox / Priority / Scheduled / Archive / People / AI / All messages; ativo com `bg-sidebar-raised` + count pill Aurora; ícone + label + count | `Nav / Inbox`, `Nav / Priority`, `Nav / Scheduled`, `Nav / Archive`, `Nav / AI`, `Active bar` (22×), `Count` (13×) | 🧩 preferir `NavItem` reutilizável ⬜ |
| **PlatformRow / PlatformList** | All messages (dot gradiente) + WhatsApp 2 · Slack 4 · Instagram 1 · Signal 2; dot colorido | Sidebars (blocos “PLATFORMS”), `Platform / * dot` | 🧩 no `InboxPreview` + tokens de plataforma ✅ |
| **ConversationRow / ChatRow** | Avatar + iniciais + dot de plataforma + nome + preview + hora + unread badge; ativo e não-lido | `Chat row / Ana Martins`, `Chat row / Design Team`, `Chat row / Sofia Ribeiro`, … (9×), `Inbox list` (9×), `Row divider` (54×) | ⬜ |
| **RecentItem / RecentList** | Avatar + badge de plataforma + nome + preview + hora + unread; agrupado `TODAY`/`YESTERDAY`; barra ativa | `Recent / Ana Martins` (6×), `Recent / *` (Kitchen Sink) | ⬜ |
| **NextSendCard** | Cabeçalho “Next send”, “Today, 20:00 · Ana Martins”, “Final files · v2”, relógio | `Card / Next send` (6×), `Next send / Clock disc` | ⬜ |
| **IntelligenceStatus** | Ícone Sparkles em bloco, “Strawberry Intelligence”, “On · suggestions only”, dot verde | `Intelligence status` (13×) | 🧩 no `InboxPreview` e Components |
| **AccountCard** | **Componente nativo**: Theme (Light · Dark) ×2; 248×56; Avatar · Initials · Name · Meta · Icon / settings | `Account Card` (608×120), `Avatar · Initials · Name · Meta · Icon / settings` | ✅ `Avatar` + `IconButton`; extrair `AccountCard` ⬜ |
| **ConversationHeader** | Avatar grande + online + nome + `WhatsApp · online` + ações (search, phone, video, info) | Todos os boards `Inbox *` (`Header action / *`, `Header avatar / Online`) | 🧩 no `InboxPreview` |
| **AppWindow / WindowChrome** | Janela 1440×900, três dots, título | Boards `Inbox` e `App window` (3×), `Window dot 1/2/3` | 🧩 no `InboxPreview` |
| **Radio rail / Profile** | Rail de opções (contact info, navegação de perfil) | `Rail` (3×), `Profile` (3×) | ⬜ P2 |

### 2.4 Conversa & mensagens

| Componente | Variantes / estados | Evidência | Estado |
| --- | --- | --- | --- |
| **MessageBubble** | Recebida (painel + borda) / enviada no mockup: light `#1C1518` com texto `#FBF7F4`; dark gradiente `#4A1F2E → #2C1922` com stroke `#FF8FA3` a 24%; agrupada; raio 18 com canto 6; edited, delivered, “Sending…”, erro; tamanhos até 432 px | `Bubble / *` (várias), `Bubble / Ana grouped 1–3`, `Bubble / Marina reply + edit`, `Rules` em `States & Content Contract` | 🧩 no `InboxPreview` + demo (`.message-bubble-out`); extrair `MessageBubble` ⬜ |
| **MessageGroup** | Mesmo remetente: sem avatar repetido, gap 4 px, um único meta/timestamp por baixo da última; se o intervalo entre mensagens consecutivas for > 5 min (`MESSAGE_GROUP_GAP_MS`), quebra o agrupamento com maior separação vertical (`pt-7`), sem separador de hora, e o meta é mostrado em ambos os lados do corte. Em **grupos**, mensagens recebidas têm uma gutter de 24 px à esquerda com o avatar do autor (`Avatar xs`) no início da série e o nome por cima da primeira bolha (`12 px semibold text-ink-secondary`); as bolhas seguintes da mesma série mantêm a gutter vazia. As minhas mensagens e as DMs não mudam. | `Bubble / Ana grouped 1–3`, `Meta / grouped` | ✅ `messagesGrouped` / `messageGapMs` em `src/lib/messageGrouping.ts` (+ `authorId` diferente quebra o grupo) e identidade em `src/lib/groupChat.ts`, aplicados em `MessageRow` |
| **MessageMeta** | `10:45 · WhatsApp`, `10:44 · Delivered`, `Edited · 10:47 · Delivered`, check; “Edited” é botão clicável (sublinhado pontilhado no hover) que abre o histórico local de edições no drawer à direita. Em **grupos**, depois da hora, o watermark de leitores estilo Instagram: avatares `xs` (24 px) sobrepostos com anel `ring-2 ring-canvas`, um por membro que leu, colocados na última mensagem enviada que cada um leu; cada avatar tem tooltip «Lida por {name}». Sem `readBy` de membros, o glifo nunca passa de dois checks (entregue). | `Meta / grouped`, `MessageMeta` nas bolhas | ✅ `MessageMeta` (`onOpenEditHistory`, `readers`, `receiptStatus`); posições em `readWatermarks` e clamp em `receiptStatusFor` (`src/lib/groupChat.ts`) |
| **DateDivider** | Linha + label (`Today`), `Divider left/right`, `Date divider` (15×) | `Inbox *` boards | 🧩 |
| **TypingIndicator** | Três pontos animados, avatar do remetente; “Ana is typing…”; também “AI draft ready · Tab to insert” | `Typing / *`, `States / Typing`, `Typing & reply example` | 🧩 no `InboxPreview` + demo |
| **ReplyHeader / Quote** | “Replying to Ana Martins”, citação, X, ícone ↩; mantém a receita Aurora em camadas (`.aurora-pattern` 9 stops + 4 véus + rims → `.aurora-glass`, tinta `#2B0F18`), mas o cartão de vidro `.reply-quote` por trás de “Replying / Editing” é preenchido com `var(--surface-canvas)` (creme no light, escuro no dark) em vez de transparente, com raio 16 e tinta de tema; 100 px com raio 22 no topo, revelado num slot de 80 px; partilha sheet e `.focus-gradient` com o composer; entrada/saída animadas (`AnimatePresence`: altura 0↔80 px + y/opacity, só fade em reduced motion). Modo Edit reutiliza o header: Pencil + “Editing message” + quote original; a bolha em edição tem anel berry reforçado (`inset: -4px`, 2.5 px, halo 3 px) | `Reply header`, `Reply badge`, `Reply icon`, `Dismiss reply`, `Quote card`, `Reply / Header/Quote glass` | ✅ `ReplyHeader` (`label`, `quote`, `icon`, `onDismiss`, `dismissLabel`); usado no composer em reply/edit |
| **AIBadge / AIDraftChip** | "AI draft" (texto + sparkles), chip "AI draft ready [Tab]", ghost suggestion | `AI badge`, `AI draft` (18×), `AI ghost suggestion` | ⬜ removido por agora (sem AI draft) |
| **ScheduledStrip** | “Agendada · Hoje, 17:30”, preview do draft, `Editar hora`, `Editar`, `Enviar já`, cancelar (X); várias empilhadas por conversa; estados `Atrasada` (> 60 min de atraso) e `A enviar…` | `Scheduled strip`, `Panel / Schedule above composer`, `Schedule & attachments example` | 🧩 funcional dentro do `ConversationComposer` (tokens warning, `AnimatePresence`, reduced motion) + demo no `InboxPreview`; extrair como componente próprio ⬜ |
| **AttachmentTray** | Referência “ADD TO MESSAGE”: Photos & files, Document, Voice note, Contact card. No app: grelha 2×3 com Fotos & ficheiros, Câmara, Documento, Localização, Sondagem e Cartão de contacto; drag & drop; fecha ao escolher | `Attachment tray`, `Panel / Attachment tray`, `Option / *`, `Recent / Berry_tokens.fig`, `File / *` | ✅ menu do clipe no `ConversationComposer` com o `Dropdown` da plataforma **não-modal** (`modal={false}`: um clique fora — Emoji, microfone, Enviar, mensagem — fecha o tray e executa a ação na mesma interação): `DropdownTrigger asChild` no `IconButton`, `DropdownContent` (340 px, `max-w-[calc(100vw-24px)]`, raio 20, `attach-tray` para a cascata, `aria-label`) e 6 `DropdownItem` reais (ícone 16 px `text-ink-secondary`, título 13 px medium, `description` 11 px `text-ink-secondary` = `chat.photosMeta` no ativo / `chat.comingSoon` nos outros; em `data-highlighted` a descrição sobe a `text-ink`) em `grid grid-cols-2 gap-1.5` com `gap-2 px-2` nos itens; sem cabeçalho nem rodapé, sem cartões bespoke nem glaze; *Fotos & ficheiros* ativa (`onSelect` fecha o menu e abre o `input[type=file]` escondido `image/*,audio/*`) e as outras 5 `disabled` (`pointer-events-none`, sem realce; título/descrição `text-ink-secondary` e ícone `text-ink-muted` — sem `opacity-45`; 5.13:1 claro / 9.39:1 escuro); highlight `data-[highlighted]:bg-inset`; cascata `.attach-option` 280 ms expo-out, stagger 32 ms + 20 ms (fade + blur + subida + scale, `--i`; ~460 ms no total), saída 100 ms e contentor `.dropdown-popover` (clip-path 240 ms); reduced motion sem animação; cascata reutilizada como `.cascade-option` no popover de emojis e no schedule; PT-PT + EN. Nota de voz fora do tray (botão de microfone próprio); Stickers no popover de emojis; Recent/lista de ficheiros ⬜ |
| **EmojiPicker** | Catálogo Unicode completo de emojis (pesquisa, categorias, recentes); tipos de conteúdo no topo: *Emoji* e *Stickers* ativos | — (só no app) | ✅ popover do sorriso no `ConversationComposer` com tablist manual igual à do Schedule (largura fixa 324 px nos dois separadores; troca Emoji<->Stickers com altura medida animada 280 ms + crossfade scale/blur em `popLayout`, como sugestões<->calendário): *Emoji* ativo (`bg-panel`, `aria-selected`) com pesquisa bilingue PT/EN (`Input` + ícone Search), rail de 9 categorias (ícone + `aria-pressed`) e grelha de 8 colunas do catálogo completo gerado (`src/lib/emojiData.generated.ts` via `scripts/generate-emoji-data.mjs`: ~3.9k fully-qualified do emoji-test + anotações CLDR PT/EN; variantes de tom de pele fora da grelha de categoria, dentro da pesquisa; chunk lazy no primeiro abrir; regras puras e recentes até 24 em `localStorage` em `src/lib/emojis.ts`); *Stickers* mostra a biblioteca local (`grid-cols-4`, tiles 76 px com poster estático e animação só em hover/focus; o poster só é guardado se tiver píxeis visíveis (frames iniciais quase vazios são descartados) e o tile cai para a fonte se o poster falhar, tile `+` tracejado para adicionar) e o toque vira chip pendente sem fechar o popover; pesquisa de stickers por nome e secção de recentes derivada de `useCount`/`lastUsedAt` da biblioteca (sem storage novo); abertura igual à do tray de anexos (`.emoji-popover`: clip-path da base 240 ms + sombra no wrapper) com os itens das grelhas em `.snap-option` (130 ms, só fade + 3 px, stagger 6 ms, saída 100 ms) — sem blur por item; o blur da troca Emoji<->Stickers vive só no painel inteiro. Botões de emoji forçam a pilha de fontes emoji (`.emoji-glyph`) |
| **FileChip / FileRow** | Nome + meta (PDF · 8.4 MB) + X; ficheiros partilhados; recentes | `File / Brand_handoff_v4.pdf`, `File / Berry_tokens.fig`, `Recent / *`, `Shared files` | 🧩 demo |
| **MessageToolbar** | Ações em hover/contexto: react, reply, edit (próprias), forward, more; hover abre após 260 ms e fecha 160 ms depois de sair de mensagem+toolbar; botão direito/teclado fixam até ação, Escape ou clique fora; popover anima entrada/saída (`.overlay-popover`: 180 ms in / 130 ms out, opacity + scale + translate side-aware) | `Message toolbar`, `Action / reply`, `Action / edit`, `Action / forward`, `Action / more`, `Tooltip / Reply` | ✅ `MessageToolbar` (Radix Popover + Portal, ações genéricas, Tooltip por ação) no `InboxPreview` |
| **ContactInfoDrawer** | Drawer à direita (320 px, `bg-panel`, backdrop, exclusivo com pesquisa/pins/inspector) com abas **Info | Ficheiros**. Cabeçalho: avatar (com badges de plataforma), nome — editável quando a conversa DM pertence a uma **pessoa** —, presença só real (online / a escrever) e contexto (`conversationDetail`). Ações: **silenciar** (switch na conversa solta/grupo; numa pessoa, o silenciar é por chat — sino em cada card de conversa) + **arquivar** (a pessoa inteira, ou a conversa se não houver pessoa; toast + Desfazer) — substituem os antigos cartões de contagem/estado, «Abrir perfil completo», «Bloquear ou denunciar» e a lista de ficheiros no Info. Em DMs cuja extensão declare a capability `block` (Bridge v1.8), o Info volta a ter uma ação de **bloquear/desbloquear conta** com confirmação em 2 cliques (sem «denunciar»); enquanto bloqueada, a conversa mostra «Conta bloqueada» com botão Desbloquear no lugar do composer. Canais só de leitura e grupos sem permissão de publicação substituem o composer por uma barra de estado própria (nunca um composer que aceita texto e falha no envio). Em DMs: «Conversas com esta pessoa» (trocar de chat sem fechar o painel; cada card tem sino de notificações e desassociar com confirmação em 2 cliques, como apagar uma mensagem), «Associar conversa» (seletor pesquisável de outras DMs; funde pessoas), nota pessoal local. Informação de contacto só com campos existentes (plataforma, detalhe; copiáveis — a conta local da bridge não aparece). Ficheiros: anexos das mensagens guardadas de todas as conversas ligadas, mais recentes primeiro, separados por categoria (`attachmentCategory` em `people.ts`: Imagens · Vídeos · Áudios · Stickers · Ficheiros) — imagens/stickers em grelha (imagens → lightbox; sem URL fica tile «Pré-visualização indisponível» na categoria certa, nunca em Ficheiros), vídeos em grelha com player expandido ao clicar, áudios com player inline (voz: waveform), documentos → descarregar; sem contagens; dica quando faltam mensagens carregadas. Grupos: sem secção de pessoa/nota; a primeira secção do Info é **Membros · N** (proprietário, administradores e depois alfabética; avatar 32 px + nome + badge de papel + «Tu» no próprio; pesquisa quando há mais de 8). Clicar num membro com DM na mesma conta/provider abre essa DM (`selectConversation`); sem DM a linha é estática com tooltip «Sem conversa direta nesta plataforma». Cabeçalho do grupo: `Grupo · N membros` e descrição do grupo quando existe. Espaços: o cartão no modo grupo é compacto (mosaico, nome, contagem e chevron; sem descrição do espaço) e abre a vista do espaço, onde ficam a descrição, «Silenciar todos os grupos» (sino + switch), «Grupos do espaço» com `CheckCheck` icon-only + tooltip para marcar todos como lidos (só com não lidos) e a lista de grupos; o megafone de comunicados é só ícone + tooltip (`SpaceAnnounceIcon`, partilhado com `SpaceGroupsPanel`); seleção com barra berry à esquerda e tint suave. A vista grupo/espaço faz fade por baixo de um voo de identidade (`GroupMorphHero`, 380 ms expo-out): o avatar e o título do grupo não desaparecem — viajam por cima entre o cabeçalho (56 px / 17 px) e a linha na espaço (32 px com badge / 12.5 px), tanto ao abrir a espaço como ao voltar ou escolher qualquer grupo; a vista que sai faz fade out (160–180 ms) e a nova vista entra 120 ms depois com fade in (280 ms) para não competir com o voo, e sem destino/origem visível (ou em reduced motion) fica só o fade. O rodapé fixo tem «Arquivar conversa» ou, em modo espaço, «Voltar ao grupo»; X de fechar com tooltip. O Info das tabs sai em 100 ms e entra em 280 ms. | `Contact info drawer` (desenho base); comportamento definido no app | ✅ `conversation/ContactDrawer.tsx`, `SpaceAnnounceIcon.tsx`, `ContactFilesTab.tsx`, `ContactLinkPicker.tsx`, `PersonChatSwitcher.tsx`, `app/ChatAvatars.tsx`; regras puras em `src/lib/people.ts`, `src/lib/sidebarRows.ts` e `src/lib/groupChat.ts` |
| **MessageInspectorDrawer** | Drawer à direita (320 px, `bg-panel`, backdrop `bg-black/20`, exclusivo com ContactInfoDrawer/pesquisa/pins): modo *Message details* (pré-visualização, Enviado com hora local ou etiqueta do provedor, autor, Editado, Reações com quem/hora, Leitura com quem/hora) e modo *Edit history* (timeline das versões locais, atual destacada); nota explícita de que os dados são apenas locais; Geist Mono para horas, sem eyebrows; reduced motion sem mola. Em grupos, «Lida por» resolve ids de `readBy` para nomes dos membros e nunca inventa o leitor a partir do título da conversa. | — (só no app) | ✅ `MessageInspectorDrawer` acionado pelo botão `Info` no `MessageToolbar` e por “Edited” no `MessageMeta` |
| **Voice note** | Gravador (até 5:00), bolha de voz (“Voice message · 0:24”) | `Voice / Card` (página 01), `Option / Voice note`, `Voice` (18×) | ⬜ |
| **EncryptionNote** | Lock + “Encrypted in transit on WhatsApp” | `Encryption` (5×), `Encryption icon` (13×) | 🧩 no `InboxPreview` |
| **KeyHints** | “Enter ↵ to send · Shift Enter new line” | `Key hints` (18×) | 🧩 no `InboxPreview` |
| **InboxList** | Coluna 376×900 exclusiva da variante ThreeColumn; header, pesquisa, filtros, lista de conversas | `Inbox list` (9×), `Inbox - * (ThreeColumn)` | 🧩 dropdown de filtro único (Todos / Não lidos / por provedor, sempre visível no trigger) com contagem estável de não lidos na sidebar; coluna 376×900 ⬜ |
| **NoteCard / Note** | Notas e cartões de destaque (ex.: “Note card”, “Note / grouping”) | `Note card`, `Note` (2×) | ⬜ P2 |
| **Attachment/FilePreview** | Preview de imagem/PDF antes de enviar (não desenhado; inferido do tray) | — | ⬜ P2 |

### 2.5 Overlays, menus & feedback

| Componente | Variantes / estados | Evidência | Estado |
| --- | --- | --- | --- |
| **DropdownMenu / Menu** | Lista de opções, secções, itens com ícone e descrição; usado no menu de anexos e (previsto) em “more” | `Option / *`, `Action / more`, `Panel / Attachment tray` | ✅ `Dropdown` (`radix-ui` `DropdownMenu`; aplicado no seletor de som em Settings → Notificações); menus de espaços e o `PersonChatSwitcher` usam `surface="sidebar"` (escuro `bg-sidebar` nos dois temas) |
| **Popover** | Painel flutuante não-modal; agendar, preview de contacto, pickers | `Panel / Schedule above composer` (mais um painel ancorado), `Tooltip / Reply` | ✅ primitivo Radix usado pelo `MessageToolbar`, emojis, tray de anexos, `SchedulePopover` e painel de grupos do espaço no sidebar (`.sidebar-popover` + `.dropdown-popover`, raio 16, clip-path 240 ms, cascata dos itens, scroll com `max-height`; `SchedulePopover`: `.schedule-popover`, `z-[85]`, raio 16, clip-path 240 ms + cascata do tray nos blocos; emojis: `.emoji-popover` idêntico) |
| **Dialog / Modal** | Não há nenhum modal explícito; necessário para “Preferences”, partilhar contacto, confirmar “Delete”/“Block”, preview de anexo | `Button / Preferences`; `Option / Contact card`; ações destrutivas | ⬜ P1 (`radix-ui` `Dialog`/`AlertDialog`) |
| **Drawer / Sheet** | Painel lateral do contacto; overlays em mobile | `Contact info drawer` | ⬜ P0/P1 (Radix Dialog estilizado como sheet; `vaul` é opção mobile) |
| **Tooltip** | Balão de ajuda sobre ações (ex.: “Reply”); cream `#FBF7F4`, ink `#1C1518`, Geist 600 10.5 px, raio 7, 24 px de altura, sem seta | `Tooltip / Reply` | ✅ `Tooltip` (`radix-ui` `Tooltip`, `TooltipProvider` no `App`); portaled em `z-[100]`, acima de popovers (85), lightbox (90/91) e dropdowns/menus (95) — o tooltip do clipe fica visível sobre o tray aberto. **Não** usar em controlos/linhas sem necessidade (chevron de grupos, canais, datas, badges de não-lidas): reservar a ícones sem texto cujo significado não é óbvio (ex.: megafone de comunicados, fechar drawer, marcar todos como lidos) ou a descrições comprovadamente truncadas (o `<span>` é envolvido no `Tooltip` apenas quando `scrollWidth > clientWidth`). O ícone leva sempre nome acessível e nunca `title` nativo; navegação, ações destrutivas/primárias e controlos que precisam de rótulo mantêm o texto visível |
| **Toast / Notification** | Confirmações de envio/agendamento, erros, sync | Não desenhado no mockup | ✅ `sonner` integrado (`Toaster` com tokens do tema); falta um `useToast` semântico ⬜ |
| **Loading / Spinner / Skeleton** | Estados de envio/“Sending…”, IA a gerar, sync, upload, carregamento da lista | `Typing / *` (pontos); `Sending` em `MessageMeta`; sem spinner/skeleton explícito | ⬜ P0 (spinner/skeleton) |
| **Progress** | Upload de ficheiros, gravação de voz, sincronização | `Voice note · Record up to 5:00`; sem barra desenhada | ⬜ P1 (Radix Progress) |
| **CommandPalette (⌘K)** | Pesquisa global / saltar para conversa / ações rápidas; keybind `⌘ K` aparece na pesquisa | `Cmd K key` (9×), `Search / Field`, `Keybind / ⌘ N` | ⬜ P1 (`cmdk`) |
| **Banner / Alert** | Erro offline, slow network, sync, update; variantes semânticas | `Semantic states` (página 01) | ⬜ P1 |
| **EmptyState** | Sem conversas, sem resultados, sem notificações, arquivo vazio | Não desenhado | ⬜ P0 |
| **ContextMenu** | Botão direito em conversas/mensagens | `Message toolbar` (provável origem) | ✅ Radix `ContextMenu` com a pele do `Dropdown` na linha de conversa: botão direito + `Shift+F10`/`Menu` + botão «⋯»; ações não-lida/silenciar/arquivar/info/remover com confirmação em 2 passos e Desfazer (toasts); botão direito em mensagens mantém-se no `MessageToolbar` |
| **Onboarding / ShortcutsSheet** | Descoberta de atalhos (`⌘N`, `⌘K`, `⌘↵`, Tab) | Keycaps/key hints; página 01 “Accessible by default” | ⬜ P2 |

### 2.6 Identidade & apresentação de dados

| Componente | Variantes / estados | Evidência | Estado |
| --- | --- | --- | --- |
| **Avatar** | Iniciais em gradiente (ex.: `#FFE0D2 → #FFB1A3`), texto `#4A1420`, tamanhos 24–80, dot online, badge de plataforma | `Avatar` (62×), `Avatar / Online` (27×), `Avatar · MS/AM/TA/…` | ✅ `Avatar` (xs–2xl, tons, online, platformColor) |
| **PlatformDot / PlatformBadge** | Dot circular por plataforma + “All” gradiente; badge sobre avatar | `Platform dot` (58×), `Platform / * dot`, `Platform badge · *` (6×) | ✅ tokens + demo; extrair `PlatformDot` ⬜ |
| **Badge / CountPill / UnreadBadge** | Count pill Aurora em camadas (padrão 9 stops + 4 véus + vidro suavizado + gloss Berry Bubble, 22 px), unread badge, chip de estado (Delivered/Scheduled/Error/Info), chip de filtro | `Unread badge` (54×), `Badge` (13×), `Count` (13×), `Tab / All · 6` | ✅ `Badge` (`count`, `soft`, `outline`, `berry`, `success`, `warning`, `error`, `info`) |
| **Chip / Pill** | “NO ORNAMENTS”, “BLUR + COLOR BEND”, “VISIBLE KEYBINDS”, “Lagoon…”, radius/spec chips | Página 01 e 02 | 🧩 usado em vários sítios; extrair `Chip` com `onDismiss`/`selected` ⬜ |
| **Card / Panel** | Card de superfície, card glass, card de onboarding, `Voice / Card`, `Metrics / Card` | `Card / Primary action`, `Card / Navigation`, `Voice / Card`, `Panel / Anatomy` | ✅ `GlassPanel` (`plain`, `frost`, `mica`, `liquid`, `clear`, `tinted`, `smoked`, `prism`; `liquid` = Standard suavizado) |
| **SectionLabel** | Título de grupo em caixa de frase (`text-[12px] font-semibold`); **eyebrows proibidos** em toda a app — sem uppercase, mono ou tracking largo | Página 01 e 02 (legado Penpot) | ✅ `GroupLabel` / `SectionTitle`; `.eyebrow` removido |
| **Divider / Rule** | Divisores horizontais/verticais, header rule, row divider | `Row divider` (54×), `Header rule` (16×), `Rule / *` | ⬜ componente `Separator` (simples) |
| **AccountCard** | Ver 2.3 | — | 🧩 |
| **TokenSwatch / SwatchRow** | Apenas no Design OS (documentação de tokens); não é UI de produto | `Design Tokens / Core` | 🧩 Foundations (não generalizar para a app) |
| **DataTable / KeyValue** | Tabelas de especificações/tokens apenas na documentação | `Specs / Variants Table`, `Design Tokens / Core` | ⬜ P2 se houver página de definições |
| **RichText / Markdown** | Mensagens com formatação (negrito/itálico/riscado/código/citação) via `formatting` do manifesto; parser em `src/lib/formatting.ts`. Listas/markdown completo ainda não | `formatting` no manifesto (ver `docs/EXTENSIONS.md`) | 🟡 parcial |

### 2.7 Fundações visuais (não são componentes de produto, mas reutilizáveis)

| Padrão | Implementação |
| --- | --- |
| **Aurora surface / veils / bloom** | `.aurora`, `.aurora::before`, `.aurora::after`, `.aurora-interactive`, `.aurora-button`, `.aurora-wash`; primary em camadas `.aurora-layered` (`.aurora-pattern` + `.aurora-veil-*` + `.aurora-rims` → `.aurora-glass` → `.aurora-content`) em `src/index.css` |
| **Glass materials** | `.glass` (segue `data-glass`; default `liquid` Standard), `.glass-frost`, `.glass-mica`, `.glass-liquid`, `.glass-clear`, `.glass-tinted`, `.glass-smoked`, `.glass-prism`, `RefractiveGlass`/`RefractiveButton`, `LiquidOpticsDefs`, `@nkzw/liquid-glass` |
| **Focus ring** | `:focus-visible` global (2 px outline rose, offset 2) + `.focus-aura` (box-shadow glow) em botões/ícones + `.focus-gradient` em `Input` e composer: anel gradiente Aurora com entrada animada `focus-ring-in` (240 ms, opacity + scale) e glow exterior enquanto se escreve (`data-typing` via `useTypingGlow`, 650 ms após a última tecla) |
| **Bloom/Backdrop decorativo** | Círculos desfocados com `--accent-*` e `blur-[90–130px]`; classes `.animate-float`, `.animate-float-slow`, `.animate-breathe` |
| **Grain** | `.grain::after` (ruído SVG subtil) para superfícies de marca |
| **Motion** | `Reveal` (scroll reveal), `AnimatePresence` (scheduled, mensagens, typing, ReplyHeader reply/edit), `motion` springs (swatch), popover `.overlay-popover` (entrada/saída CSS), popovers clip-path do tray/schedule/emoji (240 ms) e cascata partilhada `.attach-option`/`.cascade-option` (280 ms expo-out, fade + blur + subida + scale, stagger 32 ms; tray ~460 ms no total; repete na troca de tab de emojis e schedule), focus ring `focus-ring-in` (240 ms) + transição do glow de escrita; `tw-animate-css` disponível para `animate-in`, `fade-in`, `slide-in-from-*` (evitar `transform` em `Popover.Content`/`Tooltip.Content` Radix) |

---

## 3. Contratos de comportamento a preservar

Extraídos de `Specs / States & Content Contract`, `Specs / Naming & Grouping` e
`Specs / Variants Table`:

1. **Temas:** Light e Dark partilham os mesmos nomes de tokens; a sidebar é sempre escura
   em ambos (superfícies plum), com texto claro. Não duplicar componentes por tema.
2. **Variantes estruturais:** ThreeColumn = 3 colunas (`288 + 376 + 776`), Traditional e Kitchen
   Sink = 2 colunas (`288 + 1152`). A `Inbox list` só existe em ThreeColumn; nas outras a lista
   vive na Sidebar. No mobile, a sidebar colapsa (drawer) e a conversa ocupa 100%.
3. **Mensagens agrupadas:** mesmo remetente, sem avatar repetido, bolhas com raio 18
   (canto “tail” 6 px), gap 4 px, **um único meta/timestamp** por grupo.
4. **Envio:** `Send` só fica ativo em Aurora quando o draft tem conteúdo; caso contrário
   fica neutro/desativado. `Enter` envia, `Shift+Enter` nova linha. O composer em foco usa
   `.focus-gradient` (anel gradiente Aurora animado na entrada + glow exterior ao escrever,
   abrangendo o sheet inteiro quando reply/edit está aberto).
5. **IA:** AI draft não existe por agora (botão/chips removidos); mantém-se apenas
   “Strawberry Intelligence · On · suggestions only” como estado informativo.
6. **Agendamento:** o botão `Agendar` fica ao lado do `Send`, na mesma linha de ações do input, e aparece
   em qualquer conversa com `sendText`, fora de edição, independentemente do draft ter
   texto (reply é permitido e viaja como
   citação). Escolher hora **não envia nem agenda**: apenas guarda `draftSendAt` por
   conversa (persistido com os drafts) e mostra uma pill compacta com a hora e limpar.
   O `Send` é o único commit: sem hora envia já; com hora agenda para então (com texto,
   citação e anexos). `Enter` mantém-se sempre `Enter to send` (envia já, ignora a hora). O agendamento é local; a capability
   `schedule` fica reservada a providers
   nativos. Abre um `SchedulePopover` ancorado (não-modal, `.overlay-popover`, 328 px,
   `max-w-[calc(100vw-24px)]`, `overflow-x-hidden overflow-y-auto`) **só com inputs e
   botões** — sem título, ícone, preview nem rodapé informativo; o foco inicial é o campo
   de texto e o vapor do `Input` fica clipado no wrapper para não criar scroll horizontal.
   O campo aceita data/hora em linguagem natural PT/EN (`amanhã às 9h`, `sexta 18:30`,
   `em 2 horas`, `25/12 09:00`, `next monday 9am`…). Por baixo ficam duas abas ARIA
   (`Sugestões` / `Calendário`). Em `Sugestões`, com o campo vazio, aparecem como botões
   os presets contextuais (`Em 1 hora`, `Hoje, 20:00` se ainda for futuro, `Amanhã, 09:00`,
   `Segunda, 09:00`) e, ao reagendar, a seleção atual; ao escrever, o parser mostra **um**
   botão de sugestão clicável (etiqueta absoluta + tempo relativo) e nada é selecionado
   automaticamente — o botão `Guardar hora` só ativa depois de escolher preset/sugestão. Clicar seleciona; `Enter` na query confirma a sugestão numa só ação e o segundo clique numa opção já ativa (preset/sugestão) também confirma. Com seleção por guardar, clique-fora não fecha o popover (só `Fechar`/`Esc`/guardar). Quando já existe hora, o rodapé tem `Limpar` (a pill e a strip mantêm os seus X com tooltip do DS, nunca `title` nativo; idem o trigger `Agendar`, que fica em tokens `berry` quando há `draftSendAt`). Datas sem hora
   → `09:00`; hora sem data → hoje se ainda der, senão amanhã; texto inválido ou passado →
   erro inline, nunca correção silenciosa. Em `Calendário`, o mês compacto + hora `HH:MM`
   substituem as sugestões (escolher dia ou mudar para hora válida ativa `Guardar hora`; dia cuja hora composta já passou rola para amanhã à mesma hora; hora
   inválida → erro). Mudar para `Calendário` limpa a query e escrever volta a `Sugestões`.
   A troca de abas anima com fade + blur + `scaleY` no painel e o contentor estica/encolhe
   entre as alturas medidas (`AnimatePresence mode="popLayout"`, ~0,28 s; com reduced motion
   não há tween de altura nem blur).
   `Guardar hora` é secundário (o `Send` continua o único primary Aurora); seleção em tokens
   `berry` do tema (`border-berry/45`, `bg-berry/[0.06]`, `text-berry` — a mesma convenção dos cartões selecionados). O `Send` agenda **várias** mensagens por conversa,
   com texto + citação (`replyTo`) + anexos (bytes em IndexedDB, metadados no localStorage).
   A strip fica imediatamente acima do composer até ser entregue/cancelada e mostra hora
   calculada de `sendAt` (epoch ms), preview e ações `Editar hora` (reabre o picker com a
   hora atual como seleção), `Editar` (move para o draft e cancela), `Enviar já` e cancelar
   (X). O envio é feito por um runner local (tick 15 s + foco/visibilidade + arranque) pelo
   mesmo caminho de `sendMessage`; tolerância de 60 min para atrasos (ex.: app fechada),
   acima disso fica `Atrasada` à espera de decisão; falhas deixam a bolha `failed`/`Retry`
   existente. A sidebar conta mensagens agendadas e a vista `Scheduled` mostra a próxima
   hora por conversa.
7. **Anexos:** escolher ou arrastar um ficheiro cria um chip removível acima do input;
   nada é enviado até `Send`. O tray do clipe só abre com a capability `media` (sem ela,
   só toast) e é um `Dropdown` **não-modal** (`modal={false}`) da plataforma com
   `DropdownItem`s numa grelha 2×3 sem cabeçalho nem rodapé (Fotos & ficheiros, Câmara,
   Documento, Localização, Sondagem, Cartão de contacto) onde só *Fotos & ficheiros* está
   disponível — escolhê-la (clique ou Enter) fecha o menu e abre o `input[type=file]`
   (`image/*,audio/*`); as restantes ficam `disabled` com a descrição “em breve” (sem realce,
   cores AA por tokens). Com o tray aberto, um clique noutro controlo do composer (Emoji,
   microfone, Enviar, …) fecha o tray e executa a ação nesse mesmo clique, como no popover de
   emojis. Nota de voz não entra no tray (o composer já tem o botão dedicado de microfone);
   Stickers vivem no popover de emojis.
8. **Reply / Edit:** header encaixa 20 px atrás do composer; X descarta; citação da última
   mensagem; texto e ícones sobre Aurora são `#2B0F18`; raio 22. Edit usa o mesmo header
   (Pencil, “Editing message”, quote original) e edita a textarea; Save atualiza a bolha
   e marca `Edited`.
9. **Dados canónicos:** contactos de demonstração (Ana Martins, AM) e identidade do utilizador
    definida no onboarding (`profile.name`, iniciais dinâmicas, contagem real de
    `authByExtension`). Nunca “Alex Ferreira” nem “4 accounts connected” da referência.
10. **Ordem dos blocos da sidebar (contrato com a miniatura):** a sidebar real
    (`src/components/app/Sidebar.tsx`) e a miniatura sem texto
    (`SidebarWireframe` em `src/components/preferences/SidebarLayoutPicker.tsx`) seguem
    exatamente esta sequência: 1 BrandMark + barra do nome · 2 botão primário (CTA) ·
    3 campo de search · 4 grupo de navegação Inbox · People · Scheduled · Archive
    (4 linhas ícone + barra/pill) · 5 linha de filtro (dropdown com filtro ativo + contador discreto de não-lidas) + linhas de mensagens · 6 cartão de
    conta no fundo (avatar circular + 2 linhas). Qualquer alteração de ordem na sidebar
    real tem de ser replicada na miniatura e vice-versa. A sidebar é sempre ameixa escura
    nos dois temas; não existem variantes de cor nem `data-sidebar`.
11. **Pessoas (ligação manual, estilo Beeper) e linhas da sidebar:** uma pessoa
    é um grupo **criado pelo utilizador** (`people: Person[]` na store, persistido):
    `{ id, conversationIds[], name?, avatar?, note? }`. Nunca há associação
    automática por nome/telefone/endereço de correio; só DMs entram numa pessoa e grupos nunca
    são fundidos. Ligações órfãs (conversas que já não existem) são limpas na
    hidratação; uma pessoa sem conversas desaparece; um avatar escolhido a partir
    de uma conversa desassociada volta a automático. Na sidebar há **uma linha
    por pessoa** (avatar da pessoa + um badge por plataforma distinta das
    ligadas, não-lidas agregadas, preview/hora do membro mais recente da vista)
    e uma linha por cada conversa não ligada. A pesquisa da sidebar encontra a
    pessoa pelo nome + títulos/handles (`title`/`subtitle`) das conversas
    ligadas (o preview só conta nas conversas soltas). Abrir uma pessoa seleciona
    a conversa ligada não-lida mais recente ou, sem não-lidas, a mais recente.
    Vista **Pessoas** = pessoas + DMs soltas; **Agendadas** agrupa por pessoa só
    os membros com agendados; **Arquivo** mostra uma linha por pessoa (com os
    membros arquivados). No header da conversa ativa, o avatar/badge continuam a
    ser os da própria conversa; se a pessoa tem 2+ conversas ligadas aparece a
    pill compacta `PersonChatSwitcher` (avatar + plataforma + não-lidas de cada
    conversa; escolher troca de chat; no fim, arquivar **só** a conversa ativa).
    **Arquivo:** o painel de detalhes arquiva a **pessoa inteira** (todas as
    conversas ligadas; se não houver pessoa, a conversa; grupos = conversa) com
    toast + Desfazer; o menu de contexto da linha de pessoa arquiva/remove a
    pessoa, o menu de uma conversa solta arquiva/remove a conversa. Mensagem nova
    numa conversa de uma pessoa toda arquivada (todos os overrides `true`)
    desarquiva a pessoa toda (SSE e sync); uma conversa arquivada
    individualmente só sai do Arquivo com mensagem própria
    (`autoUnarchiveIdsOnNewMessage`). **Avatar da pessoa:** automático = avatar
    da primeira conversa ligada (ordem de ligação, estável); editável para o
    avatar de outra ligada, imagem local comprimida (`compressImage`, JPEG/WebP
    ≤ 160 KB) guardada como data URL, ou de volta a automático; os badges de
    plataforma mantêm-se sempre. **Painel de detalhes:** ver linha
    `ContactInfoDrawer` em §2.4; abas Info/Ficheiros; os anexos do separador
    Ficheiros vêm só das mensagens guardadas (`messages`) das conversas
    abrangidas e nunca entram na pesquisa da sidebar nem na pesquisa da conversa.
12. **Espaços (subgrupos) e seletores do header:** os grupos de um espaço
    aparecem no painel do sidebar (chevron na linha, abre por clique ou hover 350 ms;
    fecha 250 ms após sair) e no `SpaceGroupSwitcher` do header, ambos a usar a
    mesma composição `SpaceGroupsPanel` e a superfície escura `bg-sidebar`
    (`#1A1418` no claro) com raio 16; sem badges de plataforma por linha quando todos
    os grupos são da mesma plataforma. O cabeçalho mostra mosaico, nome e contagem
    (sem descrição do espaço). Cada linha mostra apenas a **descrição real do
    grupo** (`description`), nunca a última mensagem/preview como fallback; essa
    descrição tem tooltip multi-linha só quando está truncada. O ícone de megafone
    (comunicados) tem tooltip com o respetivo rótulo e é o mesmo `SpaceAnnounceIcon`
    usado no `ContactDrawer` (só ícone, sem badge textual). Datas, títulos de linhas,
    badges e o chevron «Ver grupos do espaço» não têm tooltip (o chevron mantém
    só `aria-label`). A linha selecionada dentro do painel segue o padrão das
    conversas da sidebar — pill `bg-sidebar-raised` com realce interior, barra
    Aurora à esquerda e título `text-rose` —, sem check de dropdown; a data da
    última mensagem fica na extrema direita, depois do badge de não-lidas. Trocar
    de grupo (ou de conversa no `PersonChatSwitcher`) **mantém o painel/menu
    aberto**, atualizando apenas a linha selecionada; no header o estado do
    seletor (`HeaderSwitcherState`) vive no `ConversationView`, fora da pane
    remontada por conversa, para o menu sobreviver à troca. O `PersonChatSwitcher` do
    header usa a mesma superfície escura e a mesma seleção-padrão de chat
    (pill raised + barra Aurora + título `text-rose`, sem check) para os dois
    switchers serem irmãos. Clicar na linha de um espaço no sidebar reabre o
    **último grupo aberto** nesse espaço (`lastSpaceGroupBySpace`,
    persistido por chave `account:spaceId`), não o palpite de não-lida/mais
    recente; se o espaço já estiver ativa o clique fecha a conversa como antes.

---

## 4. O que já existe neste repositório

```
src/components/ui/
  AccordionCard.tsx ✅ AccordionCard / AccordionSection / AccordionCollapse / AccordionChevron (cartão de detalhes expansível animado; usado em Contas e Extensões)
  Avatar.tsx       ✅ Avatar (tons, tamanhos, online, platformColor)
  Badge.tsx        ✅ Badge (count Aurora em camadas + gloss Berry Bubble, soft, outline, semantic)
  BrandMark.tsx    ✅ Berry Bubble SVG (gradiente ligado aos tokens)
  Button.tsx       ✅ Button + IconButton (Aurora/secondary/ghost/destructive/glass; tooltip opcional)
  Dropdown.tsx     ✅ Dropdown (Radix DropdownMenu: trigger, content, item, radio/checkbox, label, separator, group; `surface="sidebar"` + `DropdownItemShell`)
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
  Calendar.tsx     ✅ Calendar (grelha mensal, teclado, seleção berry; usado no SchedulePopover)
src/components/app/conversation/
  ConversationComposer.tsx ✅ composer real (envio, reply/edit, anexos, emojis, agendamento)
  SchedulePopover.tsx      ✅ popover de agendamento (só inputs/botões: texto → sugestão clicável; presets quando vazio; abas Sugestões/Calendário)
  ContactDrawer.tsx        ✅ painel de detalhes (pessoa ou conversa): ações, conversas ligadas, nota, contacto, ficheiros
  ContactFilesTab.tsx      ✅ separador Ficheiros (anexos das conversas abrangidas por categoria — imagens/vídeos/áudios/stickers/ficheiros — mais recentes primeiro)
  ContactLinkPicker.tsx    ✅ seletor pesquisável de DMs para «Associar conversa»
  SpaceGroupsPanel.tsx ✅ painel partilhado de grupos do espaço (superfície escura; sidebar Popover + header Dropdown; seleção = linha ativa da sidebar)
  SpaceGroupSwitcher.tsx ✅ pill/dropdown no header para trocar de grupo dentro do espaço (mantém aberto ao trocar)
  PersonChatSwitcher.tsx   ✅ pill/dropdown no header para trocar entre conversas da mesma pessoa (mesma superfície e seleção-padrão de chat; mantém aberto ao trocar)
  sidebarChatRow.ts        ✅ classes partilhadas da linha de chat (pill raised, realce interior, barra Aurora) usadas pelos painéis escuros
src/components/app/ChatAvatars.tsx ✅ PlatformBadge, ConversationAvatar e PersonAvatar (avatar + badges de plataforma)
src/lib/
  people.ts                ✅ modelo puro de pessoas (ligação/desligar/fundir, avatar, auto-arquivo, anexos) — testes em people.test.mjs
  sidebarRows.ts           ✅ linhas da sidebar (pessoa/conversa), contagens de navegação e do filtro — testes em sidebarRows.test.mjs
src/components/showcase/
  ThemeCustomizer.tsx   Theme Studio (aparência, acento, custom colour, glass)
  Foundations.tsx       Tokens, tipografia, raios, Glass Lab
  ComponentsPreview.tsx Demo de primitivos e padrões de mensagem
  InboxPreview.tsx      Composição viva do inbox (envio, schedule, reply/edit)
src/components/preferences/
  NameField.tsx         Nome (onboarding + Settings)
  LanguagePicker.tsx    PT-PT / EN (onboarding + Settings)
  ThemePicker.tsx       Light / Dark / System
  GlassPicker.tsx       7 swatches de vidro
  SidebarLayoutPicker.tsx / SidebarWireframe  Layout Strawberry + miniatura
  NotificationSoundControls.tsx  Som de notificação + teste (onboarding + Settings)
  AccountSetup.tsx      Login QR (3 s) / cookies real (onboarding + Settings)
src/components/onboarding/
  Onboarding.tsx        Fluxo de primeiro arranque (5 passos, rail de passos à esquerda)
  WelcomeIntro.tsx      Ecrã inicial "Welcome to Strawberry" (letras 1 a 1; clique/tecla ou ~3 s)
  AccountsStep.tsx      Contas por extensão instalada (reutiliza AccountSetup)
  SettingsTourStep.tsx  Miniatura minimalista (só contentores) com cursor até à engrenagem; abre as definições em fade
src/lib/
  profile.ts            Zustand persist strawberry-profile-v1
  i18n.ts               Dicionário tipado PT-PT / EN
  useTypingGlow.ts      Hook global: data-typing no .focus-gradient mais próximo (glow ao escrever)
  scheduleTime.ts       Parser PT/EN + formatação + presets + tolerância (testes em scheduleTime.test.mjs)
  useNow.ts             Relógio de 30 s para etiquetas relativas
  useScheduledSender.ts Runner local dos agendados (montado no DesktopApp)
```

**Próximos componentes a extrair por ordem sugerida:** `Composer`, `ConversationRow`,
`NavItem`, `Sidebar`, `MessageBubble`/`MessageGroup`,
`ScheduledStrip`, `AttachmentTray`, `Drawer/Sheet`,
`Dialog/AlertDialog`, `CommandPalette`, `EmptyState`,
`Spinner/Skeleton`, `Progress`, `Checkbox/Radio/Slider`.
