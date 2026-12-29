// Testes das capacidades efetivas por conversa (Bridge v1.8).
// Corre com: node src/lib/extensions/conversationCapabilities.test.mjs
import assert from "node:assert/strict";
import {
  effectiveCapabilities,
  isCapability,
  normalizeSendRestriction,
} from "./conversationCapabilities.ts";
import { validateManifest } from "./manifest.ts";

let n = 0;
function ok(cond, label) {
  assert.ok(cond, label);
  n++;
  console.log(`ok ${n} - ${label}`);
}

const manifest = ["sendText", "media", "reactions", "search", "block"];

{
  const caps = effectiveCapabilities(manifest, undefined);
  ok(caps.join(",") === "sendText,media,reactions,search,block", "sem declaração herda o manifesto");
  ok(effectiveCapabilities(manifest, null).length === manifest.length, "null também herda");
}

{
  const caps = effectiveCapabilities(manifest, ["search", "reactions"]);
  ok(caps.join(",") === "reactions,search", "subconjunto da conversa é intersectado com o manifesto");
}

{
  const caps = effectiveCapabilities(manifest, ["search", "calls", "bogus", 42]);
  ok(caps.join(",") === "search", "capacidades fora do manifesto ou inválidas são ignoradas");
}

{
  ok(effectiveCapabilities(manifest, []).length === 0, "lista vazia = conversa sem capacidades");
  ok(effectiveCapabilities([], ["sendText"]).length === 0, "manifesto vazio continua vazio");
}

{
  ok(isCapability("block"), "block é capability conhecida");
  ok(isCapability("voiceNotes"), "voiceNotes é capability conhecida");
  ok(!isCapability("teleport"), "capacidade desconhecida é rejeitada");
}

{
  ok(normalizeSendRestriction("channel") === "channel", "channel preservado");
  ok(normalizeSendRestriction("permissions") === "permissions", "permissions preservado");
  ok(normalizeSendRestriction("blocked") === "blocked", "blocked preservado");
  ok(normalizeSendRestriction("channel", true) === "blocked", "blocked=true força blocked");
  ok(normalizeSendRestriction("nonsense") === undefined, "restrição inválida é ignorada");
  ok(normalizeSendRestriction(undefined, false) === undefined, "sem restrição fica undefined");
}

{
  const result = validateManifest({
    id: "com.example.telegram",
    name: "Telegram",
    version: "0.1.0",
    platform: { name: "Telegram", color: "#229ED9" },
    transport: "sidecar",
    entrypoint: "server",
    capabilities: ["sendText", "media", "reactions", "reply", "edit", "delete", "typing", "readReceipts", "groups", "search", "block"],
    auth: { type: "qr", fields: [] },
    permissions: ["network:127.0.0.1"],
  });
  ok(result.errors.length === 0, "manifesto com search e block é aceite");
  ok(result.manifest.capabilities.includes("search"), "search preservado no manifesto");
  ok(result.manifest.capabilities.includes("block"), "block preservado no manifesto");
}

console.log(`\n${n} testes ok`);
