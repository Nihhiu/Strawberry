// Testes da validação de `auth.webLogin` no manifesto de extensão.
// Corre com: node --test src/lib/extensions/manifestWebLogin.test.mjs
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
  capabilities: ["sendText"],
  auth: { type: "none", fields: [] },
  permissions: [],
};

const validWebLogin = {
  url: "https://login.example.com/accounts/login/",
  domains: ["example.com"],
  cookies: ["session", "auth_token"],
};

function withWebLogin(webLogin, authType = "cookies") {
  return {
    ...base,
    auth: { type: authType, fields: [], ...(webLogin !== undefined ? { webLogin } : {}) },
  };
}

ok(validateManifest(base).errors.length === 0, "manifesto mínimo sem webLogin é válido");
ok(validateManifest(base).manifest.auth.webLogin === undefined, "sem webLogin o campo fica undefined");
ok(
  validateManifest(withWebLogin(undefined)).manifest.auth.webLogin === undefined,
  "auth sem webLogin mantém webLogin undefined (compat total)",
);

{
  const { manifest, errors } = validateManifest(withWebLogin(validWebLogin));
  ok(errors.length === 0, "webLogin válido é aceite");
  ok(
    JSON.stringify(manifest.auth.webLogin) === JSON.stringify(validWebLogin),
    "webLogin válido é preservado (url/domains/cookies)",
  );
}
{
  const { manifest, errors } = validateManifest(withWebLogin(validWebLogin, "none"));
  ok(
    errors.length === 0 && manifest.auth.webLogin?.url === validWebLogin.url,
    "webLogin é independente de auth.type (type none também aceita)",
  );
}
{
  const mixed = { ...validWebLogin, domains: ["Example.COM"] };
  const { manifest, errors } = validateManifest(withWebLogin(mixed));
  ok(
    errors.length === 0 && manifest.auth.webLogin?.domains?.[0] === "Example.COM",
    "domínio é guardado como veio (case preservado; matching faz lowercase)",
  );
}
{
  const { manifest, errors } = validateManifest(
    withWebLogin({ ...validWebLogin, domains: ["  example.com  "] }),
  );
  ok(
    errors.length === 0 && manifest.auth.webLogin?.domains?.[0] === "example.com",
    "domínio com espaços à volta é validado após trim",
  );
}

for (const badUrl of [
  "http://login.example.com/accounts/login/",
  "ftp://login.example.com/",
  "not-a-url",
  "",
  "https://",
  123,
  null,
]) {
  const { manifest, errors } = validateManifest(withWebLogin({ ...validWebLogin, url: badUrl }));
  ok(
    manifest === null && errors.some((e) => e.includes("auth.webLogin.url")),
    `url inválida/http rejeitada: ${JSON.stringify(badUrl)}`,
  );
}
{
  const { manifest, errors } = validateManifest(
    withWebLogin({ ...validWebLogin, url: `https://example.com/${"a".repeat(2048)}` }),
  );
  ok(manifest === null && errors.some((e) => e.includes("auth.webLogin.url")), "url > 2048 rejeitada");
}
{
  const { domains: _omitted, ...withoutDomains } = validWebLogin;
  const { manifest, errors } = validateManifest(withWebLogin(withoutDomains));
  ok(manifest === null && errors.some((e) => e.includes("auth.webLogin.domains")), "domains em falta rejeitado");
}
{
  const { url: _omitted, ...withoutUrl } = validWebLogin;
  const { manifest, errors } = validateManifest(withWebLogin(withoutUrl));
  ok(manifest === null && errors.some((e) => e.includes("auth.webLogin.url")), "url em falta rejeitada");
}
{
  const { cookies: _omitted, ...withoutCookies } = validWebLogin;
  const { manifest, errors } = validateManifest(withWebLogin(withoutCookies));
  ok(manifest === null && errors.some((e) => e.includes("auth.webLogin.cookies")), "cookies em falta rejeitado");
}

for (const badDomain of [
  "https://example.com",
  "example.com/path",
  "example.com:443",
  "http://example.com",
  "ex ample.com",
  "example..com",
  ".example.com",
  "example.com.",
  "-example.com",
  "example.com-",
  "example.-bad.com",
  "exam_ple.com",
  "",
  "   ",
  123,
  null,
]) {
  const { manifest, errors } = validateManifest(
    withWebLogin({ ...validWebLogin, domains: [badDomain] }),
  );
  ok(
    manifest === null && errors.some((e) => e.includes("auth.webLogin.domains")),
    `domain inválido rejeitado: ${JSON.stringify(badDomain)}`,
  );
}
for (const badDomains of [[], "example.com", null, Array(21).fill("example.com")]) {
  const { manifest, errors } = validateManifest(
    withWebLogin({ ...validWebLogin, domains: badDomains }),
  );
  ok(
    manifest === null && errors.some((e) => e.includes("auth.webLogin.domains")),
    `domains inválido rejeitado: ${JSON.stringify(badDomains)}`,
  );
}

for (const badCookie of ["", " ", "bad cookie", "bad;cookie", "bad=cookie", "bad(cookie", "a".repeat(129), 123, null]) {
  const { manifest, errors } = validateManifest(
    withWebLogin({ ...validWebLogin, cookies: [badCookie] }),
  );
  ok(
    manifest === null && errors.some((e) => e.includes("auth.webLogin.cookies")),
    `cookie inválido/vazio rejeitado: ${JSON.stringify(badCookie)}`,
  );
}
for (const badCookies of [[], "session", null, Array(21).fill("session")]) {
  const { manifest, errors } = validateManifest(
    withWebLogin({ ...validWebLogin, cookies: badCookies }),
  );
  ok(
    manifest === null && errors.some((e) => e.includes("auth.webLogin.cookies")),
    `cookies inválido rejeitado: ${JSON.stringify(badCookies)}`,
  );
}

for (const badWebLogin of ["https://login.example.com/", null, [], 42]) {
  const { manifest, errors } = validateManifest(withWebLogin(badWebLogin));
  ok(
    manifest === null && errors.some((e) => e.includes("auth.webLogin")),
    `webLogin não-objeto rejeitado: ${JSON.stringify(badWebLogin)}`,
  );
}
{
  const { manifest, errors } = validateManifest(
    withWebLogin({ ...validWebLogin, extra: true }),
  );
  ok(
    manifest === null && errors.some((e) => e.includes("auth.webLogin.extra")),
    "chave desconhecida em webLogin é rejeitada",
  );
}

console.log(`\n${n} asserções OK`);
