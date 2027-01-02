# Bridges reais — extensões oficiais

As extensões oficiais falam o protocolo Bridge v1 + aditivo (`docs/EXTENSIONS.md`)
e, **no desktop, correm como processos separados do utilizador**, com as
credenciais apenas no ambiente do processo — nunca no manifesto nem no
`localStorage` da app. A única exceção nesta vaga é o Instagram no Android,
que corre **nativo in-process** no host (ver "Android (v1)" abaixo); o
manifesto continua `transport: "sidecar"` e o protocolo não muda.
Na app: **Extensões** (puzzle na sidebar) → Ligar. O endpoint é editável em
cada cartão (útil se correres a bridge noutra porta/host).

> **Atualização:** o diretório `bridges/` foi removido do monorepo. As
> extensões oficiais WhatsApp, Signal, Instagram e Messenger vivem em repos
> públicos próprios (`Nihhiu/strawberry-extension-*`) e são instaladas pelo
> catálogo `Nihhiu/strawberry-extensions`. O protocolo descrito abaixo
> continua a ser o contrato das extensões.

Harness HTTP/SSE e normalização vivem no `common/` de cada repo de extensão
oficial (ex.: `strawberry-extension-signal/common/bridge-server.mjs`). Cada
extensão tem o seu `manifest.json` + pacote `.zip` publicado em Releases.

**Bridge v1.2 (M1):** `POST /messages/delete` apaga na plataforma real —
WhatsApp via `sendMessage(jid, { delete: waKey })` do Baileys (handler já existia,
passou a ser roteado pelo harness), Signal via `remoteDelete` do sidecar.
Instagram/Messenger continuam sem handler: o harness responde 501 e a
capability `delete` **não** é declarada. As replies resolvem-se por
`replyTo.id` (fallback autor/texto só para clientes antigos) e os anexos de
áudio carregam `kind: "audio"|"voice"` + `durationMs`.

**Login pelo browser (app 1.3.0):** o `auth.webLogin` do manifesto declara o
URL de login, os domínios e os cookies necessários. No desktop, o botão
**Entrar na web** abre uma janela de login e o comando Tauri `web_login`
recolhe os cookies de sessão desses domínios (incluindo HttpOnly) e
devolve-os à extensão; colar o cookie continua como alternativa. No Android
`web_login` devolve `web-login-unsupported` e mantém-se a colagem de cookie.
Instagram e Messenger declaram `webLogin`.

**Confirmação de leitura (v1.4):** `POST /messages/read` (dispatch `read`)
confirma no provider que as mensagens foram lidas na app. Handlers reais:
WhatsApp via `readMessages(keys)`, Signal via `sendReceipt` do backend
presage (recibo ao autor de cada mensagem; em grupo, uma chamada por
autor), Instagram pelo endpoint de read receipts e Messenger pelo protocolo
web. As quatro extensões declaram `readReceipts`; as que não têm handler
respondem 501 honesto. A app só chama com a definição ligada (por omissão) e
só com ids recém-lidos — sem reenvio retroativo; a extensão zera também as
não lidas locais quando o provider aceita a confirmação.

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

**Envio de media (M1b) + stdio (M2):** anexos sem `dataBase64` respondem 501
quando a bridge não suporta upload. O Signal ganhou `edit` + `delete` reais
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
**Instagram** e **Messenger** não declaram `voiceNotes` e não suportam voz.
Sem a capability declarada, o botão de microfone **não aparece** na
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

## Android (v1) — só Instagram nativo in-process

No Android, **só o Instagram** (`com.strawberry.instagram`) tem provider
nativo nesta vaga: a lib Rust da extensão corre **in-process no host**,
sem subprocesso nem binário sidecar executável de dados, e a instalação
no Android não descarrega nem extrai pacote sidecar para esse id. É a
mesma extensão e o mesmo protocolo Bridge v1.7 do desktop — nenhuma
capability nova nasce desta variante.

- **Foreground-only:** não há foreground service, notificações próprias
  nem polling com a app fechada. A thread de polling do core (por
  omissão 60 s, como no binário desktop) só corre enquanto a app/host
  mantém a bridge arrancada; parar a bridge junta essa thread.
- **Login v1 por colagem de cookie:** liga-se colando o cookie de
  sessão do Instagram (o campo existente de cookie da extensão). O
  web-login móvel **não** é prometido nem usado nesta vaga: em Android
  o comando `web_login` devolve hoje `web-login-unsupported`, por
  construção fora do Windows.
