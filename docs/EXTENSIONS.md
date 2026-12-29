# Extensões Strawberry — protocolo Bridge v1.1 + v1.2 + v1.3 + v1.4 + v1.5 + v1.6 aditivo

Uma extensão liga uma plataforma de mensagens à caixa de entrada unificada
**sem correr dentro do WebView**. É um servidor (bridge) ou, mais tarde, um
binário sidecar gerido pelo core Rust, que fala com a app através deste contrato.

## Manifesto (`manifest.json`)

Ver `samples/echo-bridge/manifest.json`. Esquema validado em
`src/lib/extensions/manifest.ts` (`validateManifest`).

| Campo | Obrigatório | Notas |
|---|---|---|
| `id` | sim | `com.exemplo.plataforma` (minúsculas, pontos e hífenes) |
| `name`, `version` | sim | |
| `platform.name/color` | sim | Nome/cor mostrados na sidebar e no dot |
| `transport` | sim | `bridge` (HTTP/SSE) ou `sidecar` (executado pelo core via stdio — M2, ver abaixo) |
| `endpoint` | bridge | URL base, ex.: `http://127.0.0.1:8787` |
| `localBridgeDir` | — | Pasta relativa (dentro do projeto) com o `server.mjs` da bridge que o núcleo pode arrancar/parar ao ligar/desligar a extensão. Ausente = bridge gerida externamente (a app só se liga ao `endpoint`) |
| `entrypoint` | sidecar | Caminho do executável dentro do pacote |
| `capabilities` | sim | ⊆ `sendText media reactions reply edit delete typing readReceipts groups calls videoCalls schedule search voiceNotes block` |
| `auth.type` | — | `none \| apiKey \| oauth2 \| qr \| usernamePassword \| cookies` |
| `auth.fields` | — | Campos do formulário de ligação (chave, rótulo, `secret`) |
| `permissions` | — | Declaradas e confirmadas pelo utilizador ao importar (ex.: `network:127.0.0.1`) |
| `protocol` | — | Versão do protocolo (`bridge/1.1` nas extensões atuais) |
| `sessionDirHint` | — | Onde a bridge guarda a sessão local (mostrado ao remover) |
| `limits` | — | Limites de conteúdo da bridge em bytes (objeto; ex.: `{ "imageBytes": 10485760 }`). Ausente = a app assume 10 MiB. Ver "Media" |
| `formatting` | — | Sintaxe de formatação que a plataforma usa (`{ rules, escape?, combinations? }`; ver "Formatação"). Ausente = sem ações de formatação e bolhas em texto simples |

## Endpoints da bridge

Tipos normalizados em `src/lib/providers/types.ts`
(`Conversation`, `Message`, `ProviderEvent`).

```
GET  /health                    → { "ok": true }
GET  /capabilities              → { "capabilities": ["sendText", ...] }
GET  /conversations             → Conversation[]        (providerId é ignorado; a app usa o id da extensão)
GET  /conversations/:id/messages→ Message[]
GET  /conversations/:id/messages/search?q=…&limit=… → { messages: Message[], total?: number } (v1.3, opcional)
POST /conversations/:id/block { blocked }             (v1.8, opcional; capability block)
POST /auth/step { challengeId, values }               (v1.8, opcional; passo de autenticação)
POST /messages/send { conversationId, text, replyTo?, attachments? } → Message
POST /messages/edit { messageId, text }
POST /messages/react { messageId, reaction }
POST /messages/hide { conversationId, messageId }   (opcional; ver abaixo)
POST /messages/delete { messageId }                 (v1.2, opcional; ver abaixo)
POST /messages/typing { conversationId, typing }    (opcional; ver abaixo)
POST /messages/read { conversationId, messageIds }  (v1.4, opcional; ver abaixo)
GET  /events                    → SSE, `data: <ProviderEvent JSON>`
```

**Ocultar mensagens (`/messages/hide`, opcional):** quando o utilizador remove
uma mensagem na app, esta regista-a localmente **e** chama
`POST /messages/hide` (fire-and-forget). Se a bridge implementar o handler
`hide`, deve persistir o id como oculto, removê-lo da sua store e nunca mais
o devolver nas listas — assim a remoção sobrevive a reconnects e a outras
instalações da app. Sem handler, a remoção fica só no cliente. Ocultar na
bridge **não** apaga nada no provider (para isso existe a capability `delete`,
quando o provider a suporta).

**Bridge v1.2 (aditivo — manifestos `bridge/1.1` continuam válidos):**

- **`POST /messages/delete` — delete remoto ≠ hide.** Apaga a mensagem *no
  provider* (ex.: `deleteMessages` no Telegram via MTProto, redact no Matrix,
  `delete` no Baileys). Só declarar a capability `delete` se o handler chamar
  mesmo o upstream. Sem handler, o harness responde **501** — comportamento
  honesto: a app sabe que nada foi apagado fora do cliente e faz fallback para
  remoção local + hide. Ao apagar, emitir também o evento SSE
  `{ "type": "message.deleted", "conversationId": ..., "messageId": ... }`
  para outras sessões convergirem.
- **`POST /messages/typing { conversationId, typing }` — typing de saída
  (opcional, dispatch `typing`).** A app avisa quando o utilizador começa,
  refresca e para de escrever (fire-and-forget, só em conversas com a
  capability `typing`). Sem handler, o harness responde **501** e a app
  ignora — declarar `typing` para o indicador de entrada (evento SSE
  `typing`) continua válido; a bridge só declara a capability nos dois
  sentidos se implementar entrada **e** saída. Ex.: Signal usa o RPC
  `sendTyping` do signal-cli (DM `{recipient:[id]}`, grupo `{groupId:id}`,
  parar com `{stop:true}`; o indicador upstream expira ao fim de 15s).
  Para o indicador de **entrada** (evento SSE `typing`), a bridge tem de
  garantir que o upstream lhe entrega o estado de escrita antes de o
  normalizar: ex.: no WhatsApp/Baileys é preciso subscrever a presença por
  conversa (`presenceSubscribe(jid)`) — sem subscrição, o WhatsApp não
  envia `presence.update` nenhum; no Signal, os `typingMessage` chegam no
  stream `receive` sem subscrição extra. Emitir `typing: false` em todos
  os sinais de paragem do upstream (STOP_TYPING, `paused`/`available`
  consoante a plataforma) — emitir só o `true` deixa o indicador preso.
  Em grupos, incluir `authorId`/`authorName` no evento `typing` (id do membro
  igual a `Conversation.members[].id`, e nome) para a app mostrar quem está a
  escrever; sem esses campos o indicador fica genérico (“alguém”).
