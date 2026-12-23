# Bridge Signal (experimental)

Uma extensão Strawberry que liga a tua conta Signal através do
[signal-cli](https://github.com/AsamK/signal-cli) em modo `jsonRpc`
(signal-cli ≥ 0.14), falando o protocolo Bridge v1.1 (REST + SSE em
127.0.0.1). **Estado: experimental** — o caminho real (instalar, ler o QR,
receber mensagens) valida-se com o teu telemóvel; os testes automáticos usam
um RPC falso, sem conta real.

## Pré-requisitos

1. **signal-cli ≥ 0.14** instalado. Não há binário Windows oficial: usa o
   arquivo JVM oficial (`signal-cli-<versão>.tar.gz` das
   [releases](https://github.com/AsamK/signal-cli/releases)), que traz
   `bin\signal-cli.bat` + `lib\*.jar`.
2. **Java 25 (runtime)** no `JAVA_HOME` ou no `PATH` — o build JVM do
   signal-cli atual exige JRE 25 (um JRE 17 não arranca). Ex.: Temurin JRE 25
   descompactado numa pasta à escolha.
3. Node ≥ 18 para correr esta bridge (zero dependências npm).

> O launcher `.bat` oficial parte com "input line too long" em caminhos
> longos. Por isso, quando `SIGNAL_CLI_BIN` aponta para um `.bat` com pasta
> `lib\` ao lado, a bridge invoca diretamente
> `java -cp "<lib>\*" org.asamk.signal.Main` (via `JAVA_HOME`). Se preferires,
> aponta `SIGNAL_CLI_BIN` para o `.jar` ou mete um `signal-cli` nativo no PATH.

## Ligar (na app)

1. **Extensões → Signal → Ligar.** Como o manifesto declara
   `localBridgeDir: bridges/signal`, a app arranca esta bridge por ti
   (`node server.mjs`) e espera por `/health`.
2. Sem conta ligada, o cartão mostra o **QR**: lê-o no Signal
   (**Definições → Dispositivos ligados → +**) e aprova no telemóvel.
   O QR é o URI de aprovisionamento em texto; a app desenha a imagem.
   Enquanto a ligação está pendente, a bridge devolve sempre o mesmo QR.
3. Aprovado, a bridge confirma contactos/grupos (pede uma sincronização ao
   telemóvel se vier vazia) e as conversas/mensagens aparecem na caixa de
   entrada, com eventos em tempo real por SSE.

## Correr à mão (opcional)

```powershell
$env:SIGNAL_CLI_BIN="C:\caminho\signal-cli-0.14.11\bin\signal-cli.bat"
$env:JAVA_HOME="C:\caminho\jre-25"             # pasta do JRE 25 (contém bin\java.exe)
$env:PORT="8792"                                # opcional
node server.mjs
```

`SIGNAL_ACCOUNT` (número ou ACI) só serve para escolher conta quando há
várias ligadas nesta máquina. Sem ele, a bridge usa a primeira.

## Dados locais

- `bridges/signal/session/bridge-store.json` — conversas/mensagens já
  recebidas (o signal-cli não reenvia histórico ao religar). Sobrescrevível
  com `SIGNAL_SESSION_DIR`. Está no `.gitignore`.
- A pasta de dados própria do signal-cli guarda as chaves da conta ligada.
  **Fazer logout na app não desliga o dispositivo**: para terminar a ligação
  de vez, remove "Strawberry" em **Definições → Dispositivos ligados** no
  telemóvel (e, se quiseres, apaga a pasta de dados do signal-cli).

## Limites honestos

- **Imagens** (capability `media`): enviar anexa os bytes como data URI ao
  `send` do signal-cli (texto pode vir vazio; máx. 10 MB/imagem); imagens
  recebidas são mostradas na app com os bytes servidos preguiçosamente em
  `GET /media/:id` (guardados em cache em `session/media/`). Vídeo e outros
  ficheiros continuam só-metadados (chip nome/tipo/tamanho) até haver
  download validado para eles.
- Editar mensagens não é suportado pelo Signal (501).
- Se o signal-cli ou o Java 25 não existirem, `/auth/status` devolve `error`
  com a razão — a bridge nunca finge estar ligada.
- Requer signal-cli recente (0.14+): o modo `jsonRpc` multi-conta com
  `startLink`/`finishLink` não existe nas versões antigas com `daemon`.

## Teste

```powershell
node test.mjs   # RPC falso: login, QR reutilizável, mensagens, reações, envio (501 ao editar)
```

## Remoção completa

1. Na app: Extensões → Signal → **Desligar** (a app para a bridge) e Remover.
2. No telemóvel: remover o dispositivo ligado, se existir.
3. Opcional: apagar `bridges/signal/session/` e a pasta de dados do signal-cli.
