// Testes da lógica pura de pairing (M3b): parsers de código colável.
// Corre com: node src/lib/extensions/pairing.test.mjs   (Node >= 23 corre o .ts direto)
import assert from "node:assert/strict";
import { parsePairingCode, buildPairingCode, isLocalEndpoint, isRemoteEndpoint } from "./pairing.ts";

let n = 0;
function ok(cond, label) {
  assert.ok(cond, label);
  n++;
  console.log(`ok ${n} - ${label}`);
}

// JSON completo
{
  const r = parsePairingCode('{"endpoint":"https://bridge.exemplo.pt:8791/","token":" segredo ","id":"com.strawberry.whatsapp"}');
  assert.deepEqual(r, {
    code: { endpoint: "https://bridge.exemplo.pt:8791", token: "segredo", id: "com.strawberry.whatsapp" },
  });
  ok(true, "JSON com endpoint+token+id (slash final removido, token com trim)");
}
// JSON só endpoint, alias url
{
  const r = parsePairingCode('{"url":"http://192.168.1.5:8788"}');
  ok(r.code?.endpoint === "http://192.168.1.5:8788" && !r.code.token, "JSON com alias url, sem token");
}
// JSON inválidos
ok(parsePairingCode("").error === "empty", "texto vazio → empty");
ok(parsePairingCode("   ").error === "empty", "só espaços → empty");
ok(parsePairingCode("{oops").error === "invalid-json", "JSON partido → invalid-json");
ok(parsePairingCode('{"token":"x"}').error === "missing-endpoint", "JSON sem endpoint → missing-endpoint");
ok(parsePairingCode('{"endpoint":"ftp://exemplo.pt"}').error === "invalid-endpoint", "scheme não http(s) → invalid-endpoint");
ok(parsePairingCode('{"endpoint":"sem-scheme.pt"}').error === "invalid-endpoint", "endpoint sem scheme → invalid-endpoint");

// URL strawberry://
{
  const u = `strawberry://pair?endpoint=${encodeURIComponent("https://vps.exemplo.pt/base/")}&token=tok123&id=com.strawberry.signal`;
  const r = parsePairingCode(u);
  ok(
    r.code?.endpoint === "https://vps.exemplo.pt/base" && r.code?.token === "tok123" && r.code?.id === "com.strawberry.signal",
    "URL strawberry:// com endpoint+token+id (path preservado)",
  );
}
ok(parsePairingCode("strawberry://pair?token=x").error === "missing-endpoint", "URL sem endpoint → missing-endpoint");

// Endpoint só
{
  const r = parsePairingCode("http://127.0.0.1:8787/");
  ok(r.code?.endpoint === "http://127.0.0.1:8787" && !r.code.token && !r.code.id, "endpoint http só");
}
ok(parsePairingCode("isto não é um código").error === "invalid-endpoint", "texto livre → invalid-endpoint");

// Roundtrip build → parse
{
  const code = { endpoint: "https://bridge.exemplo.pt", token: "tok", id: "com.strawberry.echo" };
  const r = parsePairingCode(buildPairingCode(code));
  assert.deepEqual(r.code, code);
  ok(true, "buildPairingCode → parsePairingCode roundtrip");
}

// Local vs remoto
ok(isLocalEndpoint("http://127.0.0.1:8791") && isLocalEndpoint("http://localhost:8788"), "127.0.0.1/localhost = local");
ok(isRemoteEndpoint("https://vps.exemplo.pt") && isRemoteEndpoint("http://192.168.1.5:8791"), "host público/LAN = remoto");
ok(!isRemoteEndpoint("endpoint-invalido"), "endpoint inválido não é remoto");

console.log(`\nPairing (M3b): TODOS OS TESTES PASSARAM (${n} asserts)`);