- **`replyTo.id`:** o envio recebe `replyTo: { id?, author?, text? }`. Resolver
  primeiro pelo `id` (sem ambiguidade com textos duplicados) e só depois pelo
  fallback `author`/`text` (clientes antigos). As mensagens recebidas devem
  trazer o `id` da mensagem citada sempre que o upstream o expuser.
- **Áudio:** `AttachmentRef.kind` aceita agora `"audio"` e `"voice"` (nota de
  voz), com `durationMs` opcional. Áudio descarregado expõe-se como os outros
  anexos (URL via `/media/:id`); um anexo recebido com `kind: "audio"|"voice"`
  e `url` é reproduzível na app. Nunca inferir `"voice"` de um ficheiro
  genérico enviado pelo utilizador — voz é-semântica do upstream (ex.: ptt).
- **Envio de media (M1b):** anexos em `send` com `dataBase64` são enviados ao
  provider (Matrix: upload `/media/v3/upload` → `mxc://` + `m.image/m.audio/
  m.video/m.file`; WhatsApp: Baileys image/audio/ptt/video/document). Cada
  anexo é uma mensagem própria no provider; a legenda vai no primeiro. Anexo
  sem `dataBase64` → **501** (nunca fingir envio). Só declarar `media` se o
  envio estiver mesmo implementado.

**Bridge v1.3 (aditivo — manifestos `bridge/1.1` continuam válidos):**

- **`GET /conversations/:id/messages/search?q=…&limit=…` — pesquisa no histórico do provider.** Opcional; devolve `{ "messages": Message[], "total"?: number }` (a bridge pode limitar os resultados devolvidos e declarar o total real). Só declarar a capability `"search"` no manifesto/`capabilities` quando o handler pesquisa mesmo o histórico do provider. Sem handler, o harness responde **501** — a app faz fallback honesto para pesquisa local sobre as mensagens já carregadas e indica isso na interface. Nunca declarar `search` se a bridge apenas filtra a cache local da app.
- **`search` no stdio:** mesmo contrato, com `params: { conversationId, q, limit? }` → `{ messages, total? }`, e 501 quando não implementado.

**Bridge v1.4 (aditivo — manifestos `bridge/1.1` continuam válidos):**

- **`POST /messages/read { conversationId, messageIds }` — confirmação de leitura de saída (dispatch `read`).** A app avisa o provider de que estas mensagens foram lidas localmente, para o remetente ver o "lido/visto" na plataforma dele. Só é chamado quando a definição "Enviar confirmação de leitura ao servidor" está ligada (ligada por omissão), só em conversas com a capability `readReceipts`, e só com o **diff de ids recém-lidos** — sem reenvio retroativo: ler com a definição desligada e ligá-la depois não envia recibos atrasados. Sem handler, o harness responde **501 honesto** e a app ignora (fire-and-forget, como o typing; o estado local de leitura — badge/`readMessageIds` — nunca depende deste envio).
- **Semântica por provider:** `messageIds` são os ids recém-lidos localmente. Bridges com recibo **por mensagem** (WhatsApp: `readMessages(keys)` do Baileys; Signal: `sendReceipt` do signal-cli, que vai ao autor de cada mensagem — sem parâmetro de grupo) confirmam cada um; bridges com recibo **cumulativo** (Matrix: `m.read`) podem usar só o último id. Só declarar a capability `readReceipts` quando o handler confirma mesmo a leitura no upstream.
- **Clarificação da capability `readReceipts`:** a partir da v1.4 significa **enviar** confirmação de leitura. Receber o "lida" das minhas mensagens continua a ser o `status: "read"` via `message.updated` — as duas direções são independentes.
- **No stdio:** método `read` com `params: { conversationId, messageIds }` → `{ ok: true }`, 501 quando não implementado.

**Bridge v1.6 (aditivo — manifestos `bridge/1.1` continuam válidos):**

- **`voiceNotes` — gravar e enviar notas de voz (capability distinta de `media`).**
  `media` continua a cobrir anexar/enviar/receber ficheiros (imagens, áudio
  genérico, documentos); `voiceNotes` acrescenta a gravação end-to-end na app:
  parar a gravação cria um anexo pendente `kind: "voice"` (com mini-preview)
  que só sai no **Send normal** — nunca envio imediato ao parar, nunca legenda
  (o texto do rascunho fica preservado). Teto de 300 s; abaixo de ~1 s a nota
  é descartada com aviso. **Só declarar `voiceNotes` quando gravação + envio
  estiverem mesmo implementados de ponta a ponta nesse provider** (a mesma
  regra de honestidade de `media`, `search` e `delete`): sem a capability, o
  botão de microfone **não é renderizado** na UI — comportamento correto,
  em vez de fingir um envio que o provider vai recusar ou tocar mal.
- **`AttachmentRef.waveform` (notas de voz recebidas/enviadas):** picos da
  forma de onda **normalizados para 0..1** (`number[]`, opcional), ao lado de
  `durationMs`. A app usa-os para as barras do player; sem `waveform`, degrada
  para barras geradas a partir da duração/chip. Uma bridge deve incluir
  `waveform` quando a conhece (ex.: calculada dos bytes recebidos) e
  preservá-la ao devolver a `Message` enviada — nunca inventar picos para
  ficheiros que não são voz.
- **Formato — transcodificação é bridge-side:** o `MediaRecorder` do Chromium
  (WebView2/Chrome) grava tipicamente `audio/webm;codecs=opus`. As notas PTT
  do WhatsApp exigem `audio/ogg;codecs=opus`: a bridge do WhatsApp transcodifica
  webm/opus → ogg/opus com ffmpeg **quando ele existe no runtime** e só marca
  `ptt: true` com o formato final ogg/opus; sem ffmpeg (ou se falhar), degrada
  para mensagem de áudio normal reproduzível — nunca webm cru fingindo ser PTT.
  A bridge do Signal aceita `kind: "voice"` e envia no formato gravado (sem
  transcodificação nesta fase); a reprodução de webm em alguns clientes Signal
  pode não tocar — ogg/opus é o formato seguro. Ambas declaram `voiceNotes`
  (manifestos v0.2.0); Instagram/Messenger não (ver `docs/BRIDGES.md`).
