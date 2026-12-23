# Bridge Messenger — SPIKE

> **Estado: spike.** Esta bridge prova o fluxo de extensão (importar cookie →
> sessão local → estado de login → remoção limpa) mas **ainda não fala com o
> Messenger a sério**: `/conversations` devolve `[]`, as capacidades declaradas
> são `[]` e enviar/editar/reagir devolvem **501**. Não é uma limitação
> escondida — está no manifesto e no `GET /capabilities`.

## Correr o spike

```powershell
node server.mjs          # http://127.0.0.1:8794
```

Na app: Extensões → Messenger (spike) → Ligar, cola os cookies `c_user` e `xs`
de messenger.com (DevTools → Application → Cookies). São guardados apenas em
`bridges/messenger/session/cookie.txt`.

## Próximos passos para sair do spike

1. Validar um cliente upstream (API web/GraphQL do Messenger) contra `MESSENGER_API_BASE` mockável, como no Instagram.
2. Mapear threads/items para `normalize.mjs` (funções puras testáveis).
3. Declarar capacidades reais no manifesto só quando funcionarem de verdade — incluindo o que os chats E2EE não permitem.
4. Só então ligar `send` e remover o 501.

Enquanto isso, o valor deste spike é ser o **molde mínimo de uma extensão com
login por cookie**: manifesto, sessão local, estados de auth e remoção limpa,
sem o núcleo da app depender dele para nada.
