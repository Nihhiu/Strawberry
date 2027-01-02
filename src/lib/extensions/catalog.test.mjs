// Testes do catálogo + pacotes zip (M4): parsing puro, sem rede real.
// Corre com: node src/lib/extensions/catalog.test.mjs   (Node >= 23 corre o .ts direto)
import assert from "node:assert/strict";
import {
  parseCatalog,
  fetchCatalog,
  findCatalogUpdates,
  compareVersions,
  isNewerVersion,
  normalizeSha256,
  sha256Hex,
  selectCatalogPackage,
  normalizeHostTarget,
  OFFICIAL_CATALOG_URL,
} from "./catalog.ts";
import { parseZip, normalizeExtensionPackage, ZipPackageError } from "./zip.ts";

let n = 0;
function ok(cond, label) {
  assert.ok(cond, label);
  n++;
  console.log(`ok ${n} - ${label}`);
}

const bridgeManifest = {
  id: "com.exemplo.eco",
  name: "Eco",
  version: "1.0.0",
  platform: { name: "Eco", color: "#123456" },
  transport: "bridge",
  endpoint: "http://127.0.0.1:9999",
  capabilities: ["sendText"],
  auth: { type: "none", fields: [] },
  permissions: ["network:127.0.0.1"],
};
const sidecarManifest = {
  ...bridgeManifest,
  id: "com.exemplo.local",
  name: "Local",
  transport: "sidecar",
  entrypoint: "server.mjs",
  endpoint: undefined,
};

// ---------- parseCatalog ----------
{
  const r = parseCatalog([bridgeManifest], "https://cat.exemplo/");
  ok(r.entries.length === 1 && r.entries[0].kind === "remote" && r.errors.length === 0, "array de manifestos: bridge+endpoint → remote");
}
{
  const r = parseCatalog({ extensions: [{ ...bridgeManifest, id: "com.exemplo.x", capabilities: ["inventada"] }, bridgeManifest] }, "https://cat.exemplo/");
  ok(r.entries.length === 1 && r.errors.length === 1, "manifesto inválido (capability inventada) é saltado com erro registado");
}
{
  const r = parseCatalog([{ manifest: sidecarManifest, packageUrl: "pacotes/local.zip" }], "https://cat.exemplo/cat.json");
  const e = r.entries[0];
  ok(e.kind === "package" && e.packageUrl === "https://cat.exemplo/pacotes/local.zip", "sidecar + packageUrl relativo → package (URL resolvida)");
}
{
  const r = parseCatalog([sidecarManifest], "https://cat.exemplo/");
  ok(r.entries[0].kind === "unavailable" && r.entries[0].unavailableReason === "requer-pacote", "sidecar sem pacote → unavailable/requer-pacote (honesto)");
}
{
  const { endpoint, ...semEndpoint } = bridgeManifest;
  const r = parseCatalog([semEndpoint], "https://cat.exemplo/");
  ok(r.entries[0].kind === "unavailable" && r.entries[0].unavailableReason === "sem-endpoint", "bridge sem endpoint → unavailable/sem-endpoint");
}
{
  const r = parseCatalog([bridgeManifest, { ...bridgeManifest, name: "Eco v2" }], "https://cat.exemplo/");
  ok(r.entries.length === 1 && r.entries[0].manifest.name === "Eco v2", "ids duplicados: a última entrada ganha");
}
{
  const r = parseCatalog(42, "https://cat.exemplo/");
  ok(r.entries.length === 0 && r.errors.length === 1, "formato desconhecido → erro, zero entradas");
}
{
  const r = parseCatalog([{ manifest: "manifestos/eco.json" }], "https://cat.exemplo/cat.json");
  ok(r.entries[0].manifestUrl === "https://cat.exemplo/manifestos/eco.json" && !r.entries[0].manifest, "manifest por URL fica por resolver no parse síncrono");
}
{
  const sha = "A".repeat(64);
  const r = parseCatalog(
    [{ manifest: sidecarManifest, packageUrl: "p.zip", packageSha256: `sha256:${sha}` }],
    "https://cat.exemplo/catalog.json",
  );
  ok(r.entries[0].packageSha256 === "a".repeat(64), "packageSha256 é normalizado (prefixo/minúsculas)");
  const bad = parseCatalog(
    [{ manifest: sidecarManifest, packageUrl: "p.zip", packageSha256: "não-é-hash" }],
    "https://cat.exemplo/catalog.json",
  );
  ok(bad.entries.length === 0 && bad.errors.length === 1, "packageSha256 inválido rejeita a entrada");
  ok(normalizeSha256(`sha256:${sha}`) === "a".repeat(64), "normalizeSha256 aceita prefixo e maiúsculas");
}
{
  ok(compareVersions("0.2.0", "0.1.0") > 0, "compareVersions: 0.2.0 > 0.1.0");
  ok(compareVersions("v1.10.0", "1.2.0") > 0, "compareVersions: comparação numérica (10 > 2)");
  ok(compareVersions("1.0.0", "1.0.0") === 0, "compareVersions: iguais");
  ok(compareVersions("1.0.0-beta.1", "1.0.0") < 0, "compareVersions: pré-lançamento < estável");
  ok(isNewerVersion("0.2.0", "0.1.0") && !isNewerVersion("0.1.0", "0.1.0"), "isNewerVersion só aceita versões mais recentes");
}
{
  const entries = parseCatalog(
    [
      { manifest: { ...bridgeManifest, version: "1.2.0" } },
      { manifest: { ...sidecarManifest, version: "2.0.0" }, packageUrl: "p.zip" },
    ],
    "https://cat.exemplo/catalog.json",
  ).entries;
  const updates = findCatalogUpdates(entries, [
    { manifest: { id: "com.exemplo.eco", version: "1.1.0" } },
    { manifest: { id: "com.exemplo.local", version: "2.0.0" } },
  ]);
  ok(updates.size === 1 && updates.get("com.exemplo.eco")?.manifest?.version === "1.2.0", "findCatalogUpdates devolve só versões mais recentes");
  ok(OFFICIAL_CATALOG_URL.includes("Nihhiu/strawberry-extensions"), "catálogo oficial aponta para o repo público");
}
{
  const digest = await sha256Hex(new TextEncoder().encode("abc"));
  ok(
    digest === "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    "sha256Hex('abc') coincide com o vetor conhecido",
  );
}

