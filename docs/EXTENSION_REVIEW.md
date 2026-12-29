# Checklist de revisão de extensões

Critérios para uma extensão entrar na galeria oficial (ou ser recomendada).
Nada disto é burocracia: é o que mantém o utilizador seguro quando uma
plataforma muda ou parte.

## Segurança

- [ ] Bridge só escuta em `127.0.0.1`; nunca `0.0.0.0`.
- [ ] Segredos (tokens, cookies, passwords) só em variáveis de ambiente ou na
      pasta de sessão local da bridge — nunca no manifesto, nunca na app,
      nunca em `localStorage`.
- [ ] `permissions` do manifesto lista só a rede realmente usada e está
      correta (o utilizador confirma-as ao importar).
- [ ] Ficheiros de sessão criados com permissões restritas quando aplicável
      (ex.: `0o600`) e ignorados pelo git.
- [ ] Sem telemetria, sem servidor intermédio próprio por omissão. Se houver
      algum, está declarado nas permissões e no README.

## Protocolo (Bridge v1.1)

- [ ] `/health`, `/capabilities`, `/conversations`,
      `/conversations/:id/messages`, `/messages/send|edit|react`, `/events`
      respondem no contrato (`docs/EXTENSIONS.md`).
- [ ] Eventos SSE em tempo real para mensagens novas/alteradas e typing.
- [ ] Login (se aplicável) via `/auth/status|qr|cookie|logout` com estados
      verdadeiros — "a correr" ≠ "conta ligada". Autenticação em vários passos
      (ex.: password 2FA depois do QR) usa `state: "waiting_step"` +
      `challenge` e `POST /auth/step` (Bridge v1.8).
- [ ] Restrições por conversa são honestas (Bridge v1.8): canais só de leitura
      e grupos sem permissão de publicação omitem `sendText` nas
      `capabilities` da conversa e indicam `sendRestriction`; DMs bloqueadas
      marcam `blocked: true` e continuam listadas para poderem ser
      desbloqueadas.
- [ ] Erros legíveis em PT/EN; falhas de envio propagam para a app marcar a
      mensagem como `failed` com Retry (nunca sucesso fingido).

## Honestidade de capacidades

- [ ] `/capabilities` declara **só** o que funciona hoje contra a API real.
      `search` só se pesquisa mesmo no histórico do servidor/provider;
      `block` só se bloqueia/desbloqueia a conta no provider.
- [ ] O que não é suportado devolve `501` — incluindo editar/reagir em
      plataformas que não os têm.
- [ ] Limitações conhecidas (histórico parcial, mídia só listada, E2EE
      parcial, risco de banimento/checkpoint) escritas no README da bridge e
      na descrição do manifesto.

## Remoção limpa

- [ ] Remover a extensão no painel apaga conversas da app (garantido pelo
      núcleo) **e** o README explica apagar a pasta de sessão local.
- [ ] `POST /auth/logout` termina a sessão remota quando a plataforma permite
      e apaga a sessão local.
- [ ] Nenhuma dependência nova no núcleo: a extensão vive no seu próprio repo
      (ou pacote `.zip`); removê-la da app não parte mais nada.

## Testes e docs

- [ ] `node test.mjs` verde contra upstream simulado/local (sem credenciais
      reais no CI).
- [ ] `scripts/validate-extension.mjs <manifest> --live` sem divergências
      (ou `--allow-cap-diff` justificado no README, ex.: spikes).
- [ ] README: como correr, como ligar a conta, variáveis de ambiente,
      limites, remoção completa em 3 passos.
