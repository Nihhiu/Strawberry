# Extensões Strawberry — protocolo Bridge v1.1 + v1.2 + v1.3 + v1.4 aditivo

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
| `capabilities` | sim | ⊆ `sendText media reactions reply edit delete typing readReceipts groups calls schedule` |
| `auth.type` | — | `none \| apiKey \| oauth2 \| qr \| usernamePassword \| cookies` |
| `auth.fields` | — | Campos do formulário de ligação (chave, rótulo, `secret`) |
| `permissions` | — | Declaradas e confirmadas pelo utilizador ao importar (ex.: `network:127.0.0.1`) |
| `protocol` | — | Versão do protocolo (`bridge/1.1` nas extensões atuais) |
| `sessionDirHint` | — | Onde a bridge guarda a sessão local (mostrado ao remover) |
| `limits` | — | Limites de conteúdo da bridge em bytes (objeto; ex.: `{ "imageBytes": 10485760 }`). Ausente = a app assume 10 MiB. Ver "Media" |
| `formatting` | — | Sintaxe de formatação que a plataforma usa (objeto por formato; ver "Formatação"). Ausente = sem ações de formatação e bolhas em texto simples |

## Endpoints da bridge

Tipos normalizados em `src/lib/providers/types.ts`
(`Conversation`, `Message`, `ProviderEvent`).

```
GET  /health                    → { "ok": true }
GET  /capabilities              → { "capabilities": ["sendText", ...] }
GET  /conversations             → Conversation[]        (providerId é ignorado; a app usa o id da extensão)
GET  /conversations/:id/messages→ Message[]
GET  /conversations/:id/messages/search?q=…&limit=… → { messages: Message[], total?: number } (v1.3, opcional)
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
  provider* (ex.: `deleteMessage` na Bot API do Telegram, redact no Matrix,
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
  provider (Telegram: `sendPhoto/sendAudio/sendVoice/sendVideo/sendDocument`
  multipart; Matrix: upload `/media/v3/upload` → `mxc://` + `m.image/m.audio/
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

**Transporte stdio (M2 — desktop, zero portas):** com `transport: "sidecar"`
(manifesto) e o harness a correr com `STRAWBERRY_TRANSPORT=stdio`, os mesmos
handlers são expostos em NDJSON sobre stdin/stdout em vez de HTTP:

```
→ {"id":1,"method":"send","params":{"conversationId":"42","text":"oi"}}
← {"id":1,"result":{ ...Message }}
← {"id":2,"error":{"code":501,"message":"delete não implementado nesta bridge"}}
← {"method":"event","params":{"type":"message.created", ...}}   (substitui o SSE)
```

Métodos: `health`, `capabilities`, `conversations`, `messages`, `search`, `send`,
`edit`, `react`, `delete`, `read`, `hide`, `getMedia` (devolve `{contentType,
dataBase64}`), `authStatus`, `authQr`, `authCookie`, `authLogout`,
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
`-signal`, `-instagram`, `-messenger`), publicados como GitHub Releases por
tag `v*`; a app não traz nenhuma extensão empacotada — instalar é sempre
descarregar e registar.

- Formato do catálogo: array de manifestos, ou
  `{ "extensions": [ … ] }`. Cada entrada é um manifesto direto ou um
  invólucro `{ "manifest": {…} | "<url>", "packageUrl": "<url do .zip>",
  "packageSha256": "<hex de 64>" }` (alias `zip`); URLs relativas
  resolvem-se contra a URL do catálogo. Entradas inválidas são saltadas
  com o erro visível; ids duplicados — a última entrada ganha.
- Entrada **remota** (`transport: "bridge"` com `endpoint`): instala já,
  sem ficheiros locais — corre onde o endpoint diz (ver pairing M3b).
- Entrada **pacote** (`transport: "sidecar"` com `packageUrl`): o zip traz
  `manifest.json` + `server.mjs`; Instalar descarrega, valida (id, versão do
  manifesto, entrypoint e SHA-256 quando `packageSha256` está presente) e
  extrai (só desktop). Se o SHA-256 não bater certo, a instalação é recusada.
  Sidecar sem `packageUrl` aparece como "requer pacote .zip" — não é
  instalável a partir do catálogo, e a UI diz isso em vez de fingir.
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
- Limites honestos: no browser um zip não pode correr código — o import
  de pacotes fica desativado com explicação (só bridges remotas); o
  entrypoint tem de ser `server.mjs` (o supervisor arranca esse nome);
  tokens nunca vêm no catálogo nem no pacote (memória, M3a).

**Telegram nativo Rust (M5a — desktop):** a bridge
`com.strawberry.telegram` corre **in-process no núcleo Rust**
(`src-tauri/src/native_telegram.rs`): thread de polling de `getUpdates`
(25 s, backoff em erro, offset em memória) + dispatch síncrono dos
mesmos métodos do harness no `bridge_rpc`, emitindo os mesmos eventos
`bridge-event-<id sanitizado>`. O frontend não muda — pede stdio como às outras
built-ins, e o supervisor interceta no `start_bridge`. Sem processo
filho nem runtime Node para esta bridge (medido: o bridge Node idle
ocupa ~71,5 MB; o nativo é uma thread no processo principal).
`TELEGRAM_BOT_TOKEN` continua a ser o segredo (env do processo da app).
Kill-switch de regressão: `STRAWBERRY_NATIVE=0` volta ao bridge Node
em stdio.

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
precisar de ferramentas que não vêm dentro da extensão (ex.: Signal precisa de
`signal-cli` e Java 25). Em vez de falhar só com um erro, `/auth/status` (e o
método stdio `authStatus`) pode trazer um bloco `setup` **enquanto faltar
algo**; ausente = requisitos satisfeitos.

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
`~riscado~`, ```` ```código``` ````; Signal: `**negrito**`, `*itálico*`,
`~~riscado~~`, `` `código` `` e sem citação). O manifesto declara o subconjunto
que a extensão suporta; a app usa **só** esses formatos nas ações de seleção do
composer e no rendering das bolhas. Formatos omitidos não aparecem ao
utilizador e os respetivos marcadores ficam como texto literal.

