// Strawberry — instalação automática das dependências do Signal.
//
// A bridge só precisa de `signal-cli >= 0.14` (modo jsonRpc) e de um Java 25.
// Em vez de empacotar ~300 MB de binários por plataforma dentro da extensão,
// o Connect pergunta ao utilizador e, só depois dessa autorização explícita,
// descarrega arquivos oficiais com versão e SHA-256 fixos para
// ~/.strawberry-tools (fora do PATH, sem administrador).
//
// Este módulo é partilhado pela bridge (HTTP e stdio): expõe um "manager" com
// status()/install()/cancel(). O servidor da bridge mete o SetupInfo em
// /auth/status (`setup`) enquanto faltarem dependências e liga install/cancel
// aos handlers setup.install/setup.cancel.
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  rmdirSync,
  statSync,
} from "node:fs";
import http from "node:http";
import https from "node:https";
import { dirname, join } from "node:path";
import {
  IS_WIN,
  JAVA_NAME,
  TOOLS_DIR,
  invalidateRuntimeCache,
  resolveJava,
  resolveSignalCli,
} from "./rpc.mjs";

export const SETUP_ARTIFACT_VERSION = {
  signalCli: "0.14.11",
  jre: "25.0.5.1+2",
};

const BASE_CATALOG = {
  signalCli: {
    id: "signal-cli",
    name: "signal-cli",
    version: SETUP_ARTIFACT_VERSION.signalCli,
    archive: "tar.gz",
    url: "https://github.com/AsamK/signal-cli/releases/download/v0.14.11/signal-cli-0.14.11.tar.gz",
    sha256: "8653c5eb2b6ca7ba7561a198142b5534b7aa082460e4080afa2968948d969c77",
    downloadBytes: 130_684_494,
    installBytes: 136_313_711,
    license: "GPL-3.0",
    licenseUrl: "https://github.com/AsamK/signal-cli/blob/master/LICENSE",
    dir: "signal-cli-0.14.11",
  },
  jre: {
    id: "jre",
    name: "Eclipse Temurin JRE",
    version: SETUP_ARTIFACT_VERSION.jre,
    installBytes: 188_142_724,
    license: "GPL-2.0+CE",
    licenseUrl: "https://adoptium.net/temurin/releases/",
    dir: "jre25-25.0.5.1+2",
    archives: {
      "win32-x64": {
        archive: "zip",
        url: "https://github.com/adoptium/temurin25-binaries/releases/download/jdk-25.0.5.1%2B2/OpenJDK25U-jre_x64_windows_hotspot_25.0.5.1_2.zip",
        sha256: "3260a1b9899f30ac80d737daafc053042c525249f52d066101fbf81d78d73f25",
        downloadBytes: 58_599_439,
      },
      "darwin-x64": {
        archive: "tar.gz",
        url: "https://github.com/adoptium/temurin25-binaries/releases/download/jdk-25.0.5.1%2B2/OpenJDK25U-jre_x64_mac_hotspot_25.0.5.1_2.tar.gz",
        sha256: "fac7e81bba96b45cfc3381dbc8bbca6ffd129e3e30aed70493245b61dde7d639",
        downloadBytes: 42_215_950,
      },
      "darwin-arm64": {
        archive: "tar.gz",
        url: "https://github.com/adoptium/temurin25-binaries/releases/download/jdk-25.0.5.1%2B2/OpenJDK25U-jre_aarch64_mac_hotspot_25.0.5.1_2.tar.gz",
        sha256: "70adbb3ce5cf924c8b60dd84272fdd5fba6d021014aa0c1f5cf66a198bd270c5",
        downloadBytes: 56_303_568,
      },
      "linux-x64": {
        archive: "tar.gz",
        url: "https://github.com/adoptium/temurin25-binaries/releases/download/jdk-25.0.5.1%2B2/OpenJDK25U-jre_x64_linux_hotspot_25.0.5.1_2.tar.gz",
        sha256: "2edef9e4f81ec5ee426d023336d4cfbd7b4644e99884e7a73a6a867b70b17acf",
        downloadBytes: 61_751_939,
      },
      "linux-arm64": {
        archive: "tar.gz",
        url: "https://github.com/adoptium/temurin25-binaries/releases/download/jdk-25.0.5.1%2B2/OpenJDK25U-jre_aarch64_linux_hotspot_25.0.5.1_2.tar.gz",
        sha256: "c6161dcfb365024fbfbcda265343d562d6f821c78dd8e7aeaeaf294893f6ff8b",
        downloadBytes: 60_526_698,
      },
    },
  },
};

