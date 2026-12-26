// Testes da política pura de compressão de imagens (sem DOM/browser).
// Corre com: node src/lib/media/imagePolicy.test.mjs   (Node >= 23 corre o .ts direto)
import assert from "node:assert/strict";
import {
  DEFAULT_IMAGE_LIMIT_BYTES,
  IMAGE_COMPRESSION_MODES,
  IMAGE_COMPRESSION_PRESETS,
  IMAGE_PRESETS,
  MAX_IMAGE_LIMIT_BYTES,
  MAX_IMAGE_SOURCE_BYTES,
  buildCompressionAttempts,
  computeTargetDimensions,
  effectiveImageLimitBytes,
  formatBytes,
  isAnimatedImage,
  isCompressibleImage,
  isImageCompressionMode,
  isImageCompressionPreset,
  nextOutputName,
  shouldCompressOnAttach,
  sizeSavingsPercent,
} from "./imagePolicy.ts";

let n = 0;
function ok(cond, label) {
  assert.ok(cond, label);
  n++;
  console.log(`ok ${n} - ${label}`);
}
function eq(actual, expected, label) {
  assert.deepEqual(actual, expected, label);
  n++;
  console.log(`ok ${n} - ${label}`);
}

const MiB = 1024 * 1024;
const ascii = (text) => Uint8Array.from([...text].map((c) => c.charCodeAt(0)));
const concatBytes = (...parts) => {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};
const PNG_SIG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// --- Constantes e limites --------------------------------------------------
ok(DEFAULT_IMAGE_LIMIT_BYTES === 10 * MiB, "limite por omissão = 10 MiB");
ok(MAX_IMAGE_LIMIT_BYTES === 100 * MiB, "teto de segurança = 100 MiB");
ok(MAX_IMAGE_SOURCE_BYTES === 25 * MiB, "origem máxima descodificada = 25 MiB");
eq([...IMAGE_COMPRESSION_MODES], ["limit", "always", "never"], "modos disponíveis");
eq([...IMAGE_COMPRESSION_PRESETS], ["smaller", "balanced", "sharper"], "presets disponíveis");
eq(IMAGE_PRESETS.smaller, { maxEdge: 1280, quality: 0.65 }, "preset smaller");
eq(IMAGE_PRESETS.balanced, { maxEdge: 1920, quality: 0.8 }, "preset balanced");
eq(IMAGE_PRESETS.sharper, { maxEdge: 2560, quality: 0.9 }, "preset sharper");

// --- effectiveImageLimitBytes ---------------------------------------------
ok(effectiveImageLimitBytes(undefined) === DEFAULT_IMAGE_LIMIT_BYTES, "ausente → default");
ok(effectiveImageLimitBytes(null) === DEFAULT_IMAGE_LIMIT_BYTES, "null → default");
ok(effectiveImageLimitBytes(0) === DEFAULT_IMAGE_LIMIT_BYTES, "zero → default");
ok(effectiveImageLimitBytes(-10) === DEFAULT_IMAGE_LIMIT_BYTES, "negativo → default");
ok(effectiveImageLimitBytes(1.5) === DEFAULT_IMAGE_LIMIT_BYTES, "fracionário → default");
ok(effectiveImageLimitBytes(NaN) === DEFAULT_IMAGE_LIMIT_BYTES, "NaN → default");
ok(effectiveImageLimitBytes("10485760") === DEFAULT_IMAGE_LIMIT_BYTES, "string → default");
ok(effectiveImageLimitBytes(5 * MiB) === 5 * MiB, "inteiro positivo declarado é usado");
ok(effectiveImageLimitBytes(500 * MiB) === MAX_IMAGE_LIMIT_BYTES, "declarado acima do teto é limitado");

// --- shouldCompressOnAttach ----------------------------------------------
ok(shouldCompressOnAttach("limit", 11 * MiB, 10 * MiB) === true, "limit: acima do limite comprime");
ok(shouldCompressOnAttach("limit", 10 * MiB, 10 * MiB) === false, "limit: igual ao limite não comprime");
ok(shouldCompressOnAttach("limit", 1 * MiB, 10 * MiB) === false, "limit: abaixo do limite não comprime");
ok(shouldCompressOnAttach("always", 1 * MiB, 10 * MiB) === true, "always: pequena também comprime");
ok(shouldCompressOnAttach("never", 50 * MiB, 10 * MiB) === false, "never: grande não comprime sozinha");
ok(shouldCompressOnAttach("limit", 11 * MiB) === true, "limit: default 10 MiB quando omitido");