- **`dataBase64` continua send-only:** os bytes da nota vivem só no payload
  de envio (em memória, para o Retry durante a sessão) e **nunca** são
  persistidos nem devolvidos em mensagens — ver "Media"/Persistência acima.
  A bridge converte para o formato do upstream e devolve a `Message` sem
  bytes (com `url`/`id`/`mimeType`/`durationMs`/`waveform` quando os tiver).

**Bridge v1.7 (aditivo — manifestos `bridge/1.1` continuam válidos):**

- **Capabilities com features:** `GET /capabilities` e o método stdio `capabilities` passam a devolver `{ capabilities, protocol: "bridge/1.7", features: [...] }`. Features atuais: `messages.page` (paginação de `messages`) e `media.file` (media local por ficheiro em stdio). Apps antigas ignoram os campos extra; apps novas usam `features` para escolher o caminho rápido e mantêm fallback para bridges antigas.
- **Paginação de mensagens:** `GET /conversations/:id/messages?limit=N&before=<cursor>` e, em stdio, `messages { conversationId, limit?, before? }`. Sem `limit` nem `before`, a resposta continua a ser o array nu (compatibilidade). Com parâmetros, a resposta é `{ messages, hasMore, nextCursor?, total? }` com as mensagens por ordem ascendente (mais antigas → mais recentes); `before` é um cursor opaco (id da mensagem mais antiga já conhecida) e devolve a página imediatamente anterior. `limit` por omissão 50, máximo 200; inválido → 400. Cursor desconhecido/expirado → 410 (a app reinicia a paginação nessa conversa). O harness trata a paginação sobre a lista que `handlers.messages(conversationId)` devolver; o provider só precisa de guardar mais histórico se quiser páginas além da sua janela em memória.
- **Media por ficheiro em stdio (`media.file`):** novo método opcional `getMediaFile { id }` que devolve `{ path, contentType?, sizeBytes?, filename? }` com `path` relativo à pasta de sessão da bridge, sempre dentro de `media/` (ex.: `"media/served-<hash>.jpg"`). O harness descarrega/obtém os bytes pelo handler `getMedia(id)` existente, grava-os atomicamente em `$STRAWBERRY_SESSION_DIR/media/` (teto 256 MiB → 413) e devolve o caminho. A app valida o caminho, copia/estagia para a sua cache e serve-o pelo protocolo de assets local — os bytes nunca passam em base64 pelo JSON-RPC. `getMedia` mantém-se para compatibilidade, mas o harness limita o inline a `STRAWBERRY_MEDIA_INLINE_MAX_BYTES` (por omissão 8 MiB) e responde 413 acima disso. HTTP continua a servir `GET /media/:id` em streaming, sem alterações.
- **Limites opcionais no manifesto:** `limits.mediaBytes` e `limits.inlineMediaBytes` documentam os tetos da extensão (o harness aplica os defaults acima quando ausentes).

**Bridge v1.8 (aditivo — manifestos `bridge/1.1`+ continuam válidos):**

- **Capacidades por conversa:** cada `Conversation` pode incluir `capabilities: Capability[]`, um subconjunto das capacidades do manifesto que se aplica àquela conversa (ex.: um canal só de leitura omite `sendText`/`media`). A app faz sempre a interseção com o manifesto instalado — a conversa nunca pode acrescentar capacidades. Sem o campo (bridges antigas), valem todas as do manifesto. A bridge deve calcular este campo a partir do tipo de chat e das permissões do utilizador (canais, grupos restritos, DMs bloqueadas).
- **Restrições de escrita:** `Conversation.sendRestriction?: "channel" | "permissions" | "blocked"` explica porque é que a conversa não aceita escrita; `Conversation.blocked?: boolean` marca uma DM bloqueada pelo utilizador. Quando o utilizador não pode escrever, a app substitui o composer por uma barra de estado (canal só de leitura, sem permissão, conta bloqueada com botão para desbloquear) e o store recusa envios. A conversa bloqueada deve continuar a ser devolvida em `/conversations` (com `blocked: true`) até ser desbloqueada, para o utilizador ter onde desbloquear.
- **Bloquear/desbloquear (capability `block`, opcional):** `POST /conversations/:id/block` com `{ "blocked": true|false }` (stdio: método `block` com `{ conversationId, blocked }`). Só faz sentido em DMs; a bridge deve emitir `conversation.updated` no sucesso. Sem handler, 501. Enquanto bloqueada, a bridge não entrega mensagens novas nem typing desse contacto.
- **Desafio de autenticação em vários passos (2FA):** `GET /auth/status` / `authStatus` pode devolver `state: "waiting_step"` e `challenge: { id, title?, detail?, fields: [{ key, label, kind?: "text"|"password"|"code", secret?, placeholder? }] }`. O utilizador submete os valores com `POST /auth/step` (`{ challengeId, values: { "<key>": "..." } }`; stdio: `authStep`) e a resposta é o novo `AuthStatus`. Ex.: o login por QR do Telegram pede a password de dois fatores depois de aprovado no telemóvel. Estados `AuthState` passam a incluir `waiting_step`; quem não conhece o estado ignora-o como qualquer estado desconhecido.

**Grupos e recibos por membro (aditivo — sem nova versão de manifesto):**

