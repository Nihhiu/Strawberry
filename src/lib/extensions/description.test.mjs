import { extensionDescription } from "./description.ts";

let failed = 0;
function ok(cond, msg) {
  if (cond) console.log(`ok - ${msg}`);
  else {
    failed++;
    console.error(`FAIL - ${msg}`);
  }
}

const base = {
  id: "com.strawberry.signal",
  name: "Signal",
  version: "0.4.0",
  transport: "sidecar",
  entrypoint: "server",
  auth: { type: "qr" },
  permissions: [],
  capabilities: [],
};

ok(
  extensionDescription({ ...base, description: "Runs as a Rust sidecar." }, "pt") ===
    "Runs as a Rust sidecar.",
  "descrição vem do manifesto, mesmo em pt",
);
ok(
  extensionDescription({ ...base, description: "Outra descrição." }, "en") === "Outra descrição.",
  "descrição acompanha o manifesto em en",
);
ok(extensionDescription({ ...base }, "pt") === "", "sem description no manifesto fica vazio");

if (failed > 0) {
  console.error(`${failed} falha(s)`);
  process.exit(1);
}
console.log("description: OK");
