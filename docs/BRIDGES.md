# Bridges reais — extensões oficiais e legado

As extensões oficiais falam o protocolo Bridge v1 + aditivo (`docs/EXTENSIONS.md`)
e correm **como processos separados do utilizador**, com as credenciais apenas
no ambiente do processo — nunca no manifesto nem no `localStorage` da app.
Na app: **Extensões** (puzzle na sidebar) → Ligar. O endpoint é editável em
cada cartão (útil se correres a bridge noutra porta/host).

> **Atualização:** o diretório `bridges/` foi removido do monorepo. As
> extensões oficiais WhatsApp, Signal, Instagram, Messenger e Telegram vivem
> em repos públicos próprios (`Nihhiu/strawberry-extension-*`) e são
> instaladas pelo catálogo `Nihhiu/strawberry-extensions`. O **Telegram** é
> apenas a extensão oficial de conta pessoal (`strawberry-extension-telegram`):
> conta pessoal via MTProto, login por QR + password 2FA (como o Beeper),
> canais só de leitura, bloqueio de DMs, pesquisa no servidor e limite de
> escrita por permissões. O id antigo `com.strawberry.telegram` é reservado e
> purgado pelo núcleo para que instalações antigas não voltem. Matrix e Email
> saíram do produto; os respetivos módulos Rust (`native_matrix.rs`,
> `native_email.rs`) ficam só como legado. O protocolo descrito abaixo
> continua a ser o contrato das extensões.

| Módulo legado | Porta | API real |
|---|---|---|
| Matrix | 8789 | Client-Server API v3 |
| Email | 8790 | IMAP (ler) + SMTP (enviar) |

Harness HTTP/SSE e normalização vivem no `common/` de cada repo de extensão
oficial (ex.: `strawberry-extension-signal/common/bridge-server.mjs`). Cada
extensão tem o seu `manifest.json` + pacote `.zip` publicado em Releases.

**Bridge v1.2 (M1):** `POST /messages/delete` apaga na plataforma real —
Matrix via redact (`PUT …/redact/…`), WhatsApp
via `sendMessage(jid, { delete: waKey })` do Baileys (handler já existia,
passou a ser roteado pelo harness), Signal via `remoteDelete` do signal-cli.
Email/Instagram/Messenger continuam sem handler: o harness responde 501 e a
capability `delete` **não** é declarada. As replies resolvem-se por
`replyTo.id` (fallback autor/texto só para clientes antigos) e os anexos de
áudio carregam `kind: "audio"|"voice"` + `durationMs`.

**Confirmação de leitura (v1.4):** `POST /messages/read` (dispatch `read`)
confirma no provider que as mensagens foram lidas na app. Handlers reais:
WhatsApp via `readMessages(keys)` do Baileys, Signal via `sendReceipt` do
signal-cli (recibo ao autor de cada mensagem; em grupo, uma chamada por
autor), Matrix via recibo cumulativo `m.read` (só o último id). Email,
Instagram e Messenger continuam **sem** handler: 501 honesto do harness e
capability `readReceipts` **não** declarada. A app só chama com a definição ligada (por omissão) e só com ids
recém-lidos — sem reenvio retroativo.

**Typing remoto (indicador de entrada):** WhatsApp e Signal declaram a
capability `typing` e emitem o evento `{ "type": "typing", conversationId,
typing }` quando **o outro lado** está a escrever. No Signal, o signal-cli
entrega `typingMessage` (START/STOP_TYPING) no mesmo stream `receive` das
mensagens — sem subscrição extra — e a bridge normaliza com `typingOf`
(`normalize.mjs`; os aliases número↔UUID canonicalizam o remetente para a
conversa aberta). No WhatsApp, o Baileys entrega `presence.update`
(`composing`/`paused`/`available`), normalizado por `presenceTypingOf`
(`normalize.mjs`; `recording` também conta como a escrever) — mas o
WhatsApp **só envia presença de conversas subscritas**: a bridge tem de
chamar `presenceSubscribe(jid)` por cada conversa conhecida (e renovar a
cada reconexão); sem subscrição nenhum `composing` chega e o indicador
nunca aparece. Parar de escrever chega muitas vezes como `available` (não
`paused`) e tem de sair como `typing: false`, senão a bolha fica presa. Em
grupos o evento identifica quem escreve com `authorId`/`authorName` (aditivo):
no WhatsApp cada `presence.update` de participante gera o seu evento (id
canónico do membro + nome; o STOP de um não apaga os outros); no Signal o
autor vem do `source*` do envelope, canonicalizado por aliases e com nome dos
contactos. A app mostra avatares + “Ana está a escrever” e ignora o próprio
utilizador; bridges antigas sem `authorId` continuam a mostrar a pill genérica.