- **`Conversation.members?: ConversationMember[]`** — só em `kind: "group"`. Cada membro: `{ id, name, initials?, tone?, avatarUrl?, role?: "owner" | "admin" | "member", isSelf?, nameSource?: "contact" | "profile" | "fallback", aliases?: string[] }`. `id` é estável no provider e é o mesmo usado em `Message.authorId`/`Message.readBy`; quando existe DM com a pessoa na mesma conta/provider, o `externalId` dessa DM é igual ao `id` do membro (é o que permite clicar no membro na lista do grupo e abrir a DM). `isSelf: true` marca o utilizador local (mostra «Tu» e nunca aparece como leitor externo). `initials`/`tone` são opcionais: a app deriva-os do nome/id. `nameSource` (aditivo) distingue nome da agenda (`contact`), nome escolhido no próprio perfil do provider (`profile`) e fallback sem nome (`fallback`); a UI usa-o para assinalar visualmente um nome público que não está nos contactos. `aliases` (aditivo) lista ids alternativos do mesmo membro (ex.: LID e PN no WhatsApp) para resolver menções e autores sem mostrar o identificador cru. `about` (aditivo, opcional) é a descrição/estado público do perfil (ex.: «Sobre» no WhatsApp), mostrado no cartão de perfil sem inventar texto quando ausente.
- **`Conversation.description?: string`** — descrição do grupo, mostrada no painel de detalhes.
- **`Message.authorId?: string`** — id do membro autor; sem ele a app tenta casar `authorName` com `members[].name` e, em último caso, mostra o nome como veio.
- **`Message.readBy?: string[]`** — em grupos, ids (ou nomes) dos membros que leram a mensagem; em DMs, nomes locais. A app coloca o avatar de cada membro na última mensagem enviada que ele leu (watermark estilo Instagram, com tooltip «Lida por …»).
- **Sem dados de leitura:** se a bridge não souber quem leu, não envie `readBy` e mantenha `status` em `sent`/`delivered` (ou mesmo `read`). Num grupo a app nunca acende o gradiente de lida sem `readBy` com pelo menos um membro que não seja `isSelf` — mostra no máximo os dois checks de entregue. Mensagens de grupo também nunca são marcadas como lidas pelo título da conversa.
- Estes campos viajam sem alterações em `GET /conversations`, `GET /conversations/:id/messages` e nos eventos `message.created`/`message.updated` (o BridgeAdapter faz passthrough dos campos opcionais).

**Transporte stdio (M2 — desktop, zero portas):** com `transport: "sidecar"`
(manifesto) e o harness a correr com `STRAWBERRY_TRANSPORT=stdio`, os mesmos
handlers são expostos em NDJSON sobre stdin/stdout em vez de HTTP:

```
→ {"id":1,"method":"send","params":{"conversationId":"42","text":"oi"}}
← {"id":1,"result":{ ...Message }}
← {"id":2,"error":{"code":501,"message":"delete não implementado nesta bridge"}}
← {"method":"event","params":{"type":"message.created", ...}}   (substitui o SSE)
```

Métodos: `health`, `capabilities`, `conversations`, `messages` (aceita
`limit`/`before` — ver Bridge v1.7), `search`, `send`,
`edit`, `react`, `delete`, `read`, `hide`, `block` (ver Bridge v1.8),
`getMedia` (devolve `{contentType, dataBase64}`, com teto inline),
`getMediaFile` (devolve um caminho local em `media/`, ver Bridge v1.7),
`authStatus`, `authQr`, `authStep`, `authCookie`, `authLogout`,
`setupInstall`, `setupCancel` — mesma semântica (incl. 501 honesto) das rotas HTTP. No desktop o núcleo Rust
supervisiona estes processos e faz a ponte (`bridge_rpc` + eventos Tauri
`bridge-event-<id sanitizado>` — caracteres fora de `[A-Za-z0-9_\-/:]`,
como os pontos de `com.strawberry.*`, viram `_` porque o Tauri rejeita esses
nomes); nenhuma porta local é aberta. No browser/dev (e para
bridges externas/echo) o transporte continua a ser HTTP+SSE via hub. stdout
é o canal do protocolo: logs da bridge têm de ir para stderr.

**Bridge remota com token (M3a — só HTTP):** uma bridge do harness pode
exigir `STRAWBERRY_BRIDGE_TOKEN` (ou opt `token`): todos os endpoints
(exceto `GET /health`, probe do hub) passam a exigir
`Authorization: Bearer <token>` ou `X-Bridge-Token: <token>` e respondem
**401** sem token válido. O cliente (`BridgeAdapter` com token em runtime)
envia o Bearer em fetch; no SSE usa `?token=` porque `EventSource` não
manda headers — esse fallback só vale para `/events` (nas outras rotas
`?token=` continua a dar 401) e é mais fraco (a query pode acabar em
logs), por isso prefere sempre o header. Sem token configurado, o
comportamento local histórico mantém-se. O transporte stdio ignora o
token (canal local do supervisor). O token **não** é TLS: para expor a
bridge fora do localhost, coloca-a atrás de HTTPS/reverse-proxy ou de
uma rede privada (ex.: Tailscale). Na app, o token vive só em memória
de runtime (nunca no manifesto nem no localStorage).

**Pairing endpoint+token (M3b):** nos detalhes de cada extensão há um
bloco "Bridge remota" para emparelhar sem tocar em ficheiros. Aceita um
código colável em três formatos — JSON
(`{"endpoint":"https://…","token":"…","id":"…"}`), URL
`strawberry://pair?endpoint=…&token=…&id=…` (formato pensado para QR
futuro) ou um endpoint http(s) só — mais um campo manual de token como
alternativa. "Testar ligação" chama `/conversations` ao candidato sem
alterar a store (200 = token válido, 401 = token recusado); "Aplicar e
ligar" só muda o endpoint (que limpa o token anterior) e guarda o token
em memória depois de o teste passar. Endpoint fora de localhost
(127.0.0.1/localhost/::1) liga automaticamente o modo remoto
(`remote` no registo instalado): sem processo local nem stdio — HTTP
direto onde a bridge estiver (PC/VPS/LAN). Leitura de QR por câmara fica
para depois (não há leitor de QR no projeto; `qrcode` só gera).

**Catálogo, pacotes e atualizações (M4):** em Definições → Extensões →
Adicionar extensão, e no passo 3 do onboarding, o "Catálogo e pacotes"
carrega por omissão o catálogo oficial (`Nihhiu/strawberry-extensions`,
`https://raw.githubusercontent.com/Nihhiu/strawberry-extensions/main/catalog.json`),
aceita outra URL JSON e importa pacotes `.zip` locais. As extensões oficiais
vivem em repos públicos próprios (`Nihhiu/strawberry-extension-whatsapp`,
`-signal`, `-instagram`, `-messenger`, `-telegram`), publicados como GitHub
Releases por tag `v*`; a app não traz nenhuma extensão empacotada — instalar é
sempre descarregar e registar.

