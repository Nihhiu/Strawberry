// Testes de browserHostTarget (heurística browser/simulador): o ramo Android
// tem de vir ANTES de /linux/ — o UA Android contém "Linux; Android …".
// Corre com: node src/lib/extensions/hostTarget.test.mjs   (Node >= 23 corre o .ts direto)
import assert from "node:assert/strict";
import { browserHostTarget } from "./hostTarget.ts";
import { normalizeHostTarget } from "./catalog.ts";

let n = 0;
function ok(cond, label) {
  assert.ok(cond, label);
  n++;
  console.log(`ok ${n} - ${label}`);
}

const androidUA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";
const androidUAArm64InPlatform = "Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 Chrome/119.0 Mobile Safari/537.36";

ok(browserHostTarget(androidUA, "Linux arm64") === "android-arm64", "UA Android com Linux → android-arm64 (não linux-arm64)");
ok(browserHostTarget(androidUAArm64InPlatform, "Linux aarch64") === "android-arm64", "UA Android + platform Linux aarch64 → android-arm64");
ok(browserHostTarget(androidUA, "") === "android-arm64", "UA Android sem platform → android-arm64");
ok(browserHostTarget("", "Android") === "android-arm64", "platform Android → android-arm64");

// Desktop continua como antes (o ramo Android não rouba Linux/Windows/macOS).
ok(
  browserHostTarget("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36", "Linux x86_64") === "linux-x64",
  "Linux desktop x86_64 → linux-x64",
);
ok(
  browserHostTarget("Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/537.36", "Linux aarch64") === "linux-arm64",
  "Linux desktop aarch64 → linux-arm64",
);
ok(
  browserHostTarget("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36", "Win32") === "windows-x64",
  "Windows → windows-x64",
);
ok(browserHostTarget("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel") === "macos-arm64", "macOS → macos-arm64");
ok(browserHostTarget("", "") === undefined, "sem UA/platform → undefined");

ok(
  normalizeHostTarget("android-arm64") === "android-arm64" &&
    normalizeHostTarget("Android_ARM64") === "android-arm64" &&
    normalizeHostTarget("android-x64") === undefined,
  "normalizeHostTarget: android-arm64 normaliza; android-x64 não existe",
);

console.log(`\nHostTarget: TODOS OS TESTES PASSARAM (${n} asserts)`);
