// Testes da atualização dos manifestos instalados a partir do disco.
// Corre com: node src/lib/extensions/refresh.test.mjs
import assert from "node:assert/strict";
import { validateManifest } from "./manifest.ts";
import { applyRefreshedExtensionManifests } from "./refresh.ts";

let n = 0;
function ok(cond, label) {
  assert.ok(cond, label);
  n++;
  console.log(`ok ${n} - ${label}`);
}

const base = {
  id: "com.example.test",
  name: "Test",
  version: "1.0.0",
  platform: { name: "Test", color: "#123456" },
  transport: "sidecar",
  entrypoint: "server.mjs",
  capabilities: ["sendText"],
  auth: { type: "none", fields: [] },
  permissions: [],
};
const oldManifest = validateManifest(base).manifest;
const installed = [
  { manifest: { ...oldManifest, localBridgeDir: ".strawberry-extensions/com.example.test" } },
];
const diskWithFormatting = {
  ...base,
  capabilities: ["sendText", "edit"],
  formatting: { bold: { type: "wrap", start: "*", end: "*" } },
};

{
  const result = applyRefreshedExtensionManifests(installed, {
    [base.id]: diskWithFormatting,
  });
  ok(result.changed, "deteta manifesto novo");
  ok(result.errors.length === 0, "sem erros");
  const manifest = result.extensions[0].manifest;
  ok(manifest.formatting?.rules?.bold?.start === "*", "formatting fica disponível");
  ok(manifest.capabilities.includes("edit"), "capabilities atualizadas");
  ok(manifest.localBridgeDir === installed[0].manifest.localBridgeDir, "localBridgeDir preservado");
}

{
  const result = applyRefreshedExtensionManifests(installed, {
    [base.id]: installed[0].manifest,
  });
  ok(!result.changed, "sem alterações mantém referência");
  ok(result.extensions === installed, "lista intacta quando nada muda");
}

{
  const result = applyRefreshedExtensionManifests(installed, {});
  ok(!result.changed, "sem ficheiro em disco não altera");
  ok(result.extensions === installed, "lista intacta sem ficheiro");
}

{
  const result = applyRefreshedExtensionManifests(installed, {
    [base.id]: { ...base, id: "com.other.ext" },
  });
  ok(!result.changed, "id diferente não substitui");
  ok(result.errors.length === 1, "id diferente reporta erro");
  ok(result.extensions[0] === installed[0], "mantém snapshot anterior");
}

{
  const result = applyRefreshedExtensionManifests(installed, {
    [base.id]: { ...base, capabilities: [] },
  });
  ok(!result.changed, "manifesto inválido não substitui");
  ok(result.errors.length === 1, "manifesto inválido reporta erro");
  ok(result.extensions[0].manifest === installed[0].manifest, "mantém manifesto anterior");
}