- Formato do catálogo: array de manifestos, ou
  `{ "extensions": [ … ] }`. Cada entrada é um manifesto direto ou um
  invólucro `{ "manifest": {…} | "<url>", "packageUrl": "<url do .zip>",
  "packageSha256": "<hex de 64>" }` (alias `zip`), ou, para pacotes nativos
  por plataforma, `{ "manifest": …, "packages": {
  "windows-x64": { "url": "<url do .zip>", "sha256": "<hex>" }, … } }`;
  chaves: `windows-x64`, `windows-arm64`, `linux-x64`, `linux-arm64`,
  `macos-x64`, `macos-arm64`. URLs relativas resolvem-se contra a URL do
  catálogo. Entradas inválidas são saltadas com o erro visível; ids
  duplicados — a última entrada ganha.
- Entrada **remota** (`transport: "bridge"` com `endpoint`): instala já,
  sem ficheiros locais — corre onde o endpoint diz (ver pairing M3b).
- Entrada **pacote** (`transport: "sidecar"` com `packageUrl` ou
  `packages`): o zip traz `manifest.json` + `server.mjs` ou binário nativo
  (`server`/`server.exe`); Instalar descarrega, valida (id, versão do
  manifesto, entrypoint e SHA-256 quando declarado) e extrai (só desktop). Se
  o SHA-256 não bater certo, a instalação é recusada. Com `packages`, escolhe-se
  o pacote da plataforma do anfitrião (comando Tauri `host_target`), nunca o de
  outra arquitetura; `packageUrl` antigo continua válido como pacote universal.
  Sem pacote instalável, a UI diz "requer pacote .zip" ou "sem pacote para
  esta plataforma" em vez de fingir.
- **Atualizações**: o catálogo é comparado com as versões instaladas
  (semver numérico, prefixo `v` opcional). O botão "Procurar atualizações"
  nas extensões e a lista do catálogo mostram "Atualizar" quando há uma
  versão mais recente; atualizar pára as bridges da extensão, substitui a
  pasta/manifesto e mantém contas e sessões.
- Pacote `.zip` local: `manifest.json` à raiz ou numa pasta de topo
  (o prefixo é removido) + `server.mjs` na raiz do pacote. Métodos
  store/deflate; ZIP64 recusado; paths com `..`/absolutos recusados
  (zip-slip) no frontend **e** outra vez no Rust ao escrever.
- Onde ficam: o núcleo extrai para `.strawberry-extensions/<id>/` dentro da
  pasta de dados da app (`app_data_dir` do Tauri; `STRAWBERRY_DATA_DIR`
  sobrepõe-se em dev/testes), tal como sessões/logs em `.strawberry-bridges/`
  — o supervisor só aceita `localBridgeDir` contido nessa pasta. Correm em
  stdio (M2), zero portas. Reinstalar/atualizar substitui a pasta (staging +
  rename; em caso de erro nada fica a meio).
- **Manifesto atualizado sem reinstalar**: no arranque do desktop a app relê
  `.strawberry-extensions/<id>/manifest.json` de cada extensão instalada com
  bridge local e substitui o snapshot guardado (preservando `localBridgeDir`).
  Campos novos como `formatting` ou `capabilities` passam a valer mesmo que a
  versão do manifesto não tenha mudado; manifestos ausentes/inválidos mantêm o
  snapshot anterior.
- Limites honestos: no browser um zip não pode correr código — o import
  de pacotes fica desativado com explicação (só bridges remotas); o
  entrypoint tem de ser `server.mjs` (o supervisor arranca esse nome);
  tokens nunca vêm no catálogo nem no pacote (memória, M3a).

**Matrix e Email nativos Rust (M5b — desktop):** o mesmo padrão para
`com.strawberry.matrix` (`src-tauri/src/native_matrix.rs`, thread de
`/sync` com 30 s de timeout, login por password se não houver token,
upload de media mxc, redact para delete) e `com.strawberry.email`
(`src-tauri/src/native_email.rs`, crates `imap`+`mailparse`+`lettre`:
polling IMAP da janela recente, parse RFC822 normalizado igual ao
Node, envio SMTP com threading In-Reply-To/References). Medido: os
bridges Node idle ocupam ~70,2 MB (Matrix) e ~97,6 MB (Email); os
nativos são threads no processo principal. Sem configuração
(MATRIX_*/IMAP_*), o poller fica inativo com log no ficheiro da bridge
— o Node sairia com erro; é uma divergência aceite do caminho nativo.
`delete` no Email continua não implementado (501 honesto, sem
capability), como no Node.

Bridge v1.1 — login (opcional; a app distingue "bridge a correr" de "conta ligada"):

```
GET  /auth/status               → { "state": "logged_in|waiting_qr|logged_out|error", "detail?" }
GET  /auth/qr                   → { "qr": "<data URL ou texto do código>" }
POST /auth/cookie { value }     → AuthStatus (importa cookie de sessão; só localhost)
POST /auth/logout               → termina a sessão e apaga a sessão local
```

Sem sessão ligada, `/conversations` devolve `[]` — estado, não erro. Evento SSE
`{ "type": "login.updated", "state": ..., "detail?" }` avisa a app das transições.

Bridge v1.5 — setup de dependências (opcional, aditivo): uma bridge pode
precisar de ferramentas externas que não vêm dentro da extensão (por exemplo,
um binário auxiliar de uma plataforma). Em vez de falhar só com um erro,
`/auth/status` (e o método stdio `authStatus`) pode trazer um bloco `setup`
**enquanto faltar algo**; ausente = requisitos satisfeitos. As extensões
oficiais atuais não usam este mecanismo: os sidecars Rust são autónomos.

```jsonc
// GET /auth/status → { state: "error", detail?, setup?: SetupInfo }
{
  "status": "needed",            // "needed" | "downloading" | "extracting" | "error"
  "detail": "…",                 // motivo legível (erro/bloqueio)
  "canInstall": true,            // false = não há instalação automática (manual)
  "artifacts": [{
    "id": "jre", "name": "Eclipse Temurin JRE", "version": "25.0.5.1+2",
    "sourceUrl": "https://github.com/…", "downloadBytes": 61751939,
    "installBytes": 188142724, "license": "GPL-2.0+CE", "licenseUrl": "https://…",
    "destination": "C:\\Users\\…\\.strawberry-tools\\jre25-25.0.5.1+2"
  }],
  "progress": { "artifactId": "jre", "phase": "downloading", // ou "extracting"
                "downloadedBytes": 10485760, "totalBytes": 61751939, "percent": 17 }
}
```

