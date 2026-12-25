// Strawberry — cliente do modo `jsonRpc` do signal-cli (signal-cli >= 0.14).
//
// O signal-cli moderno já não expõe o antigo daemon por stdio: o canal RPC
// por stdin/stdout é o comando `jsonRpc`, em modo multi-conta (sem `-a`).
// Nesse modo cada pedido de conta leva `params.account` (número ou ACI) e o
// aprovisionamento de um dispositivo novo faz-se com dois métodos pensados
// para QR:
//   startLink  -> { deviceLinkUri }        (mostrar como QR e parar aqui)
//   finishLink -> { number, aci }          (bloqueia até o telemóvel aprovar)
// Esta camada isola o processo: a bridge só fala connosco por funções, o que
// permite trocar a implementação sem tocar no servidor da bridge.
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { provisioningUriOf } from "./normalize.mjs";

// Instalação manual dedicada em ~/.strawberry-tools (fora do PATH):
// SIGNAL_CLI_BIN manda; sem ele sondamos signal-cli-*/bin nessa pasta antes
// de cair para "signal-cli" no PATH. O JRE 25 daí tem prioridade sobre um
// JAVA_HOME genérico (ex.: JDK 17) porque o signal-cli >= 0.14 rebenta com
// UnsupportedClassVersionError em Java < 25.
const TOOLS_DIR = join(homedir(), ".strawberry-tools");
const IS_WIN = process.platform === "win32";
const JAVA_NAME = IS_WIN ? "java.exe" : "java";

