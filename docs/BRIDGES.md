# Bridges reais — Fase 2 (Email · Telegram · Matrix)

As três bridges da Fase 2 falam o protocolo Bridge v1 + v1.2 aditivo (`docs/EXTENSIONS.md`)
e correm **como processos separados do utilizador**, com as credenciais apenas
no ambiente do processo — nunca no manifesto nem no `localStorage` da app.
Na app: **Extensões** (puzzle na sidebar) → Ligar. O endpoint é editável em
cada cartão (útil se correres a bridge noutra porta/host).

| Bridge | Porta | API real | Arranque |
|---|---|---|---|
| Telegram | 8788 | Bot API oficial | `TELEGRAM_BOT_TOKEN=… node bridges/telegram-bot/server.mjs` |
| Matrix | 8789 | Client-Server API v3 | `MATRIX_USER_ID=… MATRIX_ACCESS_TOKEN=… node bridges/matrix/server.mjs` |
| Email | 8790 | IMAP (ler) + SMTP (enviar) | `npm --prefix bridges/email install` + env `IMAP_*` |

Harness HTTP/SSE partilhado: `bridges/common/bridge-server.mjs`;
normalização: `bridges/common/normalize.mjs`. Cada bridge tem o seu
`manifest.json` (importável, igual aos cartões pré-instalados na app).

**Bridge v1.2 (M1):** `POST /messages/delete` apaga na plataforma real —
Telegram via `deleteMessage`, Matrix via redact (`PUT …/redact/…`), WhatsApp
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
Telegram (Node e o nativo Rust), Instagram e Messenger continuam **sem**
handler: 501 honesto do harness e capability `readReceipts` **não**
declarada. A app só chama com a definição ligada (por omissão) e só com ids
recém-lidos — sem reenvio retroativo.

**Envio de media (M1b) + stdio (M2):** Telegram envia media por multipart
(`sendPhoto`/`sendAudio`/`sendVoice`/`sendVideo`/`sendDocument`) e o Matrix
faz upload `mxc://` + eventos `m.image`/`m.audio`/`m.video`/`m.file` — anexos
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

**Telegram nativo Rust (M5a):** no desktop a bridge do Telegram corre
in-process no núcleo Rust (mesmo contrato, mesmos eventos, zero
processo Node — o bridge Node idle mede ~71,5 MB). `STRAWBERRY_NATIVE=0`
volta ao bridge Node em stdio. As restantes built-ins continuam Node
em stdio (WhatsApp/Signal/Instagram/Messenger).

**Matrix e Email nativos Rust (M5b):** o mesmo para o Matrix
(`/sync`, login, mxc, redact — Node idle ~70,2 MB) e o Email (IMAP
`imap`+`mailparse`, envio SMTP `lettre` com threading — Node idle
~97,6 MB), em `src-tauri/src/native_matrix.rs` e
`src-tauri/src/native_email.rs`. Sem config, poller inativo com log
(o Node sairia com erro). Delete no Email continua 501 sem capability.

## Telegram (Bot API)