**Envio de media (M1b) + stdio (M2):** o Matrix faz upload `mxc://` +
eventos `m.image`/`m.audio`/`m.video`/`m.file` — anexos
sem `dataBase64` respondem 501. O Signal ganhou `edit` + `delete` reais
(verificado na fonte do signal-cli, `client/src/jsonrpc.rs`): editar é
`send` com `editTimestamp` = ts da mensagem original; apagar é o método
`remoteDelete {targetTimestamp, recipients, groupIds}` — ambos só para
mensagens próprias (`side: "out"`), como no protocolo. Edições recebidas
(`dataMessage.editMessage`) aplicam-se à mensagem alvo tal como
reações/remote-deletes recebidos.
No desktop, as bridges do harness correm em **modo stdio** (NDJSON sobre
stdin/stdout, zero portas; `STRAWBERRY_TRANSPORT=stdio`, supervisor Rust em
`src-tauri/src/lib.rs`); browser/dev mantém HTTP pelo hub e a bridge echo
continua HTTP.

**Notas de voz (Bridge v1.6):** WhatsApp e Signal **declaram `voiceNotes`**
(manifestos v0.2.0) e aceitam anexos `kind: "voice"` no envio. **WhatsApp:**
`audio/ogg;codecs=opus` (incl. webm/opus transcodificado) sai como nota PTT
nativa (`ptt: true`, com `seconds` da duração); webm/opus do `MediaRecorder`
Chromium é transcodificado bridge-side com **ffmpeg, se existir no PATH do
runtime** (deteção com timeout, nunca falha o envio) — sem ffmpeg ou se a
transcodificação falhar, degrada para mensagem de áudio normal reproduzível
(`ptt: false`), nunca um PTT fingido. **Signal:** o anexo sai tal como gravado
pelo signal-cli (sem transcodificação nesta fase); a reprodução de webm em
alguns clientes Signal está por verificar — ogg/opus é o formato seguro.
**Instagram** (só `sendText` de verdade, resto 501) e **Messenger** (spike
honesto: upstream **NOT_VALIDATED**, `/capabilities` vazio) não suportam voz
de todo. Sem a capability declarada, o botão de microfone **não aparece** na
UI (gating honesto) e nenhuma nota é fingida. O simulador declara `voiceNotes`
via `ALL_CAPABILITIES`. Nota: envio real depende de contas live — verificado
offline/testes, não ponta-a-ponta com contas reais.

**Token em bridges remotas (M3a):** com `STRAWBERRY_BRIDGE_TOKEN` definido
no processo da bridge, o harness HTTP exige `Authorization: Bearer <token>`
(ou `X-Bridge-Token`) em todos os endpoints exceto `GET /health` — 401 sem
token válido; o SSE aceita `?token=` como fallback (só `/events`). Sem a
variável, comportamento local atual. Isto é a fundação para o cliente fino
(Android) falar com a bridge no PC/VPS; não substitui TLS/rede privada.

**Pairing na app (M3b):** endpoint+token fazem-se nos detalhes da
extensão — código colável (JSON ou `strawberry://pair?…`), campo de
token e teste de ligação antes de aplicar. Endpoint fora de localhost
passa a ligação a modo remoto (HTTP direto, sem arrancar processo
local); o token fica só em memória da sessão.

**Catálogo e pacotes (M4):** extensões de terceiros instalam-se por
catálogo JSON (URL) ou pacote `.zip` (`manifest.json` + `server.mjs`).
No desktop o núcleo extrai o pacote para `.strawberry-extensions/<id>/`
e a bridge corre em stdio como as built-ins; remotas do catálogo
(endpoint) não precisam de ficheiros. No browser, zip não corre código —
só bridges remotas. Detalhe do formato em `docs/EXTENSIONS.md`.

**Matrix e Email nativos Rust (M5b):** o mesmo para o Matrix
(`/sync`, login, mxc, redact — Node idle ~70,2 MB) e o Email (IMAP
`imap`+`mailparse`, envio SMTP `lettre` com threading — Node idle
~97,6 MB), em `src-tauri/src/native_matrix.rs` e
`src-tauri/src/native_email.rs`. Sem config, poller inativo com log
(o Node sairia com erro). Delete no Email continua 501 sem capability.

## Telegram (extensão oficial MTProto — conta pessoal)