// --- computeTargetDimensions ---------------------------------------------
eq(computeTargetDimensions(800, 600, 1920), { width: 800, height: 600 }, "nunca amplia");
eq(computeTargetDimensions(4000, 2000, 1920), { width: 1920, height: 960 }, "paisagem reduz para maxEdge");
eq(computeTargetDimensions(2000, 4000, 1920), { width: 960, height: 1920 }, "retrato reduz para maxEdge");
eq(computeTargetDimensions(1920, 1080, 1920), { width: 1920, height: 1080 }, "igual ao maxEdge fica");
eq(computeTargetDimensions(10000, 1, 1920), { width: 1920, height: 1 }, "nunca desce abaixo de 1px");
ok(computeTargetDimensions(0, 100, 1920) === null, "largura zero → null");
ok(computeTargetDimensions(Number.NaN, 100, 1920) === null, "dimensão inválida → null");
eq(computeTargetDimensions(3000, 1500, 0), { width: 3000, height: 1500 }, "maxEdge inválido não reduz");

// --- buildCompressionAttempts --------------------------------------------
for (const preset of IMAGE_COMPRESSION_PRESETS) {
  const single = buildCompressionAttempts(preset, false);
  eq(single, [{ edgeFactor: 1, quality: IMAGE_PRESETS[preset].quality }], `${preset}: sem mustFit tem 1 tentativa`);
  const ladder = buildCompressionAttempts(preset, true);
  ok(ladder.length > 1 && ladder.length <= 9, `${preset}: escada mustFit tem 2–9 tentativas`);
  eq(ladder[0], { edgeFactor: 1, quality: IMAGE_PRESETS[preset].quality }, `${preset}: primeira tentativa é o preset`);
  ok(ladder.every((a) => a.edgeFactor <= 1 && a.quality <= IMAGE_PRESETS[preset].quality), `${preset}: nunca excede preset`);
  ok(new Set(ladder.map((a) => `${a.edgeFactor}:${a.quality}`)).size === ladder.length, `${preset}: sem tentativas duplicadas`);
  ok(ladder.some((a) => a.edgeFactor < 1), `${preset}: escada inclui redução de dimensões`);
  ok(ladder.some((a) => a.quality < IMAGE_PRESETS[preset].quality), `${preset}: escada inclui baixar qualidade`);
}
eq(buildCompressionAttempts("smaller", true).length, 9, "smaller: 9 tentativas (3 qualidades × 3 dimensões)");
ok(
  buildCompressionAttempts("balanced", true).at(-1).quality === 0.5 &&
    buildCompressionAttempts("balanced", true).at(-1).edgeFactor === 0.55,
  "última tentativa é a mais agressiva",
);

// --- nextOutputName -------------------------------------------------------
eq(nextOutputName("foto.png", "image/jpeg"), "foto.jpg", "png → jpeg muda extensão");
eq(nextOutputName("foto.jpg", "image/jpeg"), "foto.jpg", "jpg → jpeg mantém nome");
eq(nextOutputName("foto.jpeg", "image/jpeg"), "foto.jpeg", "jpeg → jpeg mantém nome");
eq(nextOutputName("foto.PNG", "image/webp"), "foto.webp", "extensão maiúscula → formato de saída");
eq(nextOutputName("foto.png", "image/webp"), "foto.webp", "png → webp");
eq(nextOutputName("foto.webp", "image/webp"), "foto.webp", "webp → webp mantém");
eq(nextOutputName("foto", "image/jpeg"), "foto.jpg", "sem extensão acrescenta .jpg");
eq(nextOutputName("foto.gif", "image/jpeg"), "foto.jpg", "gif conhecido → jpg");
eq(nextOutputName("foto.heic", "image/jpeg"), "foto.jpg", "heic conhecido → jpg");
eq(nextOutputName("foto.foo", "image/jpeg"), "foto.foo", "extensão desconhecida fica intacta");
eq(nextOutputName("foto.png", "application/octet-stream"), "foto.png", "MIME não suportado não muda nome");
eq(nextOutputName("foto.png", "image/jpeg; charset=x"), "foto.jpg", "MIME com parâmetros");
eq(nextOutputName("a.b.foto.png", "image/jpeg"), "a.b.foto.jpg", "só a última extensão muda");

