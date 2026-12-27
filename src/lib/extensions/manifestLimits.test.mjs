// Testes da validação de `limits` no manifesto de extensão.
// Corre com: node src/lib/extensions/manifestLimits.test.mjs   (Node >= 23 corre o .ts direto)
import assert from "node:assert/strict";
import { validateManifest } from "./manifest.ts";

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
  transport: "bridge",
  endpoint: "http://127.0.0.1:8787",
  capabilities: ["sendText", "media"],
  auth: { type: "none", fields: [] },
  permissions: [],
};

ok(validateManifest(base).errors.length === 0, "manifesto mínimo sem limits é válido");
ok(validateManifest(base).manifest.limits === undefined, "sem limits o campo fica ausente");

{
  const { manifest, errors } = validateManifest({ ...base, limits: { imageBytes: 5 * 1024 * 1024 } });
  ok(errors.length === 0 && manifest.limits?.imageBytes === 5 * 1024 * 1024, "limits.imageBytes válido é preservado");
}
{
  const { manifest, errors } = validateManifest({ ...base, limits: {} });
  ok(errors.length === 0 && manifest.limits !== undefined && manifest.limits.imageBytes === undefined, "limits vazio é aceite (default da app)");
}
for (const bad of [
  { limits: "10MB" },
  { limits: null },
  { limits: [] },
  { limits: { imageBytes: 0 } },
  { limits: { imageBytes: -1 } },
  { limits: { imageBytes: 1.5 } },
  { limits: { imageBytes: "10485760" } },
  { limits: { imageBytes: Number.NaN } },
  { limits: { imageBytes: Number.POSITIVE_INFINITY } },
]) {
  const { manifest, errors } = validateManifest({ ...base, ...bad });
  ok(manifest === null && errors.length > 0, `limits inválido rejeitado: ${JSON.stringify(bad.limits)}`);
}

{
  const { manifest, errors } = validateManifest({
    ...base,
    id: "com.strawberry.signal",
    transport: "sidecar",
    entrypoint: "server.mjs",
    endpoint: "http://127.0.0.1:8792",
    limits: { imageBytes: 10 * 1024 * 1024 },
  });
  ok(errors.length === 0 && manifest.limits?.imageBytes === 10 * 1024 * 1024, "manifesto sidecar com limite de 10 MiB valida");
}

{
  const { manifest, errors } = validateManifest({
    ...base,
    limits: { imageBytes: 10 * 1024 * 1024, mediaBytes: 256 * 1024 * 1024, inlineMediaBytes: 8 * 1024 * 1024 },
  });
  ok(
    errors.length === 0 &&
      manifest.limits?.mediaBytes === 256 * 1024 * 1024 &&
      manifest.limits?.inlineMediaBytes === 8 * 1024 * 1024,
    "limits.mediaBytes e limits.inlineMediaBytes válidos são preservados",
  );
}
for (const key of ["mediaBytes", "inlineMediaBytes"]) {
  for (const value of [0, -1, 1.5, "10485760", Number.NaN, Number.POSITIVE_INFINITY]) {
    const { manifest, errors } = validateManifest({ ...base, limits: { [key]: value } });
    ok(
      manifest === null && errors.length > 0,
      `limits.${key} inválido rejeitado: ${JSON.stringify(value)}`,
    );
  }
}

console.log(`\n${n} asserções OK`);