```
POST /setup/install   (stdio setupInstall) → SetupInfo | null   inicia download assíncrono
POST /setup/cancel    (stdio setupCancel)  → { ok: true }        aborta e limpa temporários
```

Regras do contrato: a bridge **não descarrega nada** só por sondar
`/auth/status` — `install` só é chamado pela app **depois de o utilizador ver e
aceitar** a lista de artefactos (nome, versão, tamanho, origem, destino,
licença). O download é verificado contra um SHA-256 fixo no código antes de
extrair; extração para staging + rename atómico; destino fora do PATH e sem
privilégios de administrador; `cancel` limpa `.tmp` e o próximo status volta a
`needed`. Bridges sem `handlers.setup` respondem **501** em `/setup/*` e
`setupInstall`/`setupCancel`. A app mostra o cartão de consentimento/progresso
em `AccountSetup`, sondando `/auth/status` a cada 3 s; quando `setup` desaparece,
retoma o login normal (ex.: QR). `manifest.permissions` continua informativo
(`network:<host>` documenta os hosts que o setup pode contactar, além do
endpoint local). Implementação de referência: `bridges/signal/setup.mjs`
(versões e SHA-256 fixos; `win32-x64`, `darwin-x64`, `darwin-arm64`,
`linux-x64`, `linux-arm64`).

### Formatação (`formatting`) — opcional, declarativa

Cada plataforma usa marcadores próprios (WhatsApp: `*negrito*`, `_itálico_`,
`~riscado~`, ```` ```código``` ```` e `> citação`; Signal: `**negrito**`,
`*itálico*`, `~~riscado~~`, `` `código` `` e sem citação; Instagram:
`*negrito*`, `_itálico_`, `~riscado~`, `> citação`; Messenger: `*negrito*`,
`_itálico_`, `~riscado~`, `` `código` `` e sem citação). O manifesto declara o
subconjunto que a extensão suporta, o carácter de escape (quando há) e que
combinações de formatos são permitidas; a app usa **só** esse contrato nas
ações do composer e no rendering das bolhas. Formatos omitidos não aparecem ao
utilizador e os respetivos marcadores ficam como texto literal.

```jsonc
"formatting": {
  "rules": {
    "bold":          { "type": "wrap", "start": "*",   "end": "*"   },
    "italic":        { "type": "wrap", "start": "_",   "end": "_"   },
    "strikethrough": { "type": "wrap", "start": "~",   "end": "~"   },
    "code":          { "type": "wrap", "start": "```", "end": "```" },
    "quote":         { "type": "line", "prefix": "> " }
  },
  "escape": "\\",
  "combinations": [["bold", "italic", "strikethrough", "code", "quote"]]
}
```

- `rules` (obrigatório): chaves `bold`, `italic`, `strikethrough`, `code`
  (regra `{ "type": "wrap", "start", "end" }`; marcadores não vazios, sem
  espaços nem caracteres de controlo, máx. 16 caracteres) e `quote` (regra
  `{ "type": "line", "prefix": "> " }`; prefixo não vazio, máx. 16).
