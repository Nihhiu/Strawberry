// Testes da validação de entrypoint na instalação de pacotes: allowlist
// server.mjs/server/server.exe (script Node ou binário sidecar).
// Corre com: node src/lib/extensions/install.test.mjs   (Node >= 23 corre o .ts direto)
// Em Node (sem Tauri) um pacote válido passa entrypoint/no-server e falha
// depois com "desktop-only" — é assim que se distingue "aceite" de "recusado".
import assert from "node:assert/strict";
import { installExtensionPackage, ExtensionInstallError } from "./install.ts";
import {
  INSTAGRAM_EXTENSION_ID,
  NATIVE_ANDROID_PROVIDERS,
  androidNativeInstall,
  androidSidecarBlocked,
  isNativeAndroidProvider,
  nativeAndroidLocalBridgeDir,
  nativeAndroidProvider,
} from "./nativeProviders.ts";

let n = 0;
function ok(cond, label) {
  assert.ok(cond, label);
  n++;
  console.log(`ok ${n} - ${label}`);
}

// ---------- zip mínimo (stored), igual ao de catalog.test.mjs ----------
function crc32(data) {
  let crc = 0xffffffff;
  for (const b of data) {
    crc ^= b;
    for (let k = 0; k < 8; k++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZip(entries) {
  const chunks = [];
  const central = [];
  let offset = 0;
  const push = (buf) => { chunks.push(buf); offset += buf.byteLength; };
  for (const e of entries) {
    const nameB = new TextEncoder().encode(e.name);
    const crc = crc32(e.raw);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(8, e.method, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, e.comp.byteLength, true);
    local.setUint32(22, e.raw.byteLength, true);
    local.setUint16(26, nameB.byteLength, true);
    const localOffset = offset;
    push(new Uint8Array(local.buffer));
    push(nameB);
    push(e.comp);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, e.method, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, e.comp.byteLength, true);
    cd.setUint32(24, e.raw.byteLength, true);
    cd.setUint16(28, nameB.byteLength, true);
    cd.setUint32(42, localOffset, true);
    central.push(new Uint8Array(cd.buffer), nameB);
  }
  const cdOffset = offset;
  let cdSize = 0;
  for (const c of central) { chunks.push(c); cdSize += c.byteLength; }
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true);
  eocd.setUint16(8, entries.length, true);
  eocd.setUint16(10, entries.length, true);
  eocd.setUint32(12, cdSize, true);
  eocd.setUint32(16, cdOffset, true);
  chunks.push(new Uint8Array(eocd.buffer));
  const out = new Uint8Array(offset + cdSize + 22);
  let p = 0;
  for (const c of chunks) { out.set(c, p); p += c.byteLength; }
  return out;
}

const enc = (s) => new TextEncoder().encode(s);
const stored = (name, text) => ({ name, method: 0, raw: enc(text), comp: enc(text) });

const baseManifest = {
  id: "com.exemplo.local",
  name: "Local",
  version: "1.0.0",
  platform: { name: "Local", color: "#123456" },
  capabilities: ["sendText"],
  auth: { type: "none", fields: [] },
  permissions: ["network:127.0.0.1"],
};
const sidecar = (entrypoint) => ({ ...baseManifest, transport: "sidecar", entrypoint });
const bridge = { ...baseManifest, transport: "bridge", endpoint: "http://127.0.0.1:9999" };

/** Código do ExtensionInstallError ao tentar instalar; "ok" se não lançar. */
async function installCode(manifest, files) {
  const zip = buildZip([
    stored("manifest.json", JSON.stringify(manifest)),
    ...files.map((f) => stored(f, "conteúdo")),
  ]);
  const bytes = zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength);
  try {
    await installExtensionPackage(bytes, { install: () => {} });
    return "ok";
  } catch (err) {
    return err instanceof ExtensionInstallError ? err.code : `outro:${err.message}`;
  }
}

// ---------- entrypoints aceites (passam para "desktop-only" em Node) ----------
ok((await installCode(sidecar("server.mjs"), ["server.mjs"])) === "desktop-only", "entrypoint server.mjs + ficheiro → aceite");
ok((await installCode(sidecar("server"), ["server"])) === "desktop-only", "entrypoint server (binário unix) + ficheiro → aceite");
ok((await installCode(sidecar("server.exe"), ["server.exe"])) === "desktop-only", "entrypoint server.exe (binário Windows) + ficheiro → aceite");
ok((await installCode(sidecar("server"), ["server.mjs"])) === "desktop-only", "entrypoint declarado server mas só server.mjs na raiz → aceite na instalação (host decide no arranque)");
ok((await installCode(bridge, ["server"])) === "desktop-only", "sem entrypoint declarado + binário server na raiz → aceite");