- **Kill-switch:** com `STRAWBERRY_NATIVE_EXT=0` no ambiente do host, o
  arranque nativo no Android falha com erro claro ("Instagram nativo
  desativado…") e **não** cai silenciosamente para sidecar — no
  Android o `localBridgeDir` sintético do id nativo não tem binário.
  Fora do Android não há interceção nenhuma: o desktop continua no
  caminho de processo/sidecar como hoje.
- **Limite multi-conta:** a interceção é pelo id exato
  `com.strawberry.instagram` (a primeira conta). Contas extra
  `com.strawberry.instagram~2` **não** são intercetadas nesta vaga e
  no Android terminam em erro honesto, nunca em sucesso silencioso.
- **Messenger adiado no Android:** a 0.4.0 já é funcional no desktop
  pelo protocolo web experimental (ver abaixo), mas não ganha provider
  Android nesta vaga. Entra no futuro como provider seguindo o mesmo
  molde IG (core → host → registry).
- **WhatsApp/Signal só por bridge remota no Android:** sem provider
  nativo nem execução local de sidecar no Android; continuam a
  funcionar como bridges remotas com `endpoint` (+ token), a correr
  noutro lado (ex.: PC/VPS), como no pairing M3a/M3b acima.
- **Desktop inalterado:** em Windows/Linux/macOS o Instagram continua
  a correr como sidecar em processo separado (`Process`/stdio, ou
  HTTP), com o mesmo manifesto `transport: "sidecar"` espelhado.
- **O que ainda não está provado:** os checks de compilação para
  `aarch64-linux-android` passam, mas o arranque ponta-a-ponta em
  device real (colar cookie → conversas → enviar) **não** está
  verificado nesta vaga — não o presumimos como funcional em device.

## Testes (sem credenciais reais)

Cada extensão oficial (repo próprio) inclui `test.mjs` contra um upstream
local simulado; corre-se com `npm test` dentro do repo da extensão. O pacote
publicado inclui apenas `manifest.json`, `server.mjs` (bundle) e `LICENSE`.

## Fase 3 — WhatsApp, Signal, Instagram, Messenger (extensões oficiais externas)

Todas são extensões instaláveis/removíveis pelo catálogo oficial: remover no
painel apaga conversas/rascunhos/agendados da app; a sessão local fica em
`.strawberry-bridges/sessions/` (pasta de dados da app) e apaga-se à mão.

- **WhatsApp** (`strawberry-extension-whatsapp`, 8791, sidecar Rust `whatsapp-rust`, v0.5.0):
  QR de dispositivo ligado (o telemóvel mostra "Strawberry" nos dispositivos
  ligados), chats/grupos, backfill do que o WhatsApp sincroniza no login,
  texto, media, respostas, reações, edição, apagar, typing e confirmações de
  leitura. Bridge v1.7, sem Node em runtime. O nome do dispositivo só se aplica
  a novos emparelhamentos. Testes: `cargo test --locked --features whatsapp` em
  `sidecar/`.
- **Signal** (`strawberry-extension-signal`, 8792, sidecar Rust `presage`, v0.5.0):
  QR em Dispositivos associados; **não precisa de Node, Java nem signal-cli**
  desde a 0.4.0. Texto, media, respostas, reações, edição, apagar, typing,
  confirmações de leitura e grupos. O histórico local é importado de
  `bridge-store.json`; a sessão nova usa a store do presage (atualizar de 0.3.x
  obriga a relinkar). Testes: `cargo test --locked --features presage` em
  `sidecar/`. Instalação e limites: `strawberry-extension-signal/README.md`.
- **Instagram** (`strawberry-extension-instagram`, 8793, sidecar Rust, v0.4.0):
  login pelo browser (`webLogin`, app 1.3.0 no desktop) ou cookie de sessão
  (`sessionid`) da API web não-oficial; `sendText` e `readReceipts`, o resto
  responde 501. Bridge v1.7, `messages` com paginação, sem media. Cookies
  guardados só na pasta de sessão da app. Testes: `cargo test` no repo da
  extensão. **No Android** corre a variante nativa in-process
  foreground-only descrita em "Android (v1)" acima (login por colagem de
  cookie; o core da extensão é a mesma lib Rust), em vez do sidecar em
  processo separado do desktop.
- **Messenger** (`strawberry-extension-messenger`, 8794, sidecar Rust, v0.4.0):
  funcional no desktop pelo protocolo web experimental — login pelo browser
  (`webLogin`) ou cookies `c_user`+`xs`, conversas (DMs e grupos), envio,
  confirmações de leitura, anexos, links e paginação; editar, reagir, typing,
  apagar e pesquisar respondem 501 honesto; sessão inválida reporta
  `SESSION_EXPIRED`. Testes: `cargo test` no repo da extensão. Sem provider
  Android nesta vaga (adiado; ver "Android (v1)").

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
só com o nosso protocolo leve.

## O que continua fora (como pedido)

Nada disto é núcleo: cada plataforma experimental é uma extensão que se pode
remover sem resíduo na app. A execução de sidecars pelo core Rust e a guarda
de credenciais no OS Keychain são a Fase 0 do plano original e podem absorver
estas bridges sem mudar o protocolo nem a UI — até lá correm como processos
locais documentados por bridge.