export function supportedSetupPlatforms() {
  return Object.keys(BASE_CATALOG.jre.archives);
}

function loadCatalog() {
  const catalog = {
    signalCli: { ...BASE_CATALOG.signalCli },
    jre: { ...BASE_CATALOG.jre, archives: { ...BASE_CATALOG.jre.archives } },
  };
  // Override só para testes de integração (servidor local com arquivos falsos).
  const overridePath = process.env.SIGNAL_SETUP_CATALOG;
  if (overridePath) {
    try {
      const override = JSON.parse(readFileSync(overridePath, "utf8"));
      if (override.signalCli) catalog.signalCli = { ...catalog.signalCli, ...override.signalCli };
      if (override.jre) {
        const { archives: _ignored, ...rest } = override.jre;
        catalog.jre = { ...catalog.jre, ...rest };
      }
      if (override.jreArchives) {
        catalog.jre.archives = { ...catalog.jre.archives, ...override.jreArchives };
      }
    } catch (err) {
      console.error(`[signal][setup] catálogo de teste inválido: ${err?.message ?? err}`);
    }
  }
  return catalog;
}

class CancelledError extends Error {
  constructor() {
    super("instalação cancelada");
    this.name = "CancelledError";
  }
}

function platformKey() {
  return `${process.platform}-${process.arch}`;
}

function signalCliArtifact(catalog) {
  const c = catalog.signalCli;
  return {
    id: c.id,
    kind: c.id,
    name: c.name,
    version: c.version,
    sourceUrl: c.url,
    downloadBytes: c.downloadBytes,
    installBytes: c.installBytes,
    license: c.license,
    licenseUrl: c.licenseUrl,
    destination: join(TOOLS_DIR, `${c.dir}`),
    dir: c.dir,
    archive: c.archive,
    sha256: c.sha256,
  };
}

function jreArtifact(catalog, blockers) {
  const c = catalog.jre;
  const key = platformKey();
  const arch = c.archives[key];
  if (!arch) {
    blockers.push(
      `O Java (JRE) 25 não tem download automático para ${process.platform}/${process.arch}. ` +
        "Instala o Java 25 manualmente (ou define JAVA_HOME) e volta a tentar.",
    );
    return null;
  }
  const sha256 = String(arch.sha256 ?? "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sha256)) {
    blockers.push(`O catálogo do JRE 25 para ${key} não tem um SHA-256 válido.`);
    return null;
  }
  return {
    id: c.id,
    kind: "jre",
    name: c.name,
    version: c.version,
    sourceUrl: arch.url,
    downloadBytes: arch.downloadBytes,
    installBytes: c.installBytes,
    license: c.license,
    licenseUrl: c.licenseUrl,
    destination: join(TOOLS_DIR, `${c.dir}`),
    dir: c.dir,
    archive: arch.archive,
    sha256,
  };
}

function publicArtifact(artifact) {
  return {
    id: artifact.id,
    name: artifact.name,
    version: artifact.version,
    sourceUrl: artifact.sourceUrl,
    downloadBytes: artifact.downloadBytes,
    installBytes: artifact.installBytes,
    license: artifact.license,
    licenseUrl: artifact.licenseUrl,
    destination: artifact.destination,
  };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/**
 * Sonda o sistema sem instalar nada. Devolve os arquivos que faltam (internos,
 * com URL/SHA) e eventuais bloqueios que impedem a instalação automática.
 */
function preflight(catalog) {
  const cli = resolveSignalCli();
  if (cli.source === "env" && cli.broken) {
    return {
      missing: [],
      blockers: [
        `SIGNAL_CLI_BIN aponta para "${cli.bin}", que não existe. ` +
          "Corrige essa variável de ambiente (ou remove-a) e volta a tentar.",
      ],
    };
  }
  // Fixture .mjs dos testes: não precisa de signal-cli nem de Java.
  if (cli.ok && /\.mjs$/i.test(cli.bin)) return { missing: [], blockers: [] };

  const missing = [];
  const blockers = [];
  if (!cli.ok) {
    const artifact = signalCliArtifact(catalog);
    const sha256 = String(artifact.sha256 ?? "").toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(sha256)) {
      blockers.push("O catálogo do signal-cli não tem um SHA-256 válido.");
    } else {
      artifact.sha256 = sha256;
      missing.push(artifact);
    }
  }
  const java = resolveJava();
  if (!java.ok) {
    const artifact = jreArtifact(catalog, blockers);
    if (artifact) missing.push(artifact);
  }
  return { missing, blockers };
}

