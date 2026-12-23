# Bridge WhatsApp — Strawberry (extensão experimental)

Liga a tua conta WhatsApp pessoal à Strawberry via **Baileys** (protocolo
WhatsApp Web multi-dispositivo), expondo o contrato Bridge v1.1 em
`http://127.0.0.1:8791`. É uma **extensão removível**: o núcleo da app não
depende dela; se deixar de funcionar, desinstala-a no painel Extensões.

## Correr

```powershell
cd bridges/whatsapp
npm install
npm start
```

Depois, na app: **Extensões → WhatsApp → Ligar** e lê o QR com o telemóvel
(WhatsApp → Definições → Dispositivos ligados). A sessão fica em
`bridges/whatsapp/session/` (credenciais Baileys, **não commitar**, tratar como
segredo).

## O que faz / limites honestos

- Chats e grupos, mensagens em tempo real, envio de texto, editar/apagar,
  reações, typing e recibos de leitura conforme o protocolo.
- Histórico: o que o WhatsApp sincroniza no login (`messages.upsert` append);
  sem backfill profundo por conversa no MVP.
- Envio de mídia ainda **não** suportado (501) — a app só guarda referências
  de anexos (`name`/`meta`), sem bytes.
- Cliente não-oficial: há risco (baixo mas real) de o WhatsApp restringir a
  conta por automação. Uso pessoal, volume humano.

## Remover por completo

1. App: Extensões → WhatsApp → remover (apaga conversas/sessão na app).
2. Disco: apaga `bridges/whatsapp/session/` (a app não apaga processos nem
   pastas de bridges externas — isto muda na fase Rust/sidecars).
3. Opcional: revoga o dispositivo ligado nas definições do WhatsApp.

## Desenvolvimento

`normalize.mjs` é puro e testável (`npm test` — fixtures Baileys + boot
offline com `STRAWBERRY_OFFLINE=1`). O desenho — sessão pessoal + QR — é o
mesmo padrão que os devs de extensões devem seguir; ver
`docs/EXTENSIONS.md` e `templates/extension-bridge/`.
