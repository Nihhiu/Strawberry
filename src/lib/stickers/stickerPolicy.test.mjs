// Testes da política pura de stickers (sem DOM/browser).
// Corre com: node src/lib/stickers/stickerPolicy.test.mjs   (Node >= 23 corre o .ts direto)
import assert from "node:assert/strict";
import {
  MAX_ANIMATED_STICKER_BYTES,
  evaluateStickerCandidate,
  isStickerSaved,
  sortStickers,
} from "./stickerPolicy.ts";
import { MAX_IMAGE_SOURCE_BYTES } from "../media/imagePolicy.ts";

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
const pngStatic = concatBytes(PNG_SIG, ascii("IHDR"), ascii("IDAT"));
const webpAnimated = concatBytes(ascii("RIFF"), Uint8Array.from([1, 2, 3, 4]), ascii("WEBPVP8X"), ascii("ANIM"));

// --- Estáticos --------------------------------------------------------------
eq(evaluateStickerCandidate({ mimeType: "image/png", sizeBytes: 900000, width: 2000, height: 1000, headerBytes: pngStatic }), { action: "convert-static" }, "PNG grande estático converte (dimensões não rejeitam: reduz)");
eq(evaluateStickerCandidate({ mimeType: "image/jpeg", sizeBytes: 1000 }), { action: "convert-static" }, "JPEG pequeno converte");
eq(evaluateStickerCandidate({ mimeType: "image/webp", sizeBytes: 1000, headerBytes: webpAnimated }), { action: "keep-animated" }, "WebP animado por bytes mantém");
eq(evaluateStickerCandidate({ mimeType: "image/svg+xml", sizeBytes: 1000 }), { action: "reject", reason: "unsupported-format" }, "SVG rejeitado");
eq(evaluateStickerCandidate({ mimeType: "image/jpeg", sizeBytes: MAX_IMAGE_SOURCE_BYTES + 1 }), { action: "reject", reason: "too-large-source" }, "JPEG acima da origem máxima rejeita");
eq(evaluateStickerCandidate({ mimeType: "application/pdf", sizeBytes: 1000 }), { action: "reject", reason: "unsupported-format" }, "não-imagem/vídeo rejeitado");

// --- Animados ----------------------------------------------------------------
eq(evaluateStickerCandidate({ mimeType: "image/gif", sizeBytes: 1000, width: 200, height: 200 }), { action: "keep-animated" }, "GIF dentro dos limites mantém bytes");
eq(evaluateStickerCandidate({ mimeType: "image/gif", sizeBytes: 1000, width: 513, height: 200 }), { action: "reject", reason: "too-large-dimensions" }, "GIF >512px rejeita por dimensões");
eq(evaluateStickerCandidate({ mimeType: "image/gif", sizeBytes: MAX_ANIMATED_STICKER_BYTES + 1, width: 200, height: 200 }), { action: "reject", reason: "too-large-file" }, "GIF acima do teto rejeita por ficheiro");

// --- Vídeo -------------------------------------------------------------------
eq(evaluateStickerCandidate({ mimeType: "video/webm", sizeBytes: 1000, width: 512, height: 512, durationMs: 3000 }), { action: "keep-video" }, "WebM curto ≤512 mantém");
eq(evaluateStickerCandidate({ mimeType: "video/mp4", sizeBytes: 1000, durationMs: 5000 }), { action: "keep-video" }, "MP4 de 5s exatos mantém");
eq(evaluateStickerCandidate({ mimeType: "video/mp4", sizeBytes: 1000, durationMs: 5001 }), { action: "reject", reason: "too-long" }, "vídeo >5s rejeita por duração");
eq(evaluateStickerCandidate({ mimeType: "video/quicktime", sizeBytes: 1000, durationMs: 1000 }), { action: "reject", reason: "unsupported-format" }, "MOV rejeitado");
eq(evaluateStickerCandidate({ mimeType: "video/webm", sizeBytes: 1000, width: 600, height: 200, durationMs: 1000 }), { action: "reject", reason: "too-large-dimensions" }, "vídeo >512 rejeita por dimensões");

// --- Ordenação / dedupe -------------------------------------------------------
const stickers = [
  { id: "a", createdAt: 100, lastUsedAt: 100 },
  { id: "b", createdAt: 200, lastUsedAt: 300 },
  { id: "c", createdAt: 300, lastUsedAt: 200 },
];
eq(sortStickers(stickers).map((s) => s.id), ["b", "c", "a"], "ordenação: lastUsedAt desc, depois createdAt desc");
ok(isStickerSaved(stickers, "b"), "isStickerSaved encontra id guardado");
ok(!isStickerSaved(stickers, "zzz"), "isStickerSaved não encontra id ausente");

console.log(`\n${n} asserções OK`);
