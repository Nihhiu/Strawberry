#!/usr/bin/env node
// Valida um manifesto de extensão Strawberry (schema mirror de
// validateManifest em src/lib/extensions/manifest.ts) e, com --live,
// compara o declarado com o que a bridge a correr realmente serve.
//
// Uso:
//   node scripts/validate-extension.mjs <manifest.json> [--live]
//       [--endpoint http://127.0.0.1:PORT] [--allow-cap-diff]
// Códigos de saída: 0 ok · 1 erro de schema/health · 2 capacidades divergem ao vivo.
import { readFileSync } from "node:fs";

const KNOWN_CAPABILITIES = new Set([
  "sendText", "media", "reactions", "reply", "edit", "delete",
  "typing", "readReceipts", "groups", "calls", "schedule",
]);
const AUTH_TYPES = new Set(["none", "apiKey", "oauth2", "qr", "usernamePassword", "cookies"]);

const args = process.argv.slice(2);
const manifestPath = args.find((a) => !a.startsWith("--"));
const live = args.includes("--live");
const allowCapDiff = args.includes("--allow-cap-diff");
const endpointFlag = args.indexOf("--endpoint");
const endpointOverride = endpointFlag >= 0 ? args[endpointFlag + 1] : null;

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

if (!manifestPath) fail("uso: node scripts/validate-extension.mjs <manifest.json> [--live]");

let manifest;
try {
  manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
} catch (err) {
  fail(`manifesto ilegível: ${err.message}`);
}

const errors = [];
if (!/^[a-z0-9][a-z0-9.-]+$/i.test(manifest.id ?? "")) errors.push("id inválido (ex.: com.exemplo.plataforma)");
if (!manifest.name) errors.push("name em falta");
if (!manifest.version) errors.push("version em falta");
if (!manifest.platform?.name) errors.push("platform.name em falta");
if (manifest.transport !== "bridge" && manifest.transport !== "sidecar") {
  errors.push("transport deve ser 'bridge' ou 'sidecar'");
}
if (manifest.transport === "bridge") {
  try {
    const url = new URL(manifest.endpoint ?? "");
    if (!/^https?:$/.test(url.protocol)) errors.push("endpoint deve ser http(s)");
  } catch { errors.push("endpoint inválido"); }
}
if (manifest.transport === "sidecar" && !manifest.entrypoint) errors.push("sidecar sem entrypoint");
const improper = (manifest.capabilities ?? []).filter((c) => !KNOWN_CAPABILITIES.has(c));
if (improper.length) errors.push(`capacidades desconhecidas: ${improper.join(", ")}`);
if (!Array.isArray(manifest.capabilities)) errors.push("capabilities deve ser um array");
const authType = manifest.auth?.type ?? "none";
if (!AUTH_TYPES.has(authType)) errors.push(`auth.type desconhecido: ${authType}`);
if (manifest.permissions != null && !Array.isArray(manifest.permissions)) {
  errors.push("permissions deve ser um array");
}

if (errors.length) {
  for (const e of errors) console.error(`✗ ${e}`);
  console.error(`\n${manifestPath}: REPROVADO (${errors.length} problema(s))`);
  process.exit(1);
}
console.log(`✓ ${manifestPath}: esquema válido (${manifest.id})`);

if (!live) process.exit(0);

const endpoint = (endpointOverride ?? manifest.endpoint ?? "").replace(/\/$/, "");
try {
  const health = await (await fetch(`${endpoint}/health`)).json();
  if (!health.ok) fail(`bridge em ${endpoint} não responde ok a /health`);
  const served = (await (await fetch(`${endpoint}/capabilities`)).json()).capabilities ?? [];
  const declared = new Set(manifest.capabilities ?? []);
  const servedSet = new Set(served);
  const missing = [...declared].filter((c) => !servedSet.has(c));
  const extra = [...servedSet].filter((c) => !declared.has(c));
  if (missing.length || extra.length) {
    console.error(`✗ capacidades divergem — declaradas não servidas: [${missing.join(", ")}]; servidas não declaradas: [${extra.join(", ")}]`);
    process.exit(allowCapDiff ? 0 : 2);
  }
  console.log(`✓ live: ${endpoint} saudável e capacidades batem certo (${served.length})`);
} catch (err) {
  fail(`--live: não foi possível falar com ${endpoint}: ${err.message}`);
}