function runCommand(command, args, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new CancelledError());
      return;
    }
    let child;
    try {
      child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    } catch (err) {
      reject(err);
      return;
    }
    let stdout = "";
    let stderr = "";
    let settled = false;
    const onAbort = () => {
      try {
        child.kill();
      } catch {
        /* já terminou */
      }
    };
    signal.addEventListener("abort", onAbort, { once: true });
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      fn(value);
    };
    child.stdout?.on("data", (chunk) => {
      stdout += chunk;
      if (stdout.length > 1_000_000) stdout = stdout.slice(-1_000_000);
    });
    child.stderr?.on("data", (chunk) => {
      stderr += chunk;
      if (stderr.length > 16_000) stderr = stderr.slice(-16_000);
    });
    child.on("error", (err) => {
      if (signal.aborted) finish(reject, new CancelledError());
      else finish(reject, new Error(`Não foi possível executar ${command}: ${err.message}`));
    });
    child.on("close", (code) => {
      if (signal.aborted) return finish(reject, new CancelledError());
      if (code === 0) return finish(resolve, { stdout, stderr });
      const tail = stderr.trim().slice(-400);
      finish(
        reject,
        new Error(`"${command} ${args[0] ?? ""}" falhou (código ${code})${tail ? `: ${tail}` : ""}`),
      );
    });
  });
}

function downloadUrl(url, destination, artifact, handle, redirects) {
  const signal = handle.abort.signal;
  const artifactName = artifact.name;
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      reject(new Error(`URL de download inválida: ${url}`));
      return;
    }
    const mod = parsed.protocol === "https:" ? https : parsed.protocol === "http:" ? http : null;
    if (!mod) {
      reject(new Error(`Protocolo não suportado para o download de ${artifactName}.`));
      return;
    }
    if (signal.aborted) {
      reject(new CancelledError());
      return;
    }

    let req = null;
    let out = null;
    let settled = false;
    const cleanup = () => signal.removeEventListener("abort", onAbort);
    const succeed = (value) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        out?.destroy();
      } catch {
        /* noop */
      }
      try {
        req?.destroy();
      } catch {
        /* noop */
      }
      reject(err);
    };
    function onAbort() {
      fail(new CancelledError());
    }
    signal.addEventListener("abort", onAbort, { once: true });

    try {
      req = mod.get(
        parsed,
        {
          headers: {
            "User-Agent": "Strawberry-SignalSetup/1.0",
            Accept: "application/octet-stream, */*",
          },
        },
        (res) => {
          const status = res.statusCode ?? 0;
          const location = res.headers.location;
          if ([301, 302, 303, 307, 308].includes(status) && location) {
            res.resume();
            if (redirects >= 5) {
              fail(new Error(`Demasiados redirecionamentos ao descarregar ${artifactName}.`));
              return;
            }
            let next;
            try {
              next = new URL(location, parsed).toString();
            } catch {
              fail(new Error(`Redirecionamento inválido ao descarregar ${artifactName}.`));
              return;
            }
            downloadUrl(next, destination, artifact, handle, redirects + 1).then(succeed, fail);
            return;
          }
          if (status !== 200) {
            res.resume();
            fail(new Error(`O download de ${artifactName} falhou (HTTP ${status} em ${parsed.hostname}).`));
            return;
          }

          const headerTotal = Number(res.headers["content-length"]);
          const total =
            Number.isFinite(headerTotal) && headerTotal > 0
              ? headerTotal
              : Number.isFinite(artifact.downloadBytes)
                ? artifact.downloadBytes
                : undefined;
          const hash = createHash("sha256");
          let downloaded = 0;

          out = createWriteStream(destination);
          out.on("error", (err) => {
            fail(new Error(`Não foi possível escrever ${artifactName}: ${err.message}`));
          });
          res.on("error", (err) => {
            fail(
              signal.aborted
                ? new CancelledError()
                : new Error(`Falha de rede ao descarregar ${artifactName}: ${err.message}`),
            );
          });
          res.on("data", (chunk) => {
            downloaded += chunk.length;
            hash.update(chunk);
            if (handle.info.progress) {
              handle.info.progress = {
                artifactId: artifact.id,
                phase: "downloading",
                downloadedBytes: downloaded,
                totalBytes: total,
                percent: total ? Math.min(100, Math.round((downloaded / total) * 1000) / 10) : undefined,
              };
            }
          });
          res.pipe(out);
          out.on("finish", () => {
            if (settled) return;
            succeed({ bytes: downloaded, sha256: hash.digest("hex") });
          });
        },
      );
    } catch (err) {
      fail(err);
      return;
    }
    req.on("error", (err) => {
      fail(
        signal.aborted || err?.name === "AbortError"
          ? new CancelledError()
          : new Error(`Falha de rede ao descarregar ${artifactName}: ${err.message}`),
      );
    });
  });
}