// ---------- packages por plataforma ----------
{
  const sha = "B".repeat(64);
  const r = parseCatalog(
    [{
      manifest: sidecarManifest,
      packages: {
        "windows-x64": { url: "p/win.zip", sha256: `sha256:${sha}` },
        "macos-arm64": { packageUrl: "https://cdn.exemplo/mac.zip", packageSha256: sha },
      },
    }],
    "https://cat.exemplo/catalog.json",
  );
  const e = r.entries[0];
  ok(e.kind === "package" && r.errors.length === 0, "packages por plataforma → package");
  ok(
    e.packages?.["windows-x64"]?.url === "https://cat.exemplo/p/win.zip" &&
      e.packages?.["windows-x64"]?.sha256 === "b".repeat(64) &&
      e.packages?.["macos-arm64"]?.url === "https://cdn.exemplo/mac.zip",
    "packages: URLs relativas resolvidas e sha256 normalizado",
  );
  ok(selectCatalogPackage(e, "windows-x64")?.url === "https://cat.exemplo/p/win.zip", "selectCatalogPackage escolhe o alvo certo");
  ok(selectCatalogPackage(e, "linux-x64") === undefined, "selectCatalogPackage não escolhe pacote de outra plataforma");
  ok(selectCatalogPackage(e, undefined) === undefined, "selectCatalogPackage sem alvo não adivinha");
  ok(
    selectCatalogPackage({ packageUrl: "https://x/legacy.zip", packageSha256: sha }, "linux-x64")?.url === "https://x/legacy.zip",
    "entrada antiga packageUrl continua válida em qualquer plataforma",
  );
  const badTarget = parseCatalog(
    [{ manifest: sidecarManifest, packages: { "plan9-x64": { url: "p.zip" } } }],
    "https://cat.exemplo/catalog.json",
  );
  ok(badTarget.entries.length === 0 && badTarget.errors.length === 1, "plataforma desconhecida em packages rejeita a entrada");
  const badSha = parseCatalog(
    [{ manifest: sidecarManifest, packages: { "windows-x64": { url: "p.zip", sha256: "não-é-hash" } } }],
    "https://cat.exemplo/catalog.json",
  );
  ok(badSha.entries.length === 0 && badSha.errors.length === 1, "sha256 inválido dentro de packages rejeita a entrada");
  ok(normalizeHostTarget("Windows_X64") === "windows-x64" && normalizeHostTarget("beos") === undefined, "normalizeHostTarget normaliza e rejeita");
  ok(
    normalizeHostTarget("android-arm64") === "android-arm64" &&
      normalizeHostTarget("Android_ARM64") === "android-arm64",
    "normalizeHostTarget aceita android-arm64 (alvo do host_target Rust na APK)",
  );
  const androidPkg = parseCatalog(
    [{ manifest: sidecarManifest, packages: { "android-arm64": { url: "p/android.zip" } } }],
    "https://cat.exemplo/catalog.json",
  );
  ok(
    androidPkg.entries.length === 1 &&
      androidPkg.entries[0].packages?.["android-arm64"]?.url === "https://cat.exemplo/p/android.zip" &&
      selectCatalogPackage(androidPkg.entries[0], "android-arm64")?.url === "https://cat.exemplo/p/android.zip",
    "packages com chave android-arm64 é aceite e selecionável",
  );
}
{
  const routes = new Map([
    ["https://cat.exemplo/cat.json", { ok: true, status: 200, json: async () => ({ extensions: [{ manifest: "m/local.json", packages: { "linux-x64": { url: "p/local.zip" } } }] }) }],
    ["https://cat.exemplo/m/local.json", { ok: true, status: 200, json: async () => sidecarManifest }],
  ]);
  const fake = async (url) => routes.get(url) ?? { ok: false, status: 404, json: async () => ({}) };
  const r = await fetchCatalog("https://cat.exemplo/cat.json", fake);
  ok(r.entries.length === 1 && r.entries[0].kind === "package" && Boolean(r.entries[0].packages?.["linux-x64"]), "fetchCatalog classifica manifesto remoto com packages como package");
}

