// Testes das partes puras do upscale do lightbox (sem DOM/browser).
// Corre com: node --test src/lib/media/upscaleImage.test.mjs
import assert from "node:assert/strict";
import {
  MAX_UPSCALE_EDGE,
  applyUnsharpMask,
  computeUpscaleDimensions,
} from "./upscaleImage.ts";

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

eq(computeUpscaleDimensions(100, 80, 1), null, "zoom 1 não amplia");
eq(computeUpscaleDimensions(100, 80, 0.5), null, "zoom < 1 não amplia");
eq(computeUpscaleDimensions(100, 80, Number.NaN), null, "zoom inválido não amplia");
eq(computeUpscaleDimensions(0, 80, 3), null, "dimensão inválida não amplia");
eq(
  computeUpscaleDimensions(100, 80, 4),
  { width: 400, height: 320 },
  "imagem pequena amplia à escala pedida",
);
eq(
  computeUpscaleDimensions(100, 80, 4, 300),
  { width: 300, height: 240 },
  "teto maxEdge mantém proporção",
);
eq(
  computeUpscaleDimensions(1500, 1000, 4),
  { width: MAX_UPSCALE_EDGE, height: Math.round(1000 * (MAX_UPSCALE_EDGE / 1500)) },
  "imagem média é limitada pelo teto mantendo proporção",
);
eq(computeUpscaleDimensions(4000, 3000, 4), null, "imagem acima do teto não é reampliada");
eq(
  computeUpscaleDimensions(1800, 10, 1.5),
  { width: 2200, height: 12 },
  "lado longo domina o teto sem colapsar o lado curto",
);

// Unsharp mask: realça o contraste de uma aresta sem alterar o alfa.
const pixels = new Uint8ClampedArray([
  100, 100, 100, 255, 100, 100, 100, 255, 100, 100, 100, 255,
  100, 100, 100, 255, 200, 200, 200, 128, 100, 100, 100, 255,
  100, 100, 100, 255, 100, 100, 100, 255, 100, 100, 100, 255,
]);
const imageData = { width: 3, height: 3, data: pixels };
applyUnsharpMask(imageData, 0.1);
eq(imageData.data[16], 240, "centro da aresta fica mais nítido");
eq(imageData.data[4], 90, "vizinho da aresta escurece");
eq(imageData.data[19], 128, "alfa é preservado");
ok(
  imageData.data[16] > 200 && imageData.data[4] < 100,
  "contraste da aresta aumenta",
);

console.log(`${n} asserções OK`);