- **Como ligar**: cria um bot com o [@BotFather](https://t.me/BotFather),
  copia o token e exporta `TELEGRAM_BOT_TOKEN`. Fala com o teu bot no
  Telegram (ou adiciona-o a grupos) — as conversas aparecem na sidebar.
- **Honestidade de âmbito**: a Bot API é oficial, mas fala **como bot, não
  como a tua conta pessoal**. Telegram pessoal (MTProto, sessão de
  utilizador) é uma fase posterior e exigiria sessão gerida pelo core.
- **Capabilities**: `sendText media reactions reply edit delete groups`. Long-polling de
  `getUpdates` (25 s) com dedupe por `chat_id:message_id`; reações via
  `setMessageReaction`; typing não existe para bots, por isso não anunciado.
- **Estado**: chats/mensagens em memória da bridge (limitado às últimas 100
  por conversa). Reiniciar a bridge repopula a partir do polling seguinte.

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

## Email (IMAP/SMTP)

- **Como ligar**: `npm --prefix bridges/email install` uma vez, depois
  `IMAP_HOST`, `IMAP_USER` (endereço completo) e `IMAP_PASS` (password ou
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

Cada bridge inclui um teste contra um upstream local simulado:

```
node bridges/telegram-bot/test.mjs   # Bot API falsa: polling, send, edit, SSE
node bridges/matrix/test.mjs         # homeserver falso: sync, send, m.replace, SSE
node bridges/email/test.mjs          # parser real (mailparser) s/ servidor IMAP
```

O arranque da email bridge sem servidor acessível foi também verificado:
`/health` responde e `/conversations` falha com 502 legível (que a app
mostra no cartão da extensão).

## Fase 3 — WhatsApp, Signal, Instagram, Messenger (extensões experimentais)

Todas são franchises removíveis: remover no painel apaga conversas/rascunhos/
agendados da app; a sessão local apaga-se na pasta indicada no cartão.

- **WhatsApp** (`bridges/whatsapp`, 8791, Baileys): QR de dispositivo ligado,
  chats/grupos, backfill do que o WhatsApp sincroniza no login, enviar texto,
  editar/apagar/reagir/typing/read-receipts onde o protocolo permite; envio de
  mídia 501. Correr: `npm install` em `bridges/whatsapp/` +
  `npm start`, depois ler o QR no painel de Extensões. Teste:
  `node bridges/whatsapp/test.mjs` (normalização + boot offline; **login real
  por QR ainda não foi testado** — precisa do teu telemóvel).
- **Signal** (`bridges/signal`, 8792, signal-cli ≥0.14 em modo `jsonRpc`):
  experimental. A app arranca a bridge ao ligar. Se faltar signal-cli 0.14.11
  ou Temurin JRE 25, `/auth/status` traz um bloco `setup` e o cartão da app
  pede autorização antes de descarregar (SHA-256 fixo, staging + rename) para
  `~/.strawberry-tools` em Windows x64, macOS x64/arm64 ou Linux x64/arm64;
  sem instalação automática (ou com `SIGNAL_CLI_BIN`/`JAVA_HOME`) continua a
  aceitar as ferramentas manuais. Sem conta, `/auth/qr` faz `startLink` uma vez
  (o URI fica em cache) e `finishLink` bloqueia até aprovares no telemóvel.
  Estado `logged_in` só após RPC real. **Imagens enviam/recebem** (capability
  `media`): envio como data URIs ao signal-cli, receção com bytes servidos em
  `GET /media/:id` (cache em `session/media/`); vídeo/outros ficheiros ainda
  só metadados. Teste com RPC falso e setup local:
  `node bridges/signal/test.mjs`. Instalação e limites: `bridges/signal/README.md`.
- **Instagram** (`bridges/instagram`, 8793, cookie de sessão): API web
  não-oficial; hoje só `sendText` de verdade, resto 501. Cookies de sessão
  guardados só em `bridges/instagram/session/`. Teste com API falsa local:
  `node bridges/instagram/test.mjs`.
- **Messenger** (`bridges/messenger`, 8794): **spike honesto** — prova o fluxo
  de extensão (cookie `c_user`+`xs`, sessão local, logout) mas o upstream não
  está validado: `/capabilities` devolve `[]` e enviar responde 501.
  Teste: `node bridges/messenger/test.mjs`.

Para construir uma extensão própria a partir destes moldes:
`templates/extension-bridge/` + `scripts/validate-extension.mjs` +
checklist em `docs/EXTENSION_REVIEW.md`.

## Bridge Hub — arranque automático e centralizado

Em vez de gerires terminais e portas à mão, há duas vias automáticas:

- **App desktop (Tauri)**: ao clicares **Ligar** (ou ligares o switch) numa
  extensão cujo manifesto declara `localBridgeDir`, o núcleo Rust
  (`src-tauri/src/lib.rs`, `start_bridge`/`stop_bridge`) arranca
  `node <localBridgeDir>/server.mjs` se estiver parado, espera por `/health`
  (o log da bridge fica em `.strawberry-bridges/<id>.log`) e mantém o processo
  enquanto a extensão estiver ligada — incluindo a fase *waiting_qr* do login.
  **Desligar**, desligar o switch, **Remover**, trocar o endpoint, logout e
  fechar a app param a bridge (árvore de processos, não só o Node). Ao
  reabrir a app nada arranca sozinho: cada extensão começa desligada e só
  volta a correr quando ligares. Sem `localBridgeDir`, a bridge é gerida
  externamente e a app apenas se liga ao `endpoint`.
- **Browser/dev**: um só comando para todas —
  `pnpm bridges` (ou `node scripts/bridge-hub.mjs --only whatsapp,echo --check`
  para smoke test). Arranca as bridges cujo env esteja definido, confirma
  `/health` de cada uma e Ctrl+C pára tudo. Para a app web arrancar bridges
  sob demanda (sem as manter sempre a correr), usa o servidor de controlo:
  `node scripts/bridge-hub.mjs --control-only` (127.0.0.1:8795,
  `POST /start?id=&dir=` / `POST /stop?id=`); Ctrl+C pára tudo o que ele arrancou.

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