- `escape` (opcional): **um único carácter** não vazio, sem espaços nem
  caracteres de controlo (ex.: `"\\"` no Signal, no Discord ou no template).
  Só deve ser declarado quando o provider (ou a bridge) entende
  `escape + marcador` como o marcador literal (estilo Markdown: no Discord
  `\*\*olá\*\*` mostra `**olá**` literal). Quando existe, o composer mostra o
  hint **Remover formatação** sobre spans acabados de escrever; ao clicar, a
  app escapa os marcadores no rascunho (`**olá**` → `\*\*olá\*\*`), sem apagar
  os asteriscos, para o utilizador poder escolher entre texto formatado e
  literal. O preview rico mostra os escapes como caracteres discretos e o
  texto literal. Sem `escape`, a app não inventa escapes e o hint/ação não
  aparece (ex.: WhatsApp, Instagram e Messenger não implementam escapes com
  `\`, por isso as respetivas extensões omitem `escape`; uma extensão Discord
  deve declarar `"escape": "\\"`).
- `combinations` (opcional): lista de grupos de formatos (cada grupo com ≥ 2
  formatos declarados em `rules`, sem repetições). Dois formatos podem
  coexistir se **algum grupo contiver ambos**; `[]` significa que nenhuma
  combinação é permitida e a omissão mantém o comportamento antigo (todas
  permitidas). Ao aplicar um formato incompatível com os formatos ativos, a
  app **substitui** os conflituosos (remove-os antes de aplicar o novo) em vez
  de desativar o botão. No rendering, um aninhamento não permitido não é
  aceite: os marcadores internos ficam visíveis como texto com os formatos
  exteriores válidos. Inclua `quote` nos grupos se citações aceitarem formatos
  inline (ex.: `["bold", "quote"]`).
- **Compatibilidade**: a forma antiga, com os formatos diretamente em
  `formatting` (ex.: `"formatting": { "bold": { ... } }`), continua a ser
  aceite e é normalizada para `{ "rules": { ... } }`; sem `combinations` todos
  os formatos combinam, como antes.
- **Escape no envio e na bridge**: o texto no contrato continua a ser uma
  **string simples** em `Message.text` e nos payloads de envio/edição. No
  envio, a app escapa automaticamente os caracteres de marcador que não fazem
  parte de formatação válida ou que o utilizador escolheu manter como literais
  (preservando escapes já existentes; nunca duplica escapes). A bridge deve
  interpretar esses escapes ao traduzir para o formato nativo e, no sentido
  inverso, escapar marcadores literais no texto simples que devolve à app
  (ex.: a bridge Signal em `format.mjs` faz isto nos dois sentidos e declara
  `"escape": "\\"`). A app não conhece sintaxes nativas.
- **Preview rico e hint de remoção**: enquanto o utilizador escreve, os
  marcadores declarados são logo mostrados em texto rico no composer (os
  marcadores ficam discretos para preservar alinhamento e edição; o cursor e o
  texto mantêm-se sincronizados). Depois de fechar um span de formatação válido
  e fazer uma pausa curta (~550 ms), aparece por cima do texto formatado um
  botão **Remover formatação**, apenas quando a extensão declara `escape`. O
  botão não rouba o foco (Tab foca-o, Escape/clique fora fecham), fecha se o
  spellcheck abrir e acompanha scroll/resize. Formatações aplicadas pela
  toolbar de seleção não mostram o hint. Ao clicar, os marcadores do bloco são
  escapados no rascunho (`**olá**` → `\*\*olá\*\*`), preservando o texto e a
  posição do cursor; o envio mantém esses escapes e a bridge/provider
  interpreta-os como texto literal.
- A app aplica os marcadores no rascunho do composer (seleção + botão direito
  ou Shift+F10, com substituição de formatos incompatíveis) e renderiza os
  formatos declarados nas bolhas (incluindo citações por linha e código
  inline). Realce de pesquisa e links continuam a funcionar dentro do texto
  formatado. Sem `formatting` (ou objeto vazio) nada muda: texto simples.

Caveats por plataforma: no Instagram a sintaxe é reconhecida pelos clientes
com a formatação de DM (rollout gradual, dependente da conta/versão; o itálico
só funciona com texto latino/dígitos) e no Messenger os marcadores são
interpretados no chat em computador — a app móvel pode mostrar o texto com
marcadores (documentação oficial da Meta). Por isso as extensões WhatsApp,
Instagram e Messenger não declaram `escape` (os clientes não consomem `\`);
as três declaram `combinations` com todos os formatos suportados agrupados. No
Signal os marcadores nunca são enviados ao peer: a bridge traduz para
`textStyle` do signal-cli (e de volta na entrada), suporta escape e declara
`"escape": "\\"`; estilos sem equivalente nos formatos core (ex.: spoiler)
chegam como texto simples.

### Media (`media` capability) — imagens e anexos

Declara `media` **só se enviar e receber bytes funcionarem de verdade** — a
app mostra o botão de anexar / arrastar / colar apenas nessas conversas.
Sem a capability, os anexos recebidos continuam a aparecer como chip
(nome + `meta`), que é o comportamento correto para bridges só-texto.

- **Limites e compressão na app**: o manifesto pode declarar
  `"limits": { "imageBytes": 10485760 }` (bytes; ausente = 10 MiB; a app
  aplica um teto de segurança de 100 MiB). Imagens acima do limite da extensão
  são comprimidas no cliente antes de virar `dataBase64` (reduz dimensões,
  remove EXIF/GPS; GIF, SVG e imagens animadas ficam como estão). O utilizador
  pode marcar/desmarcar **Comprimir** em cada imagem pendente; desmarcada e
  acima do limite, o Enviar fica bloqueado com aviso inline. A bridge continua
  a ser a autoridade final: se rejeitar o tamanho, o erro aparece na bolha
  falhada e o Retry reenvia os mesmos bytes (em memória). Bridges atuais só
  declaram limite explícito no Signal (10 MiB, igual ao `MAX_IMAGE_BYTES` de
  `bridges/signal/server.mjs`).

`AttachmentRef` (mensagens recebidas e payload de envio):

```jsonc
{
  "name": "foto.png",          // nome original do ficheiro
  "meta": "PNG · 200 KB",      // fallback legível (bridges antigas)
  "kind": "image",             // "image" | "audio" | "voice" | "video" | "file" (opcional)
  "durationMs": 4200,          // opcional (áudio/voz)
  "waveform": [0.2, 0.8, 0.4], // opcional (voz): picos normalizados 0..1 — ver Bridge v1.6
  "mimeType": "image/png",     // opcional
  "sizeBytes": 204800,         // opcional
  "width": 1282, "height": 752,// opcional (sem isto a app usa 4/3)
  "id": "att-123",             // opcional: referência para /media/:id
  "url": "/media/att-123"      // opcional: absoluto ou relativo à bridge
}
```

- **Receber (lazy, Bridge v1.7)**: devolve `url` (absoluto, ou relativo —
  no HTTP a app resolve `/media/...` contra o `endpoint`; em stdio fica
  `sbmedia://<conta>/<id>` e só é resolvido quando o anexo/avatar fica perto
  do viewport). A app **nunca** descarrega anexos durante `listMessages`,
  sync, SSE ou envio: apenas a UI pede o media visível, com teto de tamanho
  (`MAX_LAZY_MEDIA_BYTES`, 256 MiB) e estados honestos de loading/erro/demasiado
  grande. Em stdio a resolução usa `getMediaFile` + cache local da app
  (`stage_bridge_media`), sem base64 pelo JSON-RPC; bridges antigas sem
  `media.file` mantêm o fallback `getMedia` (data URL) para compatibilidade.
  O harness (`bridges/common/bridge-server.mjs`) serve `GET /media/:id` quando
  o handler declara `getMedia(id)` → `{ buffer|dataBase64, contentType }`
  (404 JSON se não existir). Os bytes podem vir de download preguiçoso ao
  upstream, cache local da bridge, etc. — a app só precisa do URL.
- **Enviar**: `POST /messages/send` recebe `attachments` com bytes:
  `{ name, mimeType, sizeBytes, dataBase64 }` (`dataBase64` SEM prefixo
  `data:`; texto pode vir vazio quando há anexos). A bridge converte para
  o formato do upstream (ex.: Signal: data URI
  `data:<mime>;filename=<name>;base64,<data>` no RPC `send`) e devolve a
  `Message` enviada **sem bytes** — com `url`/`id`/`mimeType`/... se os
  tiver (ex.: servidos depois via `/media/:id`).
- **Persistência**: a app nunca guarda `dataBase64`, URLs `data:` nem
  `sbmedia://`/URLs do protocolo de assets no disco (localStorage); o media
  resolvido vive só em memória/cache própria. Bridges não devem incluir
  bytes/base64 em mensagens devolvidas por `GET .../messages`, SSE ou
  resposta ao envio.
- `bridges/common/normalize.mjs` expõe `normalizeAttachment`/
  `normalizeAttachments` para mapear os campos do upstream
  (`fileName|filename`, `contentType|mimeType`, `size|sizeBytes`, …) sem
  colapsar tudo em `meta`.

TODO conhecido: Email e Matrix declaram `media` mas hoje só listam anexos
(sem bytes) — a app degrada para o chip; corrigir as capabilities quando
os bytes chegarem.