// ---------- fetchCatalog (fetch falso) ----------
{
  const routes = new Map([
    ["https://cat.exemplo/cat.json", { ok: true, status: 200, json: async () => ({ extensions: [{ manifest: "m/eco.json" }, { manifest: sidecarManifest, zip: "p/local.zip" }] }) }],
    ["https://cat.exemplo/m/eco.json", { ok: true, status: 200, json: async () => bridgeManifest }],
  ]);
  const fake = async (url) => routes.get(url) ?? { ok: false, status: 404, json: async () => ({}) };
  const r = await fetchCatalog("https://cat.exemplo/cat.json", fake);
  ok(r.entries.length === 2, "fetchCatalog resolve manifestUrl e lista as 2 entradas");
  ok(r.entries.some((e) => e.manifest?.id === "com.exemplo.eco" && e.kind === "remote"), "entrada por URL resolvida → remote");
  ok(r.entries.some((e) => e.manifest?.id === "com.exemplo.local" && e.kind === "package" && e.packageUrl === "https://cat.exemplo/p/local.zip"), "alias zip + resolução de URL relativa");

  let threw = "";
  try {
    await fetchCatalog("https://cat.exemplo/404.json", fake);
  } catch (err) {
    threw = err.message;
  }
  ok(threw === "http-404", "catálogo 404 → Error http-404");
}
{
  // fetch real (por omissão): nunca servir o catálogo da cache HTTP do WebView.
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, cache: init?.cache });
    const pathname = new URL(url).pathname;
    if (pathname === "/cat.json") {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          extensions: [{ manifest: "m/local.json", packages: { "linux-x64": { url: "p/local.zip" } } }],
        }),
      };
    }
    if (pathname === "/m/local.json") {
      return { ok: true, status: 200, json: async () => sidecarManifest };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  try {
    const r = await fetchCatalog("https://cat.exemplo/cat.json");
    ok(
      r.entries.length === 1 && r.entries[0].manifest?.version === sidecarManifest.version,
      "fetchCatalog real resolve catálogo e manifesto",
    );
    ok(
      calls.length === 2 && calls.every((c) => c.cache === "no-store" && /[?&]_sb=/.test(c.url)),
      "fetchCatalog real usa no-store e URL sem cache em catálogo e manifesto",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
}

// ---------- zip ----------
function crc32(data) {
  let crc = 0xffffffff;
  for (const b of data) {
    crc ^= b;
    for (let k = 0; k < 8; k++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZip(entries) {
  // entries: {name, method, comp:Uint8Array, raw:Uint8Array}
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

{
  const zip = buildZip([
    stored("eco-local/manifest.json", JSON.stringify(sidecarManifest)),
    stored("eco-local/server.mjs", "console.log('oi');"),
    stored("eco-local/lib/util.mjs", "export const x = 1;"),
  ]);
  const files = await parseZip(zip);
  const { manifestRaw, files: stripped } = normalizeExtensionPackage(files);
  ok(manifestRaw.id === "com.exemplo.local", "zip: manifesto encontrado numa pasta de topo");
  ok(stripped.map((f) => f.path).join(",") === "manifest.json,server.mjs,lib/util.mjs", "zip: prefixo da pasta removido dos paths");
  ok(new TextDecoder().decode(stripped[1].data).includes("oi"), "zip: conteúdo store lido corretamente");
}
{
  // deflate real via CompressionStream (raw)
  const raw = enc("conteúdo comprimido ".repeat(50));
  const comp = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
  const zip = buildZip([
    stored("manifest.json", JSON.stringify(sidecarManifest)),
    { name: "server.mjs", method: 8, raw, comp },
  ]);
  const files = await parseZip(zip);
  ok(new TextDecoder().decode(files[1].data).length === new TextDecoder().decode(raw).length, "zip: entrada deflate descomprimida (roundtrip)");
}
{
  const zip = buildZip([stored("../fora.txt", "x"), stored("manifest.json", "{}")]);
  let code = "";
  try {
    await parseZip(zip);
  } catch (err) {
    code = err instanceof ZipPackageError ? err.code : `outro:${err.message}`;
  }
  ok(code === "path-inseguro", "zip: path traversal recusado (zip-slip)");
}
{
  let code = "";
  try {
    normalizeExtensionPackage(await parseZip(buildZip([stored("server.mjs", "x")])));
  } catch (err) {
    code = err instanceof ZipPackageError ? err.code : `outro:${err.message}`;
  }
  ok(code === "manifest-em-falta", "zip sem manifesto → manifest-em-falta");
}
{
  let code = "";
  try {
    await parseZip(enc("isto não é um zip de verdade, nem de longe........"));
  } catch (err) {
    code = err instanceof ZipPackageError ? err.code : `outro:${err.message}`;
  }
  ok(code === "zip-invalido", "bytes aleatórios → zip-invalido");
}

console.log(`\nCatalog+zip (M4): TODOS OS TESTES PASSARAM (${n} asserts)`);