```jsonc
"formatting": {
  "bold":          { "type": "wrap", "start": "*",  "end": "*"  },
  "italic":        { "type": "wrap", "start": "_",  "end": "_"  },
  "strikethrough": { "type": "wrap", "start": "~",  "end": "~"  },
  "code":          { "type": "wrap", "start": "```", "end": "```" },
  "quote":         { "type": "line", "prefix": "> " }
}
```

- Chaves permitidas: `bold`, `italic`, `strikethrough`, `code` (regra
  `{ "type": "wrap", "start", "end" }`; marcadores não vazios, sem espaços nem
  caracteres de controlo, máx. 16 caracteres) e `quote` (regra
  `{ "type": "line", "prefix": "> " }`; prefixo não vazio, máx. 16).
- O texto no contrato da bridge continua a ser **uma string simples** em
  `Message.text` e nos payloads de envio/edição: a bridge recebe o texto já com
  a sintaxe declarada no envio/edição e devolve texto com essa sintaxe (a
  bridge traduz de/para o formato nativo do provider, ex.: segmentos de estilo
  do Signal). A app não conhece sintaxes nativas.
- Sem `formatting` (ou objeto vazio) nada muda: comportamento de texto simples.
- A app aplica os marcadores no rascunho do composer (seleção + botão direito
  ou Shift+F10) e renderiza os formatos declarados nas bolhas (incluindo
  citações por linha e código inline). Realce de pesquisa e links continuam a
  funcionar dentro do texto formatado.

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
  "kind": "image",             // "image" | "audio" | "voice" | "file" (opcional)
  "durationMs": 4200,          // opcional (áudio/voz)
  "mimeType": "image/png",     // opcional
  "sizeBytes": 204800,         // opcional
  "width": 1282, "height": 752,// opcional (sem isto a app usa 4/3)
  "id": "att-123",             // opcional: referência para /media/:id
  "url": "/media/att-123"      // opcional: absoluto ou relativo à bridge
}
```

- **Receber**: devolve `url` (absoluto, ou relativo — a app resolve
  `/media/...` contra o `endpoint` da bridge) e a app mostra a imagem na
  bolha. O harness (`bridges/common/bridge-server.mjs`) serve
  `GET /media/:id` quando o handler declara `getMedia(id)` →
  `{ buffer|dataBase64, contentType }` (404 JSON se não existir). Os
  bytes podem vir de download preguiçoso ao upstream, cache local da
  bridge, etc. — a app só precisa do URL.
- **Enviar**: `POST /messages/send` recebe `attachments` com bytes:
  `{ name, mimeType, sizeBytes, dataBase64 }` (`dataBase64` SEM prefixo
  `data:`; texto pode vir vazio quando há anexos). A bridge converte para
  o formato do upstream (ex.: Signal: data URI
  `data:<mime>;filename=<name>;base64,<data>` no RPC `send`) e devolve a
  `Message` enviada **sem bytes** — com `url`/`id`/`mimeType`/... se os
  tiver (ex.: servidos depois via `/media/:id`).
- **Persistência**: a app nunca guarda `dataBase64` nem previews locais no
  disco (localStorage); vivem só em memória para o Retry durante a sessão.
  Bridges não devem incluir bytes/base64 em mensagens devolvidas por
  `GET .../messages`, SSE ou resposta ao envio.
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
{ "type": "typing",          "conversationId": "echo", "typing": true }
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
(`catalog.json`). Um pacote de extensão leva `manifest.json` + `server.mjs`
(bundle esbuild self-contained) + `LICENSE`; o CI de cada repo publica um
release por tag `v*` e o catálogo recalcula `packageSha256`.

- **WhatsApp** (`strawberry-extension-whatsapp`): Baileys, login por QR de
  dispositivo ligado. Reply/reações/editar/apagar/media reais (M1/M1b).
- **Signal** (`strawberry-extension-signal`): via signal-cli ≥0.14 (modo
  `jsonRpc`), login por QR; resposta/reações/media, editar e apagar reais
  para mensagens próprias.
- **Instagram** (`strawberry-extension-instagram`): API web não-oficial por
  cookie de sessão; só `sendText` hoje.
- **Messenger** (`strawberry-extension-messenger`): spike honesto — fluxo de
  cookie/sessão/remoção; envios 501 e `/capabilities` vazio.

O histórico Telegram/Matrix/Email (nativos Rust) foi removido do produto e
não faz parte do catálogo oficial; os módulos Rust mantêm-se apenas como
legado para manifestos antigos explicitamente instalados.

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
Echo (toy) · Telegram (bot) · WhatsApp (QR) · Instagram/Messenger (cookie) ·
Signal (daemon externo).

## Fora de âmbito por agora

- Execução de sidecars binários empacotados e guarda de credenciais no OS
  Keychain: migram para o core Rust na fase seguinte. Hoje o núcleo já arranca
  bridges Node declaradas via `localBridgeDir` (desktop) / hub de controlo
  (browser); as restantes correm fora da app e a app só guarda o endpoint.