- **Como ligar**: instala a extensão `com.strawberry.telegram-mtproto`
  (pacote do catálogo) e adiciona uma conta. Faz login como no Beeper: mostra o QR code
  no Strawberry e aprova-o no Telegram (Definições → Dispositivos → Ligar
  dispositivo). Se a conta tiver password de dois fatores, a app pede-a no
  passo seguinte (`waiting_step` + `authStep`, Bridge v1.8). As credenciais
  da API Telegram são embutidas na build da extensão; o utilizador não cola
  `api_id`/`api_hash`. A sessão fica só na pasta de sessão da bridge.
- **Capabilities**: `sendText media reactions reply edit delete typing
  readReceipts groups search block` (notas de voz só se a build as suportar).
  Canais de transmissão sem permissão de publicação e grupos restritos
  declaram capacidades reduzidas por conversa (`sendRestriction: "channel" |
  "permissions"`); DMs bloqueadas usam `blocked: true`. Chamadas, agendamento
  e chats secretos ficam fora do âmbito.

## Matrix (Client-Server API v3)

- **Como ligar**: `MATRIX_USER_ID=@tu:teu.homeserver` mais
  `MATRIX_ACCESS_TOKEN` (recomendado) ou `MATRIX_PASSWORD` (a bridge faz
  login e guarda o token só em memória). `MATRIX_HOMESERVER_URL` opcional
  (default `https://matrix.org`).
- **Capabilities**: `sendText media reactions reply edit delete typing readReceipts groups`.
  `/sync` contínuo (30 s) alimenta mensagens, typing (`m.typing`) e
  não-lidas (`notification_count`); backfill via `/rooms/:id/messages`.
  A confirmação de leitura (v1.4) é o recibo **cumulativo** do Matrix: a
  bridge usa só o último id e faz `POST /_matrix/client/v3/rooms/{roomId}/receipt/m.read/{eventId}`.
- Edições são `m.replace` (a bridge normaliza para o id do evento
  original → `message.updated`); reações são `m.annotation`; reply usa
  `m.in_reply_to`.
- **Envio de media (M1b)**: upload `/media/v3/upload` + `m.image`/`m.audio`/
  `m.video`/`m.file` com `info` (mimetype, size, duration em ms para áudio);
  a legenda vai no primeiro anexo. Na **receção**, media continua só
  metadados (nome/tipo/tamanho) a partir de `m.image/m.file/...` — ainda não
  descarrega ficheiros recebidos.

## Email (IMAP/SMTP) — legado

- **Como ligar**: `IMAP_HOST`, `IMAP_USER` (endereço completo) e `IMAP_PASS` (password ou
  app-password do fornecedor — ex.: Gmail exige app-password). Opcionais:
  `IMAP_PORT/IMAP_BOX/SMTP_HOST/SMTP_PORT/SMTP_SECURE/SMTP_USER/SMTP_PASS`,
  `EMAIL_FETCH_LIMIT` (default 30), `EMAIL_POLL_MS` (default 60 s).
- **Âmbito MVP**: lê a caixa `INBOX`, agrupa por correspondente (remetente
  nas recebidas; destinatário nas enviadas da própria conta), anexos como
  `AttachmentRef` (nome · tipo · tamanho). Envio por SMTP com threading
  (`In-Reply-To`/`References` + `Re: assunto`) ao responder.
- **Capabilities**: `sendText media reply`. Email não anuncia
  edit/reaction/typing (a bridge responde 501 se forem chamados).
- **Limites**: polling em vez de IMAP IDLE; estado em memória (reiniciar =
  nova sincronização das últimas N mensagens); não marca mensagens como
  lidas no servidor — as não-lidas vêm da flag `\Seen` na sincronização.

## Testes (sem credenciais reais)

Cada extensão oficial (repo próprio) inclui `test.mjs` contra um upstream
local simulado; corre-se com `npm test` dentro do repo da extensão. O pacote
publicado inclui apenas `manifest.json`, `server.mjs` (bundle) e `LICENSE`.

## Fase 3 — WhatsApp, Signal, Instagram, Messenger (extensões oficiais externas)

Todas são extensões instaláveis/removíveis pelo catálogo oficial: remover no
painel apaga conversas/rascunhos/agendados da app; a sessão local fica em
`.strawberry-bridges/sessions/` (pasta de dados da app) e apaga-se à mão.

- **WhatsApp** (`strawberry-extension-whatsapp`, 8791, Baileys, v0.3.5):
  QR de dispositivo ligado, chats/grupos, backfill do que o WhatsApp
  sincroniza no login, enviar texto, editar/apagar/reagir/typing/read-receipts
  onde o protocolo permite; envio de mídia 501. Bridge v1.7: paginação
  `messages` (`limit`/`before`) sobre a janela em memória e media lazy por
  `getMediaFile` (sem base64 no RPC). Teste no repo da extensão: `npm test`
  (normalização + boot offline; **login real por QR ainda não foi testado** —
  precisa do telemóvel).
