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
  "typing", "readReceipts", "groups", "calls", "videoCalls", "schedule",
  "search", "voiceNotes", "block",
]);
const AUTH_TYPES = new Set(["none", "apiKey", "oauth2", "qr", "usernamePassword", "cookies"]);
const TEXT_FORMATS = ["bold", "italic", "strikethrough", "code", "quote"];
const MAX_FORMAT_MARKER_LENGTH = 16;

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
// auth.webLogin (paridade com validateManifest em manifest.ts): descritor
// opcional e independente de auth.type.
const WEBLOGIN_HOSTNAME_RE = /^[a-z0-9.-]+$/i;
const WEBLOGIN_COOKIE_RE = /^[A-Za-z0-9!#$%&'*+\-.^_`|~]+$/;
if (manifest.auth?.webLogin !== undefined) {
  const wl = manifest.auth.webLogin;
  if (typeof wl !== "object" || wl === null || Array.isArray(wl)) {
    errors.push("auth.webLogin tem de ser um objeto (url|domains|cookies)");
  } else {
    for (const key of Object.keys(wl)) {
      if (key !== "url" && key !== "domains" && key !== "cookies") {
        errors.push(`auth.webLogin.${key} não é um campo conhecido (url|domains|cookies)`);
      }
    }
    if (typeof wl.url !== "string" || !wl.url) {
      errors.push("auth.webLogin.url em falta ou inválida (https apenas)");
    } else if (wl.url.length > 2048) {
      errors.push("auth.webLogin.url demasiado longa (máx. 2048 caracteres)");
    } else {
      try {
        if (new URL(wl.url).protocol !== "https:") {
          errors.push("auth.webLogin.url tem de ser https (protocolo https:)");
        }
      } catch {
        errors.push("auth.webLogin.url inválida (ex.: https://...)");
      }
    }
    if (!Array.isArray(wl.domains) || wl.domains.length === 0) {
      errors.push("auth.webLogin.domains tem de ser uma lista não vazia de hostnames");
    } else if (wl.domains.length > 20) {
      errors.push("auth.webLogin.domains tem no máximo 20 entradas");
    } else {
      for (const entry of wl.domains) {
        const hostname = typeof entry === "string" ? entry.trim() : "";
        const valid =
          typeof entry === "string" &&
          WEBLOGIN_HOSTNAME_RE.test(hostname) &&
          !hostname.includes("..") &&
          !/^[.-]/.test(hostname) &&
          !/[.-]$/.test(hostname) &&
          hostname
            .split(".")
            .every((label) => label.length > 0 && !label.startsWith("-") && !label.endsWith("-"));
        if (!valid) errors.push(`auth.webLogin.domains hostname inválido: ${JSON.stringify(entry)}`);
      }
    }
    if (!Array.isArray(wl.cookies) || wl.cookies.length === 0) {
      errors.push("auth.webLogin.cookies tem de ser uma lista não vazia de nomes de cookies");
    } else if (wl.cookies.length > 20) {
      errors.push("auth.webLogin.cookies tem no máximo 20 entradas");
    } else {
      for (const entry of wl.cookies) {
        if (typeof entry !== "string" || entry.length > 128 || !WEBLOGIN_COOKIE_RE.test(entry)) {
          errors.push(`auth.webLogin.cookies nome inválido: ${JSON.stringify(entry)}`);
        }
      }
    }
  }
}
if (manifest.permissions != null && !Array.isArray(manifest.permissions)) {
  errors.push("permissions deve ser um array");
}
const validMarker = (value) =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= MAX_FORMAT_MARKER_LENGTH &&
  !/[\s\u0000-\u001f\u007f]/.test(value);

function validateRulesObject(source, prefix, rules) {
  for (const [format, rule] of Object.entries(source)) {
    if (!TEXT_FORMATS.includes(format)) {
      errors.push(`${prefix}.${format} não é um formato conhecido (${TEXT_FORMATS.join("|")})`);
      continue;
    }
    if (format === "quote") {
      if (
        typeof rule !== "object" || rule === null || Array.isArray(rule) ||
        rule.type !== "line" ||
        typeof rule.prefix !== "string" ||
        rule.prefix.trim().length === 0 ||
        rule.prefix.length > MAX_FORMAT_MARKER_LENGTH ||
        /[\u0000-\u001f\u007f]/.test(rule.prefix)
      ) {
        errors.push(`${prefix}.quote deve ser { "type": "line", "prefix": "> " } (prefixo não vazio, máx. 16 caracteres)`);
        continue;
      }
    } else if (
      typeof rule !== "object" || rule === null || Array.isArray(rule) ||
      rule.type !== "wrap" ||
      !validMarker(rule.start) ||
      !validMarker(rule.end)
    ) {
      errors.push(`${prefix}.${format} deve ser { "type": "wrap", "start": "...", "end": "..." } (marcadores não vazios, sem espaços, máx. 16 caracteres)`);
      continue;
    }
    rules.add(format);
  }
}

if (manifest.formatting !== undefined) {
  const formatting = manifest.formatting;
  if (typeof formatting !== "object" || formatting === null || Array.isArray(formatting)) {
    errors.push('formatting deve ser um objeto (ex.: { "rules": { ... }, "escape": "\\\\" })');
  } else {
    const keys = Object.keys(formatting);
    const nested = keys.some((key) => key === "rules" || key === "escape" || key === "combinations");
    const rules = new Set();
    if (!nested) {
      // Forma antiga (compatibilidade): mapa direto formato → regra.
      validateRulesObject(formatting, "formatting", rules);
    } else {
      for (const key of keys) {
        if (key !== "rules" && key !== "escape" && key !== "combinations") {
          errors.push(`formatting.${key} não é um campo conhecido (rules|escape|combinations)`);
        }
      }
      if (
        typeof formatting.rules !== "object" || formatting.rules === null || Array.isArray(formatting.rules)
      ) {
        errors.push("formatting.rules deve ser um objeto com os formatos suportados");
      } else {
        validateRulesObject(formatting.rules, "formatting.rules", rules);
      }
      if (formatting.escape !== undefined) {
        if (
          typeof formatting.escape !== "string" ||
          formatting.escape.length !== 1 ||
          /[\s\u0000-\u001f\u007f]/.test(formatting.escape)
        ) {
          errors.push('formatting.escape deve ser um único carácter não vazio (ex.: "\\\\")');
        }
      }
      if (formatting.combinations !== undefined) {
        if (!Array.isArray(formatting.combinations)) {
          errors.push('formatting.combinations deve ser uma lista de grupos de formatos (ex.: [["bold","italic"]])');
        } else {
          formatting.combinations.forEach((group, groupIndex) => {
            if (!Array.isArray(group) || group.length < 2) {
              errors.push(`formatting.combinations[${groupIndex}] deve ser uma lista com pelo menos dois formatos`);
              return;
            }
            const seen = new Set();
            for (const item of group) {
              if (!TEXT_FORMATS.includes(item) || !rules.has(item)) {
                errors.push(`formatting.combinations[${groupIndex}] contém um formato inválido ou não declarado em rules (${TEXT_FORMATS.join("|")})`);
                return;
              }
              if (seen.has(item)) {
                errors.push(`formatting.combinations[${groupIndex}] repete o formato ${item}`);
                return;
              }
              seen.add(item);
            }
          });
        }
      }
    }
  }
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
