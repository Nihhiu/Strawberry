# Bridge Instagram (experimental, não-oficial)

Extensão Strawberry para DMs do Instagram através da API web (`direct_v2`),
com login por **cookie de sessão**. Zero dependências (só `fetch` do Node).

## Correr

```powershell
node server.mjs          # http://127.0.0.1:8793
```

Na app: **Extensões → Instagram → Ligar**, depois cola o valor do cookie
`sessionid` (DevTools do browser, em instagram.com → Application → Cookies).
A cookie é guardada apenas em `bridges/instagram/session/cookie.txt` (fora da
app) e nunca sai da máquina exceto nos pedidos à API do Instagram.

## Limites honestos

- **Não-oficial**: a Meta pode mudar endpoints, expirar a sessão ou pedir
  checkpoint (verificação no browser). Se acontecer, `/auth/status` mostra
  `error` com a razão — reimporta um cookie novo.
- Só enviar texto está implementado; mídia recebida é listada, não descarregada.
  Editar/reagir devolvem 501 (declarado nas capacidades).
- O histórico vem do inbox/threads da API web; polling de 60s (`INSTAGRAM_POLL_MS`).
- Risco de conta: automação com cookie pode levar a checkpoint/banimento. Usa uma conta secundária.

## Remoção completa

1. Fechar este processo.
2. Apagar `bridges/instagram/session/` (contém o cookie).
3. Na app: Extensões → Instagram → Remover.