// ---------- entrypoints recusados ----------
ok((await installCode(sidecar("run.sh"), ["server.mjs"])) === "entrypoint", "entrypoint fora da allowlist → entrypoint");
ok((await installCode(sidecar("sub/server.mjs"), ["sub/server.mjs"])) === "entrypoint", "entrypoint com separador de pasta → entrypoint");
ok((await installCode(sidecar("../server"), ["server"])) === "entrypoint", "entrypoint com .. → entrypoint");

// ---------- sem nenhum entrypoint na raiz do pacote ----------
ok((await installCode(bridge, [])) === "no-server", "pacote sem server.mjs/server/server.exe na raiz → no-server");
ok((await installCode(sidecar("server"), ["lib/util.mjs"])) === "no-server", "só ficheiros em subpastas → no-server");

// ---------- guards Android por-id (nativeProviders: só IG na Wave 0) ----------
{
  const igSidecar = { id: INSTAGRAM_EXTENSION_ID, transport: "sidecar" };
  const whatsappSidecar = { id: "com.strawberry.whatsapp", transport: "sidecar" };
  const otherSidecar = { id: "com.example.sidecar", transport: "sidecar" };

  ok(INSTAGRAM_EXTENSION_ID === "com.strawberry.instagram", "id nativo da Wave 0 é com.strawberry.instagram");
  ok(
    Object.keys(NATIVE_ANDROID_PROVIDERS).length === 1 &&
      nativeAndroidProvider(INSTAGRAM_EXTENSION_ID)?.hostVariant === "NativeInstagram",
    "registry tem só IG, espelhando BridgeProc::NativeInstagram (PLAN §4.4)",
  );
  ok(
    isNativeAndroidProvider(INSTAGRAM_EXTENSION_ID) &&
      !isNativeAndroidProvider(otherSidecar.id) &&
      !isNativeAndroidProvider(whatsappSidecar.id),
    "isNativeAndroidProvider: IG sim; sidecar genérico e WhatsApp não",
  );

  // Id nativo passa no Android (instala sem pacote, via host).
  ok(!androidSidecarBlocked(igSidecar, true) && androidNativeInstall(igSidecar, true), "Android + IG sidecar → passa (caminho nativo, sem download/extract)");
  ok(
    nativeAndroidLocalBridgeDir(INSTAGRAM_EXTENSION_ID) === ".strawberry-extensions/com.strawberry.instagram",
    "localBridgeDir sintético do nativo = .strawberry-extensions/<id> (stdio via host)",
  );

  // Id sidecar não-nativo continua bloqueado no Android (comportamento atual intacto).
  ok(androidSidecarBlocked(whatsappSidecar, true) && !androidNativeInstall(whatsappSidecar, true), "Android + WhatsApp sidecar → continua bloqueado");
  ok(androidSidecarBlocked(otherSidecar, true) && !androidNativeInstall(otherSidecar, true), "Android + sidecar genérico → continua bloqueado");
  ok(nativeAndroidLocalBridgeDir(whatsappSidecar.id) === undefined, "sem provider nativo → sem localBridgeDir sintético");

  // Fora do Android, nada muda: sidecar instala do desktop como hoje.
  ok(!androidSidecarBlocked(whatsappSidecar, false) && !androidNativeInstall(igSidecar, false), "desktop: sidecar não-nativo passa e IG não usa caminho nativo Android");
  ok(!androidSidecarBlocked(igSidecar, false), "desktop: IG sidecar passa pelo pacote normal");

  // Bridges remotas nunca são bloqueadas nem viram "nativas".
  const remote = { id: "com.exemplo.remoto", transport: "bridge" };
  ok(!androidSidecarBlocked(remote, true) && !androidNativeInstall(remote, true), "Android + bridge remota → passa, sem caminho nativo");
  ok(!androidNativeInstall({ id: INSTAGRAM_EXTENSION_ID, transport: "bridge" }, true), "id nativo com transport bridge não entra no caminho nativo sidecar");
}

console.log(`\nInstall entrypoint: TODOS OS TESTES PASSARAM (${n} asserts)`);