function byVersionDesc(a, b) {
  const pa = a.match(/\d+/g)?.map(Number) ?? [];
  const pb = b.match(/\d+/g)?.map(Number) ?? [];
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pb[i] ?? 0) - (pa[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

function listToolDirs(pattern) {
  try {
    return readdirSync(TOOLS_DIR, { withFileTypes: true })
      .filter((e) => e.isDirectory() && pattern.test(e.name))
      .map((e) => e.name)
      .sort(byVersionDesc);
  } catch {
    return [];
  }
}

function probeSignalCliBin() {
  const names = IS_WIN ? ["signal-cli.bat", "signal-cli.cmd"] : ["signal-cli"];
  for (const dir of listToolDirs(/^signal-cli-\d/)) {
    for (const name of names) {
      const bin = join(TOOLS_DIR, dir, "bin", name);
      if (existsSync(bin)) return bin;
    }
  }
  return null;
}

function probeJava25() {
  for (const dir of listToolDirs(/25/)) {
    const direct = join(TOOLS_DIR, dir, "bin", JAVA_NAME);
    if (existsSync(direct)) return direct;
    try {
      const subs = readdirSync(join(TOOLS_DIR, dir), { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
        .sort(byVersionDesc);
      for (const sub of subs) {
        const exe = join(TOOLS_DIR, dir, sub, "bin", JAVA_NAME);
        if (existsSync(exe)) return exe;
      }
    } catch { /* pasta seguinte da sonda */ }
  }
  return null;
}

const BIN = process.env.SIGNAL_CLI_BIN || probeSignalCliBin() || "signal-cli";
const PROBED_JAVA = probeJava25();
const ACCOUNT_FILTER = process.env.SIGNAL_ACCOUNT ?? "";
const REQUEST_TIMEOUT_MS_TUNED = Number(process.env.SIGNAL_REQUEST_TIMEOUT_MS);
const REQUEST_TIMEOUT_MS =
  Number.isFinite(REQUEST_TIMEOUT_MS_TUNED) && REQUEST_TIMEOUT_MS_TUNED > 0
    ? REQUEST_TIMEOUT_MS_TUNED
    : 30_000;
const FINISH_LINK_TIMEOUT_MS = 10 * 60_000;

function javaExecutable() {
  const home = process.env.JAVA_HOME;
  const homeExe = home ? join(home, "bin", JAVA_NAME) : null;
  // JAVA_HOME explicitamente >= 25 (nome da pasta) manda; resto: JRE 25 sondado.
  const homeMajor = Number(home?.match(/(?:jdk|jre|java|temurin)[-_ ]?(\d+)/i)?.[1] ?? NaN);
  if (homeExe && existsSync(homeExe) && homeMajor >= 25) return homeExe;
  if (PROBED_JAVA) return PROBED_JAVA;
  if (homeExe && existsSync(homeExe)) return homeExe;
  return "java";
}

// Resolve como lançar o binário:
//  - .mjs (fixtures de teste) -> node <path>
//  - .jar                     -> java -jar <path>
//  - .bat/.cmd oficial        -> java -cp "<lib>/*" org.asamk.signal.Main
//    (o launcher .bat rebenta com "input line too long" em caminhos longos;
//    chamar a JVM diretamente com o wildcard da pasta lib evita o .bat)
//  - resto                    -> binário tal e qual (PATH ou executável nativo)
function commandAndArgs(args) {
  if (BIN.endsWith(".mjs")) return { cmd: process.execPath, args: [BIN, ...args], shell: false };
  if (BIN.endsWith(".jar")) return { cmd: javaExecutable(), args: ["-jar", BIN, ...args], shell: false };
  if (/\.(bat|cmd)$/i.test(BIN)) {
    const lib = join(dirname(dirname(BIN)), "lib");
    if (existsSync(lib)) {
      const sep = process.platform === "win32" ? "\\" : "/";
      return {
        cmd: javaExecutable(),
        args: ["--enable-native-access=ALL-UNNAMED", "-cp", `${lib}${sep}*`, "org.asamk.signal.Main", ...args],
        shell: false,
      };
    }
    return { cmd: BIN, args, shell: true };
  }
  return { cmd: BIN, args, shell: false };
}

export function createSignalCli({ onNotify, onExit } = {}) {
  let child = null;
  // Paragem pedida pela bridge (logout/shutdown): NÃO é uma queda — o
  // watchdog do servidor não deve relançar o processo. Um novo spawn
  // (ensureProc, ex.: login outra vez) repõe a flag.
  let intentionalStop = false;
  let seq = 0;
  let lastError = "";
  let account = ""; // número ou ACI da conta escolhida (multi-conta)
  let accountInfo = null;
  const pending = new Map(); // id -> {method, resolve, reject, timer, proc}

  function rejectAll(error, onlyProc = null) {
    for (const [id, entry] of Array.from(pending.entries())) {
      if (onlyProc && entry.proc !== onlyProc) continue;
      pending.delete(id);
      clearTimeout(entry.timer);
      entry.reject(error);
    }
  }

  /** Mata o processo (e a árvore no Windows) sem deixar pedidos pendentes.
   *  O handler de exit do processo antigo só rejeita pedidos dele próprio,
   *  para não derrubar pedidos já feitos ao processo novo. */
  function killProc(proc) {
    if (!proc) return;
    if (child === proc) child = null;
    if (proc.exitCode !== null || proc.signalCode) return;
    try { proc.stdin?.end(); } catch { /* noop */ }
    if (IS_WIN) {
      try {
        spawn("taskkill", ["/PID", String(proc.pid), "/T", "/F"], { stdio: "ignore" });
      } catch { /* noop */ }
    }
    try { proc.kill(); } catch { /* noop */ }
  }

  function handleLine(line) {
    const trimmed = line.trim();
    if (!trimmed) return;
    // Diagnóstico (SIGNAL_BRIDGE_DEBUG=1): mostra cada envelope que o
    // signal-cli emite — é assim que se vê se um recibo READ chegou mesmo.
    if (process.env.SIGNAL_BRIDGE_DEBUG) {
      console.error(`[signal][debug] receive ${trimmed.slice(0, 4000)}`);
    }
    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      return; // linhas não-JSON do signal-cli são ignoradas
    }
    if (msg.method === "receive" && onNotify) {
      onNotify(msg.params);
      return;
    }
    if (msg.id != null && pending.has(msg.id)) {
      const entry = pending.get(msg.id);
      pending.delete(msg.id);
      clearTimeout(entry.timer);
      if (msg.error) {
        const text = typeof msg.error === "string" ? msg.error : msg.error?.message ?? "erro do signal-cli";
        entry.reject(new Error(text));
      } else {
        entry.resolve(msg.result);
      }
    }
  }

  function ensureProc() {
    if (child && !child.killed) return child;
    intentionalStop = false;
    const { cmd, args, shell } = commandAndArgs(["jsonRpc"]);
    let exitNotified = false;
    const notifyExit = (info) => {
      if (exitNotified || intentionalStop || !onExit) return;
      exitNotified = true;
      try { onExit(info); } catch { /* o watchdog trata disto */ }
    };
    const proc = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"], shell });
    child = proc;
    let procBuffer = "";
    proc.stdout.setEncoding("utf8");
    proc.stdout.on("data", (chunk) => {
      procBuffer += chunk;
      let idx;
      while ((idx = procBuffer.indexOf("\n")) >= 0) {
        handleLine(procBuffer.slice(0, idx));
        procBuffer = procBuffer.slice(idx + 1);
      }
    });
    proc.stderr.setEncoding("utf8");
    proc.stderr.on("data", (c) => {
      if (child === proc) lastError = (lastError + c).slice(-2000);
    });
    proc.stdin?.on("error", () => { /* escrita após saída do processo: o exit trata disto */ });
    proc.on("error", (err) => {
      const hint =
        err.code === "ENOENT"
          ? `signal-cli não encontrado (${cmd}). Instala o signal-cli >= 0.14 e mete-o no PATH (ou define SIGNAL_CLI_BIN; ~/.strawberry-tools/signal-cli-*/bin também é sondado) — ver README desta bridge.`
          : `signal-cli falhou ao arrancar: ${err.message}`;
      if (child === proc) lastError = hint;
      if (child === proc) child = null;
      rejectAll(new Error(hint), proc);
      notifyExit(hint);
    });
    proc.on("exit", (code) => {
      if (child === proc) child = null;
      if (pending.size > 0) {
        const tail = lastError.trim().split("\n").pop() ?? "";
        rejectAll(new Error(`signal-cli terminou (código ${code})${tail ? ` — ${tail}` : ""}`), proc);
      }
      notifyExit(`signal-cli terminou (código ${code})`);
    });
    return proc;
  }

  function request(method, params = {}, { timeoutMs = REQUEST_TIMEOUT_MS, killOnTimeout = true } = {}) {
    const proc = ensureProc();
    // `lastError` acumula stderr entre pedidos; limpa-o quando não há mais
    // nenhum em voo para um timeout não citar uma mensagem antiga (ex.: o
    // aviso de lock de configuração de outro arranque).
    if (pending.size === 0) lastError = "";
    const id = ++seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!pending.delete(id)) return;
        const tail = lastError.trim().split("\n").pop();
        reject(new Error(`timeout do signal-cli em ${method}${tail ? ` — ${tail}` : ""}`));
        // Processo vivo mas bloqueado (ex.: à espera do lock do ficheiro de
        // configuração de outra instância): sem o matar, todos os send/edit
        // seguintes ficam presos até timeout. Matar aqui permite ao
        // ensureProc/watchdog relançar um processo saudável.
        if (killOnTimeout) killProc(proc);
      }, timeoutMs);
      pending.set(id, { method, resolve, reject, timer, proc });
      try {
        proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      } catch (err) {
        pending.delete(id);
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  function setAccount(info) {
    if (!info) return null;
    accountInfo = info;
    account = info.number ?? info.aci ?? info.uuid ?? "";
    return account || null;
  }

  async function listAccounts() {
    const result = await request("listAccounts", {});
    const list = Array.isArray(result) ? result : [];
    return list.filter((a) => a && typeof a === "object");
  }

  /** Escolhe a conta (SIGNAL_ACCOUNT se definido, senão a primeira). null = nenhuma ligada. */
  async function resolveAccount() {
    if (account) return account;
    const accounts = await listAccounts();
    if (accounts.length === 0) return null;
    const picked =
      (ACCOUNT_FILTER && accounts.find((a) => a.number === ACCOUNT_FILTER || a.aci === ACCOUNT_FILTER)) ||
      accounts[0];
    return setAccount(picked);
  }

  // Métodos de conta: no modo multi-conta o signal-cli exige params.account.
  async function accountRequest(method, params = {}) {
    const acc = account || (await resolveAccount());
    return request(method, { ...(acc ? { account: acc } : {}), ...params });
  }

  /** Primeiro passo do QR: devolve o URI de aprovisionamento (a mostrar como imagem). */
  async function startLink() {
    const result = await request("startLink", {});
    const uri =
      (typeof result === "string" ? result : null) ??
      result?.deviceLinkUri ??
      provisioningUriOf(JSON.stringify(result ?? ""));
    if (!uri) throw new Error("o signal-cli não devolveu um URI de ligação (startLink)");
    return uri;
  }

  /** Segundo passo: bloqueia até a pessoa ler o QR e aprovar no telemóvel. */
  async function finishLink(deviceLinkUri, deviceName = "Strawberry") {
    const result = await request(
      "finishLink",
      { deviceLinkUri, deviceName },
      { timeoutMs: FINISH_LINK_TIMEOUT_MS, killOnTimeout: false },
    );
    setAccount(result && typeof result === "object" ? result : null);
    return result;
  }

  return {
    get lastError() { return lastError; },
    get account() { return account || null; },
    get accountInfo() { return accountInfo; },
    isRunning: () => Boolean(child && !child.killed),
    listAccounts,
    resolveAccount,
    startLink,
    finishLink,
    listContacts: (params) => accountRequest("listContacts", params ?? {}),
    listGroups: () => accountRequest("listGroups"),
    sendSyncRequest: () => accountRequest("sendSyncRequest"),
    sendMessage: (params) => accountRequest("send", params),
    sendReaction: (params) => accountRequest("sendReaction", params),
    /**
     * Indicador "a escrever…" (método `sendTyping`). Contrato verificado no
     * jar 0.14.11 (SendTypingCommand, dests argparse `recipient`/`group-id`/
     * `stop` — mesma convenção do `send`): DM {recipient:[id]}, grupo
     * {groupId:id}, e `stop:true` para STOP_TYPING. Sem stop, o indicador
     * expira ao fim de 15s no destinatário.
     */
    sendTyping: (params) => accountRequest("sendTyping", params),
    /**
     * Recibo de leitura (método `sendReceipt`). Contrato verificado no jar
     * 0.14.11 (SendReceiptCommand): `recipient` ÚNICO (string — ao contrário
     * do sendTyping, não é lista), `--target-timestamp` lista de Longs (JSON
     * `targetTimestamp`), `--type` opcional `read|viewed` (default read).
     * NÃO há parâmetro de grupo: Manager.sendReadReceipt(Single, List<Long>)
     * envia o recibo ao AUTOR das mensagens — em grupo, uma chamada por autor.
     */
    sendReceipt: (params) => accountRequest("sendReceipt", params),
    /**
     * Editar uma mensagem própria: é o método `send` com `editTimestamp`
     * (ts da mensagem original) — assinatura verificada na fonte do
     * signal-cli (client/src/jsonrpc.rs, master): send tem o parâmetro
     * opcional `editTimestamp`.
     */
    editMessage: (params) => accountRequest("send", params),
    /**
     * Apagar remotamente uma mensagem própria: método `remoteDelete`
     * {targetTimestamp, recipients[], groupIds[], noteToSelf} (mesma fonte).
     */
    remoteDelete: (params) => accountRequest("remoteDelete", params),
    /**
     * Baixa os bytes de um anexo já descarregado. Contrato real do
     * signal-cli 0.14 (verificado no jar, GetAttachmentCommand):
     * método `getAttachment`, params `{id, recipient}` (DM: remetente)
     * ou `{id, groupId}` (grupo) — mutuamente exclusivos — e resposta
     * `JsonAttachmentData { data }` (base64 no campo `data`).
     * Fallbacks sensíveis: sem contexto, e nomes antigos — quem chama
     * trata falha como "só metadados".
     */
    async getAttachment(id, { recipient, groupId } = {}) {
      const extract = (r) =>
        r && typeof r === "object"
          ? (r.data ?? r.dataBase64 ?? r.base64 ?? null)
          : typeof r === "string"
            ? r
            : null;
      const context = groupId ? { groupId } : recipient ? { recipient } : {};
      const attempts = [
        ["getAttachment", { id, ...context }],
        ...(Object.keys(context).length ? [["getAttachment", { id }]] : []),
      ];
      let lastErr = null;
      for (const [method, params] of attempts) {
        try {
          const result = await accountRequest(method, params);
          const dataBase64 = extract(result);
          if (dataBase64) {
            return {
              ...(result && typeof result === "object" ? result : {}),
              dataBase64,
              data: dataBase64,
              contentType: result?.contentType ?? result?.mimeType ?? undefined,
            };
          }
          lastErr = new Error(`sem bytes na resposta de ${method}`);
        } catch (err) {
          lastErr = err;
        }
      }
      throw lastErr ?? new Error("getAttachment RPC indisponível");
    },
    /**
     * Nome do PERFIL de um contacto via `listContacts` detalhado
     * ({allRecipients:true, detailed:true} — trait 0.14.11; verificado
     * empiricamente: {recipients:[self]} devolve [] para a própria conta,
     * mas allRecipients inclui-a com profile.{givenName,familyName}).
     * Nota: `getUserStatus` NÃO serve — devolve só estado de registo
     * (number/uuid/isRegistered), sem campos de nome. Devolve null se
     * nada útil vier.
     */
    async getProfileNameFor(id) {
      const result = await accountRequest("listContacts", { allRecipients: true, detailed: true });
      const list = Array.isArray(result) ? result : [];
      const entry = list.find(
        (u) => u && typeof u === "object" && [u.number, u.uuid, u.aci].filter(Boolean).includes(id),
      );
      if (!entry) return null;
      const profileJoined = [entry.profile?.givenName, entry.profile?.familyName].filter(Boolean).join(" ");
      const flatJoined =
        [entry.profileGivenName, entry.profileFamilyName].filter(Boolean).join(" ") ||
        [entry.givenName, entry.familyName].filter(Boolean).join(" ");
      const name = profileJoined || entry.profileName || entry.name || entry.displayName || flatJoined || null;
      return name ? String(name) : null;
    },
    /**
     * Avatar via RPC (`getAvatar` {profile|contact|groupId} -> {data}).
     * Tenta profile-<id> antes de contact-<id> (a foto de perfil da pessoa,
     * não a da lista de contactos). Quem chama degrada para só-iniciais em
     * falha — nunca rebentar por causa de um avatar.
     */
    async getAvatar(id, { isGroup = false } = {}) {
      const extract = (r) =>
        r && typeof r === "object"
          ? (r.data ?? r.dataBase64 ?? r.base64 ?? null)
          : typeof r === "string"
            ? r
            : null;
      const attempts = isGroup
        ? [{ groupId: id }]
        : [{ profile: id }, { contact: id }];
      let lastErr = null;
      for (const params of attempts) {
        try {
          const result = await accountRequest("getAvatar", params);
          const dataBase64 = extract(result);
          if (dataBase64) {
            return {
              ...(result && typeof result === "object" ? result : {}),
              dataBase64,
              data: dataBase64,
              contentType: result?.contentType ?? result?.mimeType ?? undefined,
            };
          }
          lastErr = new Error("sem bytes na resposta de getAvatar");
        } catch (err) {
          lastErr = err;
        }
      }
      throw lastErr ?? new Error("getAvatar RPC indisponível");
    },
    request,
    stop() {
      intentionalStop = true;
      account = "";
      accountInfo = null;
      lastError = "";
      rejectAll(new Error("signal-cli terminado pela bridge"));
      const proc = child;
      if (proc) killProc(proc);
    },
  };
}