O `qr` pode ser uma **data URL de imagem** ou o **URI em texto** (ex.:
`sgnl://linkdevice?…`): a app desenha o QR a partir de texto, por isso
nenhuma bridge precisa de gerar imagens. Enquanto uma ligação por QR está
pendente, `/auth/qr` deve devolver **sempre o mesmo código** (cache no
processo da bridge) — gerar um código novo a cada polling invalida o anterior.

`ProviderEvent`:
```jsonc
{ "type": "message.created", "conversationId": "echo", "message": { /* Message */ } }
{ "type": "message.updated", "conversationId": "echo", "message": { /* Message */ } }
{ "type": "message.deleted", "conversationId": "echo", "messageId": "echo-1" }   // v1.2
{ "type": "typing",          "conversationId": "echo", "typing": true, "authorId": "ana", "authorName": "Ana" } // author* opcional
```

O `conversationId` nos eventos pode ser o id externo ou o id completo
(`provider:externo`); a app normaliza. CORS: responder a `OPTIONS` é
necessário para correr no browser/Tauri.

## Fluxo na app

1. Extensões (puzzle na sidebar) → **Importar manifesto…** (valida + pede confirmação das permissões).
2. **Ligar**: se o manifesto declara `localBridgeDir`, a app arranca a bridge
   (`node <localBridgeDir>/server.mjs`, via núcleo Rust no desktop ou hub de
   controlo no browser) e espera por `/health`; depois sincroniza
   conversas/mensagens e subscreve `/events`. Sem `localBridgeDir`, assume-se
   que a bridge já corre externamente no `endpoint`. A bridge fica a correr
   enquanto a extensão estiver ligada (incluindo a espera por QR).
3. **Desligar** (botão, switch, Remover, troca de endpoint, logout ou fechar a
   app) para a bridge arrancada pela app. Ao reabrir a app, nada arranca
   automaticamente — cada extensão começa desligada.
4. Enviar/editar/reagir passam pelo mesmo adapter; falhas marcam a mensagem como `failed` com **Retry**.

Implementação cliente: `src/lib/extensions/bridge.ts` (`BridgeAdapter`).
Exemplo completo sem dependências: `samples/echo-bridge/server.mjs`
(`node samples/echo-bridge/server.mjs`, porta 8787).

## Extensões oficiais (repos públicos separados)

As extensões oficiais já não estão no monorepo nem pré-instaladas: cada uma
tem o seu repo GPL-3.0 e é instalada/atualizada pelo catálogo público
[`Nihhiu/strawberry-extensions`](https://github.com/Nihhiu/strawberry-extensions)
(`catalog.json`). Um pacote de extensão leva `manifest.json` + binário nativo
(`server`/`server.exe`, sidecar Rust) + `LICENSE`; o CI de cada repo publica
zips por plataforma (Windows x64, Linux x64, macOS Intel e Apple Silicon) por
tag `v*` e o catálogo calcula o SHA-256 de cada pacote.

- **WhatsApp** (`strawberry-extension-whatsapp`): sidecar Rust
  (`whatsapp-rust`), login por QR de dispositivo ligado; texto, media, reply,
  reações, editar, apagar, escrita, confirmações de leitura, grupos e notas de
  voz.
- **Telegram** (`strawberry-extension-telegram`): conta pessoal via MTProto,
  login por QR e password 2FA (desafio `waiting_step`/`authStep`), canais só
  de leitura e permissões por conversa, bloqueio de DMs, pesquisa no servidor
  dentro da conversa e media. Não pede `api_id`/`api_hash` ao utilizador
  (credenciais da app são embutidas na build).
- **Signal** (`strawberry-extension-signal`): sidecar Rust (`presage`), login
  por QR; texto, media, reply, reações, editar, apagar, escrita, confirmações
  de leitura e grupos.
- **Instagram** (`strawberry-extension-instagram`): sidecar Rust, API web
  não-oficial por cookie de sessão; só `sendText` hoje.
- **Messenger** (`strawberry-extension-messenger`): sidecar Rust, spike
  honesto — fluxo de cookie/sessão/remoção; envios 501 e `/capabilities` vazio.

O histórico Matrix/Email (nativos Rust) foi removido do produto e não faz
parte do catálogo oficial; os módulos Rust mantêm-se apenas como legado para
manifestos antigos explicitamente instalados.

Detalhes e honestidade de cada uma: `docs/BRIDGES.md`.

## Tutorial — a tua primeira extensão

1. Copia `templates/extension-bridge/` (zero dependências, comentado) e escolhe
   uma porta livre no manifesto. Para uma bridge local gerida pela app,
   publica um pacote `.zip` (`manifest.json` + `server.mjs` na raiz) e
   instala-o pelo catálogo ou por "Importar .zip" — o núcleo guarda-o em
   `.strawberry-extensions/<id>/` (pasta de dados da app) e preenche
   `localBridgeDir`; sem pacote, corre externamente no `endpoint`.
2. Edita `server.mjs`: liga o teu upstream nos TODOs, separa a normalização em
   funções puras (`normalize.mjs`, como nos repos oficiais
   `strawberry-extension-*`), emite `message.created` quando entrarem mensagens.
3. Declara só capacidades reais em `/capabilities`; o resto responde `501`.
4. Valida: `node test.mjs` e
   `node scripts/validate-extension.mjs manifest.json --live`
   (código 2 = capacidades declaradas ≠ servidas; `--allow-cap-diff` para
   spikes assumidos).
5. Na app: Extensões → Adicionar extensão → instala pelo catálogo ou pelo
   `.zip` → Ligar.

Checklist de publicação/revisão (segurança, remoção limpa, testes):
`docs/EXTENSION_REVIEW.md`. Galeria de exemplos vivos por padrão de login:
Echo (toy) · Telegram (QR + 2FA) · WhatsApp (QR) · Instagram/Messenger (cookie) ·
Signal (daemon externo).

## Fora de âmbito por agora

- Guarda de credenciais no OS Keychain e assinatura dos binários das extensões
  além do SHA-256 do catálogo: fases seguintes. O núcleo já arranca sidecars
  Node ou binários nativos via `localBridgeDir`/pacote (desktop); as restantes
  correm fora da app e a app só guarda o endpoint.