// --- Deteção de animados / formatos --------------------------------------
ok(isAnimatedImage(undefined, "image/gif"), "GIF por MIME");
ok(isAnimatedImage(undefined, "image/svg+xml"), "SVG por MIME");
ok(isAnimatedImage(undefined, "image/apng"), "APNG por MIME");
ok(isAnimatedImage(ascii("GIF89a...."), ""), "magic GIF89a");
ok(isAnimatedImage(ascii("GIF87a...."), ""), "magic GIF87a");
const pngStatic = concatBytes(PNG_SIG, ascii("IHDR"), ascii("IDAT"));
ok(!isAnimatedImage(pngStatic, "image/png"), "PNG estático não é animado");
const pngApng = concatBytes(PNG_SIG, ascii("IHDR"), ascii("acTL"), ascii("IDAT"));
ok(isAnimatedImage(pngApng, "image/png"), "PNG com acTL (APNG) é animado");
const webpStatic = concatBytes(ascii("RIFF"), Uint8Array.from([1, 2, 3, 4]), ascii("WEBPVP8 "));
ok(!isAnimatedImage(webpStatic, "image/webp"), "WebP estático não é animado");
const webpAnimated = concatBytes(ascii("RIFF"), Uint8Array.from([1, 2, 3, 4]), ascii("WEBPVP8X"), ascii("ANIM"));
ok(isAnimatedImage(webpAnimated, "image/webp"), "WebP com ANIM é animado");
ok(isAnimatedImage(concatBytes(webpStatic, ascii("ANMF")), ""), "WebP com ANMF é animado");
ok(!isAnimatedImage(ascii("random bytes"), "image/png"), "bytes arbitrários não são confundidos");

ok(isCompressibleImage("image/jpeg"), "JPEG comprimível");
ok(isCompressibleImage("image/png", pngStatic), "PNG estático comprimível");
ok(isCompressibleImage("image/webp", webpStatic), "WebP estático comprimível");
ok(!isCompressibleImage("image/gif"), "GIF não comprimível");
ok(!isCompressibleImage("image/svg+xml"), "SVG não comprimível");
ok(!isCompressibleImage("image/apng"), "APNG não comprimível");
ok(!isCompressibleImage("image/png", pngApng), "APNG por bytes não comprimível");
ok(!isCompressibleImage("image/webp", webpAnimated), "WebP animado não comprimível");
ok(!isCompressibleImage("image/png", ascii("GIF89a")), "GIF disfarçado de PNG não comprimível");
ok(!isCompressibleImage("audio/mpeg"), "áudio não é imagem");
ok(!isCompressibleImage("application/pdf"), "não-imagem");
ok(isCompressibleImage("IMAGE/JPEG; charset=x"), "MIME com maiúsculas/parâmetros");

// --- formatBytes / savings ------------------------------------------------
eq(formatBytes(10 * MiB), "10 MB", "10 MiB formata sem decimal");
eq(formatBytes(1.3 * MiB), "1.3 MB", "1.3 MiB com um decimal");
eq(formatBytes(200 * 1024), "200 KB", "KB arredondado");
eq(formatBytes(500), "1 KB", "menos de 1 KB mostra 1 KB");
eq(formatBytes(0), "1 KB", "zero cai no mínimo 1 KB");
eq(sizeSavingsPercent(10 * MiB, 1.5 * MiB), 85, "poupança 85%");
eq(sizeSavingsPercent(100, 100), 0, "sem poupança = 0");
eq(sizeSavingsPercent(100, 120), 0, "maior nunca dá negativo");
eq(sizeSavingsPercent(0, 10), 0, "original inválido = 0");

// --- Type guards ----------------------------------------------------------
ok(isImageCompressionMode("always") && !isImageCompressionMode("sometimes"), "guard de modo");
ok(isImageCompressionPreset("sharper") && !isImageCompressionPreset("ultra"), "guard de preset");

console.log(`\n${n} asserções OK`);
