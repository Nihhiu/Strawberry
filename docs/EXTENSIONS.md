# Extensões Strawberry — protocolo Bridge v1.1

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
| `transport` | sim | `bridge` (HTTP/SSE) ou `sidecar` (executado pelo core — fase seguinte) |
| `endpoint` | bridge | URL base, ex.: `http://127.0.0.1:8787` |
| `localBridgeDir` | — | Pasta relativa (dentro do projeto) com o `server.mjs` da bridge que o núcleo pode arrancar/parar ao ligar/desligar a extensão. Ausente = bridge gerida externamente (a app só se liga ao `endpoint`) |
| `entrypoint` | sidecar | Caminho do executável dentro do pacote |
| `capabilities` | sim | ⊆ `sendText media reactions reply edit delete typing readReceipts groups calls schedule` |
| `auth.type` | — | `none \| apiKey \| oauth2 \| qr \| usernamePassword \| cookies` |
| `auth.fields` | — | Campos do formulário de ligação (chave, rótulo, `secret`) |
| `permissions` | — | Declaradas e confirmadas pelo utilizador ao importar (ex.: `network:127.0.0.1`) |
| `protocol` | — | Versão do protocolo (`bridge/1.1` nas extensões atuais) |
| `sessionDirHint` | — | Onde a bridge guarda a sessão local (mostrado ao remover) |

## Endpoints da bridge

Tipos normalizados em `src/lib/providers/types.ts`
(`Conversation`, `Message`, `ProviderEvent`).

```
GET  /health                    → { "ok": true }
GET  /capabilities              → { "capabilities": ["sendText", ...] }
GET  /conversations             → Conversation[]        (providerId é ignorado; a app usa o id da extensão)
GET  /conversations/:id/messages→ Message[]
POST /messages/send { conversationId, text, replyTo?, attachments? } → Message
POST /messages/edit { messageId, text }
POST /messages/react { messageId, reaction }
POST /messages/hide { conversationId, messageId }   (opcional; ver abaixo)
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

Bridge v1.1 — login (opcional; a app distingue "bridge a correr" de "conta ligada"):

```
GET  /auth/status               → { "state": "logged_in|waiting_qr|logged_out|error", "detail?" }
GET  /auth/qr                   → { "qr": "<data URL ou texto do código>" }
POST /auth/cookie { value }     → AuthStatus (importa cookie de sessão; só localhost)
POST /auth/logout               → termina a sessão e apaga a sessão local
```

Sem sessão ligada, `/conversations` devolve `[]` — estado, não erro. Evento SSE
`{ "type": "login.updated", "state": ..., "detail?" }` avisa a app das transições.

### Media (`media` capability) — imagens e anexos

Declara `media` **só se enviar e receber bytes funcionarem de verdade** — a
app mostra o botão de anexar / arrastar / colar apenas nessas conversas.
Sem a capability, os anexos recebidos continuam a aparecer como chip
(nome + `meta`), que é o comportamento correto para bridges só-texto.

`AttachmentRef` (mensagens recebidas e payload de envio):

```jsonc
{
  "name": "foto.png",          // nome original do ficheiro
  "meta": "PNG · 200 KB",      // fallback legível (bridges antigas)
  "kind": "image",             // "image" | "file" (opcional)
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

## Bridges reais incluídas (Fase 2)

- **Telegram** (`bridges/telegram-bot`, porta 8788): Bot API oficial —
  fala como bot, não como conta pessoal.
- **Matrix** (`bridges/matrix`, porta 8789): Client-Server API v3,
  `/sync` contínuo, token ou password só no ambiente do processo.
- **Email** (`bridges/email`, porta 8790): IMAP a ler + SMTP a enviar,
  agrupado por correspondente, com threading ao responder.

Detalhes, variáveis de ambiente, capabilities reais e limites de cada uma:
`docs/BRIDGES.md`. Os manifestos destas bridges estão pré-instalados na app
(desligados) e também em `bridges/<plataforma>/manifest.json` para importação.
O endpoint de cada extensão é editável no painel; os segredos nunca entram
na app (nem manifesto, nem `localStorage`).

## Extensões experimentais (Fase 3) — pessoais e removíveis

As quatro plataformas sem API oficial entram como **extensões opt-in**, cada uma
removível sem tocar no núcleo (remover no painel apaga conversas/rascunhos/
agendados da app; a sessão local da bridge apaga-se à mão na pasta indicada):

- **WhatsApp** (`bridges/whatsapp`, 8791): Baileys, login por QR de dispositivo
  ligado. Risco de banimento baixo mas real; mídia de envio ainda 501.
- **Signal** (`bridges/signal`, 8792): via signal-cli ≥0.14 (modo `jsonRpc`).
  Experimental: login por QR de dispositivo gerado pela bridge (`startLink`/
  `finishLink`); o núcleo desenha o QR a partir do URI em texto.
- **Instagram** (`bridges/instagram`, 8793): API web não-oficial por cookie de
  sessão. Só `sendText` hoje; checkpoints da Meta fazem parte do risco.
- **Messenger** (`bridges/messenger`, 8794): **spike** — fluxo de extensão
  provado (cookie/sessão/remoção), upstream ainda não validado: zero
  capacidades declaradas e envios 501, de propósito.

Detalhes e honestidade de cada uma: `docs/BRIDGES.md` (secção Fase 3).

## Tutorial — a tua primeira extensão

1. Copia `templates/extension-bridge/` (zero dependências, comentado) e escolhe
   uma porta livre no manifesto. Se quiseres que a app arranque a tua bridge
   ao ligar a extensão, declara `localBridgeDir` com a pasta dela
   (relativa à raiz do projeto); sem isso, a bridge corre externamente.
2. Edita `server.mjs`: liga o teu upstream nos TODOs, separa a normalização em
   funções puras (molde: `bridges/*/normalize.mjs`), emite `message.created`
   por SSE quando entrares mensagens.
3. Declara só capacidades reais em `/capabilities`; o resto responde `501`.
4. Valida: `node test.mjs` e
   `node scripts/validate-extension.mjs manifest.json --live`
   (código 2 = capacidades declaradas ≠ servidas; `--allow-cap-diff` para
   spikes assumidos).
5. Na app: Extensões → Importar manifesto → Ligar.

Checklist de publicação/revisão (segurança, remoção limpa, testes):
`docs/EXTENSION_REVIEW.md`. Galeria de exemplos vivos por padrão de login:
Echo (toy) · Telegram (bot) · WhatsApp (QR) · Instagram/Messenger (cookie) ·
Signal (daemon externo).

## Fora de âmbito por agora

- Execução de sidecars binários empacotados e guarda de credenciais no OS
  Keychain: migram para o core Rust na fase seguinte. Hoje o núcleo já arranca
  bridges Node declaradas via `localBridgeDir` (desktop) / hub de controlo
  (browser); as restantes correm fora da app e a app só guarda o endpoint.