function validateArchiveEntries(listing, artifact) {
  const entries = listing
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (entries.length === 0) throw new Error(`O arquivo de ${artifact.name} está vazio.`);
  if (entries.length > 60_000) {
    throw new Error(`O arquivo de ${artifact.name} tem demasiadas entradas.`);
  }
  for (const raw of entries) {
    const entry = raw.replace(/^\.\//, "");
    if (!entry || entry === ".") continue;
    if (entry.startsWith("/") || entry.startsWith("\\") || /^[A-Za-z]:/.test(entry)) {
      throw new Error(`O arquivo de ${artifact.name} contém um caminho absoluto (${raw}).`);
    }
    if (entry.split(/[\\/]+/).includes("..")) {
      throw new Error(`O arquivo de ${artifact.name} contém um caminho inseguro (${raw}).`);
    }
  }
}

async function extractArtifact(artifact, archivePath, tmpDir, handle) {
  const signal = handle.abort.signal;
  const stagingDir = join(tmpDir, `extract-${artifact.id}`);
  mkdirSync(stagingDir, { recursive: true });

  let listed;
  try {
    listed = await runCommand("tar", ["-tf", archivePath], signal);
  } catch (err) {
    if (err instanceof CancelledError) throw err;
    throw new Error(`Não foi possível inspecionar o arquivo de ${artifact.name}: ${err.message}`);
  }
  validateArchiveEntries(listed.stdout, artifact);

  if (artifact.archive === "zip") {
    try {
      await runCommand("tar", ["-xf", archivePath, "-C", stagingDir], signal);
    } catch (err) {
      if (err instanceof CancelledError || signal.aborted) throw new CancelledError();
      // bsdtar costuma existir no Windows 10/11; fallback para PowerShell/unzip.
      if (IS_WIN) {
        const quote = (p) => `'${p.replace(/'/g, "''")}'`;
        await runCommand(
          "powershell.exe",
          [
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            `Expand-Archive -LiteralPath ${quote(archivePath)} -DestinationPath ${quote(stagingDir)} -Force`,
          ],
          signal,
        );
      } else {
        await runCommand("unzip", ["-q", "-o", archivePath, "-d", stagingDir], signal);
      }
    }
  } else {
    await runCommand("tar", ["-xzf", archivePath, "-C", stagingDir], signal);
  }
  if (signal.aborted) throw new CancelledError();

  const top = readdirSync(stagingDir, { withFileTypes: true });
  let root = stagingDir;
  const meaningful = top.filter((entry) => entry.name !== ".DS_Store");
  if (meaningful.length === 1 && meaningful[0].isDirectory()) {
    root = join(stagingDir, meaningful[0].name);
  }

  if (artifact.kind === "signal-cli") {
    const binDir = join(root, "bin");
    if (!existsSync(binDir) || !statSync(binDir).isDirectory()) {
      throw new Error(`O arquivo de ${artifact.name} não tem a pasta bin/ esperada.`);
    }
  } else {
    if (!existsSync(join(root, "bin", JAVA_NAME))) {
      throw new Error(`O arquivo de ${artifact.name} não tem bin/${JAVA_NAME}.`);
    }
  }

  const destination = artifact.destination;
  if (dirname(destination) !== TOOLS_DIR) {
    throw new Error(`Destino de instalação inválido para ${artifact.name}.`);
  }
  mkdirSync(TOOLS_DIR, { recursive: true });
  if (existsSync(destination)) {
    rmSync(destination, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
  renameSync(root, destination);
}

function cleanupDir(path) {
  try {
    rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch {
    /* melhor esforço: o próximo install limpa/ignora */
  }
}

export function createSetupManager() {
  const catalog = loadCatalog();
  let active = null;
  let lastFailure = null;

  function blockerInfo(detail) {
    return { status: "error", detail, canInstall: false, artifacts: [] };
  }

  function status() {
    if (active) return clone(active.info);
    const pf = preflight(catalog);
    if (pf.missing.length === 0 && pf.blockers.length === 0) {
      lastFailure = null;
      return null;
    }
    if (pf.blockers.length) return blockerInfo(pf.blockers.join(" "));
    if (lastFailure) {
      const nowIds = pf.missing.map((a) => a.id).sort().join(",");
      const failIds = lastFailure.artifacts.map((a) => a.id).sort().join(",");
      if (nowIds === failIds) {
        return {
          status: "error",
          detail: lastFailure.detail,
          canInstall: true,
          artifacts: clone(lastFailure.artifacts),
        };
      }
      lastFailure = null;
    }
    return { status: "needed", canInstall: true, artifacts: pf.missing.map(publicArtifact) };
  }

  function install() {
    if (active) return clone(active.info);
    const pf = preflight(catalog);
    if (pf.missing.length === 0 && pf.blockers.length === 0) {
      lastFailure = null;
      return null;
    }
    if (pf.blockers.length) {
      lastFailure = null;
      return blockerInfo(pf.blockers.join(" "));
    }
    lastFailure = null;
    const artifacts = pf.missing;
    const first = artifacts[0];
    const handle = {
      cancelled: false,
      abort: new AbortController(),
      info: {
        status: "downloading",
        canInstall: true,
        artifacts: artifacts.map(publicArtifact),
        progress: {
          artifactId: first.id,
          phase: "downloading",
          downloadedBytes: 0,
          totalBytes: first.downloadBytes,
          percent: 0,
        },
      },
    };
    active = handle;

    const nonce = `${process.pid}-${Date.now().toString(36)}-${randomBytes(4).toString("hex")}`;
    const tmpBase = join(TOOLS_DIR, ".tmp");
    const tmpDir = join(tmpBase, `setup-${nonce}`);
    // Restos de uma instalação interrompida (app fechada/processo morto) não
    // podem acumular-se em .tmp; a instalação é sequencial e exclusiva.
    try {
      for (const entry of readdirSync(tmpBase)) {
        if (entry.startsWith("setup-")) cleanupDir(join(tmpBase, entry));
      }
    } catch {
      /* .tmp ainda não existe */
    }

    handle.promise = (async () => {
      let failure = null;
      try {
        mkdirSync(tmpDir, { recursive: true });
        for (const artifact of artifacts) {
          if (handle.cancelled || handle.abort.signal.aborted) throw new CancelledError();
          const archivePath = join(
            tmpDir,
            `${artifact.id}-${randomBytes(3).toString("hex")}.${artifact.archive === "zip" ? "zip" : "tar.gz"}`,
          );
          handle.info.status = "downloading";
          handle.info.progress = {
            artifactId: artifact.id,
            phase: "downloading",
            downloadedBytes: 0,
            totalBytes: artifact.downloadBytes,
            percent: 0,
          };
          const downloaded = await downloadUrl(artifact.sourceUrl, archivePath, artifact, handle, 0);
          if (handle.cancelled || handle.abort.signal.aborted) throw new CancelledError();
          if (downloaded.sha256.toLowerCase() !== artifact.sha256) {
            throw new Error(
              `O SHA-256 de ${artifact.name} ${artifact.version} não coincide com o esperado. ` +
                "O arquivo foi rejeitado e nada foi instalado.",
            );
          }
          handle.info.status = "extracting";
          handle.info.progress = {
            artifactId: artifact.id,
            phase: "extracting",
            downloadedBytes: downloaded.bytes,
            totalBytes: artifact.downloadBytes ?? downloaded.bytes,
          };
          await extractArtifact(artifact, archivePath, tmpDir, handle);
          try {
            rmSync(archivePath, { force: true });
          } catch {
            /* fica para a limpeza final */
          }
        }
        invalidateRuntimeCache();
      } catch (err) {
        if (!handle.cancelled && !(err instanceof CancelledError)) {
          failure = err?.message || String(err);
        }
      } finally {
        cleanupDir(tmpDir);
        try {
          rmdirSync(tmpBase);
        } catch {
          /* .tmp pode não existir ou ter restos de outro processo */
        }
        if (active === handle) active = null;
        if (handle.cancelled) {
          lastFailure = null;
        } else if (failure) {
          lastFailure = { detail: failure, artifacts: artifacts.map(publicArtifact) };
        } else {
          const after = preflight(catalog);
          if (after.blockers.length || after.missing.length) {
            lastFailure = {
              detail:
                "A instalação terminou mas os requisitos continuam em falta. " +
                "Verifica a pasta ~/.strawberry-tools ou tenta novamente.",
              artifacts: artifacts.map(publicArtifact),
            };
          } else {
            lastFailure = null;
          }
        }
      }
    })();

    return clone(handle.info);
  }

  async function cancel() {
    const handle = active;
    if (handle) {
      handle.cancelled = true;
      handle.abort.abort();
      await handle.promise;
    }
    lastFailure = null;
    return status();
  }

  return { status, install, cancel };
}