- **Signal** (`strawberry-extension-signal`, 8792, signal-cli ≥0.14 em modo `jsonRpc`):
  experimental. A app arranca a bridge ao ligar. Se faltar signal-cli 0.14.11
  ou Temurin JRE 25, `/auth/status` traz um bloco `setup` e o cartão da app
  pede autorização antes de descarregar (SHA-256 fixo, staging + rename) para
  `~/.strawberry-tools` em Windows x64, macOS x64/arm64 ou Linux x64/arm64;
  sem instalação automática (ou com `SIGNAL_CLI_BIN`/`JAVA_HOME`) continua a
  aceitar as ferramentas manuais. Sem conta, `/auth/qr` faz `startLink` uma vez
  (o URI fica em cache) e `finishLink` bloqueia até aprovares no telemóvel.
  Estado `logged_in` só após RPC real. **Imagens enviam/recebem** (capability
  `media`, v0.3.0): envio como data URIs ao signal-cli, receção com bytes
  servidos em `GET /media/:id` (cache em `session/media/`); Bridge v1.7:
  paginação `messages` sobre a janela local e media lazy por `getMediaFile`;
  vídeo/outros ficheiros ainda só metadados. Teste com RPC falso e setup local:
  `npm test` no repo da extensão. Instalação e limites:
  `strawberry-extension-signal/README.md`.
- **Instagram** (`strawberry-extension-instagram`, 8793, cookie de sessão): API web
  não-oficial; só `sendText` de verdade, resto 501. v0.2.0 (Bridge v1.7):
  `messages` aceita `limit`/`before` sobre a janela em memória (100/conversa;
  sem histórico remoto — `hasMore: false` no fim). Sem media. Cookies de sessão
  guardados só na pasta de sessão da app. Teste: `npm test` no repo da extensão.
- **Messenger** (`strawberry-extension-messenger`, 8794): **spike honesto** — prova o fluxo
  de extensão (cookie `c_user`+`xs`, sessão local, logout) mas o upstream não
  está validado: `/capabilities` devolve `[]` e enviar responde 501. v0.2.0
  (Bridge v1.7): harness comum com paginação, mas sem mensagens nem media.
  Teste: `npm test` no repo da extensão.

Para construir uma extensão própria a partir destes moldes:
`templates/extension-bridge/` + `scripts/validate-extension.mjs` +
checklist em `docs/EXTENSION_REVIEW.md`.

## Bridge Hub — arranque automático e centralizado

Em vez de gerires terminais e portas à mão, há duas vias automáticas:

- **App desktop (Tauri)**: ao clicares **Ligar** (ou ligares o switch) numa
  extensão instalada cujo manifesto tem `localBridgeDir`, o núcleo Rust
  (`src-tauri/src/lib.rs`, `start_bridge`/`stop_bridge`) arranca
  `node <app_data>/.strawberry-extensions/<id>/server.mjs` se estiver
  parado, espera por `/health` (o log fica em
  `<app_data>/.strawberry-bridges/<id>.log`) e mantém o processo enquanto a
  extensão estiver ligada — incluindo a fase *waiting_qr* do login.
  **Desligar**, desligar o switch, **Remover**, trocar o endpoint, logout e
  **Sair** da app (menu da bandeja) param a bridge (árvore de processos, não
  só o Node). Fechar a janela não termina a app por omissão: com
  **Continuar a correr em segundo plano** ligado (Definições → Notificações),
  a janela esconde-se para a bandeja do sistema e as bridges continuam a
  correr para as notificações chegarem. Sem `localBridgeDir`, a bridge é
  gerida externamente e a app apenas se liga ao `endpoint`.
- **Browser/dev**: sem o hub de bridges local empacotado, as extensões sidecar
  só correm no desktop; no browser funcionam bridges remotas (`endpoint`) e
  o gestor de controlo local do `store.ts` (`127.0.0.1:8795`, opcional).

Cada extensão mantém o seu porto localhost por dentro (isolamento e
simplicidade para devs terceiros), mas para o utilizador é invisível — é o
equivalente ao Beeper esconder as bridges atrás do homeserver (uma porta),
só com o nosso protocolo leve em vez de uma federação Matrix.

## O que continua fora (como pedido)

Nada disto é núcleo: cada plataforma experimental é uma extensão que se pode
remover sem resíduo na app. A execução de sidecars pelo core Rust e a guarda
de credenciais no OS Keychain são a Fase 0 do plano original e podem absorver
estas bridges sem mudar o protocolo nem a UI — até lá correm como processos
locais documentados por bridge.
