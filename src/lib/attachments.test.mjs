import test from "node:test";
import assert from "node:assert/strict";
import {
  attachmentCategory,
  attachmentFriendlyMeta,
  attachmentSizeLabel,
  attachmentTypeLabel,
  carryAttachmentMetadata,
  displayMessageText,
  isAttachmentPlaceholderText,
  mergeAttachmentMetadata,
} from "./attachments.ts";

test("attachmentTypeLabel prefers the file extension over wrong legacy meta/MIME", () => {
  assert.equal(
    attachmentTypeLabel({ name: "CIOP.gp", meta: "ZIP · 80 KB", mimeType: "application/zip" }),
    "GP",
  );
  assert.equal(
    attachmentTypeLabel({
      name: "relatorio.docx",
      meta: "application/vnd.openxmlformats-officedocument.wordprocessingml.document · 2 MB",
    }),
    "DOCX",
  );
  assert.equal(attachmentTypeLabel({ name: "contrato.pdf", meta: "PDF · 10 KB" }), "PDF");
  assert.equal(attachmentTypeLabel({ name: "foto.JPG" }), "JPG");
  assert.equal(attachmentTypeLabel({ name: "arquivo.tar.gz" }), "GZ");
});

test("attachmentTypeLabel falls back to a short MIME map, then meta, then FILE", () => {
  assert.equal(attachmentTypeLabel({ name: "sem-extensao", mimeType: "application/pdf" }), "PDF");
  assert.equal(
    attachmentTypeLabel({
      name: "sem-extensao",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    }),
    "DOCX",
  );
  assert.equal(
    attachmentTypeLabel({ name: "sem-extensao", mimeType: "image/png; charset=binary" }),
    "PNG",
  );
  assert.equal(attachmentTypeLabel({ name: "nota", meta: "pdf · 3 KB" }), "PDF");
  assert.equal(
    attachmentTypeLabel({ name: "nota", meta: "application/vnd.openxmlformats-officedocument.wordprocessingml.document · 2 MB" }),
    "DOCX",
  );
  assert.equal(attachmentTypeLabel({ name: "nota", meta: "Documento · 12 KB" }), "Documento");
  assert.equal(attachmentTypeLabel({ name: "nota", meta: "application/x-unknown-vendor.thing" }), "FILE");
  assert.equal(attachmentTypeLabel({ name: ".env" }), "FILE");
});

test("attachmentSizeLabel prefers sizeBytes and otherwise reads the legacy meta", () => {
  assert.equal(attachmentSizeLabel(undefined, undefined), undefined);
  assert.equal(attachmentSizeLabel(0, "ZIP · 80 KB"), "80 KB");
  assert.equal(attachmentSizeLabel(512), "512 B");
  assert.equal(attachmentSizeLabel(80 * 1024), "80 KB");
  assert.equal(attachmentSizeLabel(1536 * 1024), "1.5 MB");
  assert.equal(attachmentSizeLabel(2 * 1024 * 1024, "ZIP · 80 KB"), "2 MB");
  assert.equal(attachmentSizeLabel(undefined, "PDF · 1,2 MB"), "1,2 MB");
  assert.equal(attachmentSizeLabel(undefined, "sem tamanho"), undefined);
});

test("attachmentFriendlyMeta fixes wrong legacy meta and combines type + size", () => {
  assert.equal(
    attachmentFriendlyMeta({ name: "CIOP.gp", meta: "ZIP · 80 KB" }),
    "GP · 80 KB",
  );
  assert.equal(
    attachmentFriendlyMeta({
      name: "relatorio.docx",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      sizeBytes: 2 * 1024 * 1024,
      meta: "application/vnd.openxmlformats-officedocument.wordprocessingml.document · 1 KB",
    }),
    "DOCX · 2 MB",
  );
  assert.equal(attachmentFriendlyMeta({ name: "notas.txt", meta: "TXT · 4 KB" }), "TXT · 4 KB");
  assert.equal(attachmentFriendlyMeta({ name: "CIOP.gp", meta: "" }), "GP");
});

test("attachmentCategory picks the icon family", () => {
  assert.equal(attachmentCategory({ name: "CIOP.gp" }), "document");
  assert.equal(attachmentCategory({ name: "backup.zip" }), "archive");
  assert.equal(attachmentCategory({ name: "voz.ogg", mimeType: "audio/ogg" }), "audio");
  assert.equal(attachmentCategory({ name: "clip.mp4", mimeType: "video/mp4" }), "video");
  assert.equal(attachmentCategory({ name: "folha.xlsx" }), "spreadsheet");
  assert.equal(attachmentCategory({ name: "dados.json" }), "code");
});

test("isAttachmentPlaceholderText matches attachment names with or without brackets", () => {
  const attachments = [{ name: "CIOP.gp" }, { name: "Relatorio Final.docx" }];
  assert.equal(isAttachmentPlaceholderText("CIOP.gp", attachments), true);
  assert.equal(isAttachmentPlaceholderText("  [ciop.gp]  ", attachments), true);
  assert.equal(isAttachmentPlaceholderText("Relatorio Final.docx", attachments), true);
  assert.equal(isAttachmentPlaceholderText("[RELATORIO FINAL.DOCX]", attachments), true);
  assert.equal(isAttachmentPlaceholderText("legenda real", attachments), false);
  assert.equal(isAttachmentPlaceholderText("CIOP.gp — versão final", attachments), false);
  // Placeholder órfão (sem anexos): só `[ficheiro.ext]`.
  assert.equal(isAttachmentPlaceholderText("[CIOP.gp]", []), true);
  assert.equal(isAttachmentPlaceholderText("[nota]", []), false);
  assert.equal(isAttachmentPlaceholderText("CIOP.gp", undefined), false);
  assert.equal(isAttachmentPlaceholderText("", attachments), false);
});

test("displayMessageText hides placeholders but preserves real captions", () => {
  const attachments = [{ name: "CIOP.gp" }];
  assert.equal(displayMessageText({ text: "CIOP.gp", attachments }), undefined);
  assert.equal(displayMessageText({ text: "[CIOP.gp]", attachments }), undefined);
  assert.equal(displayMessageText({ text: "   ", attachments }), undefined);
  assert.equal(displayMessageText({ text: "[CIOP.gp]", attachments: [] }), undefined);
  assert.equal(displayMessageText({ text: "segue o ficheiro", attachments }), "segue o ficheiro");
  assert.equal(displayMessageText({ text: "  legenda  ", attachments }), "  legenda  ");
});

test("carryAttachmentMetadata preserves local image dimensions and preview when the bridge echo omits them", () => {
  const local = {
    name: "foto.png",
    meta: "PNG · 200 KB",
    kind: "image",
    mimeType: "image/png",
    sizeBytes: 204800,
    width: 600,
    height: 1200,
    url: "blob:local-preview",
  };
  // Eco típico da bridge: sem dimensões, sem kind e sem URL local.
  const echo = { name: "foto.png", meta: "PNG · 200 KB", mimeType: "image/png" };
  const carried = carryAttachmentMetadata(echo, local);
  assert.deepEqual(carried, {
    name: "foto.png",
    meta: "PNG · 200 KB",
    mimeType: "image/png",
    kind: "image",
    sizeBytes: 204800,
    width: 600,
    height: 1200,
    url: "blob:local-preview",
  });
  // O que a bridge devolve ganha quando existe (URL própria, novas dimensões).
  const remote = {
    ...echo,
    width: 300,
    height: 300,
    url: "/media/abc",
  };
  assert.deepEqual(carryAttachmentMetadata(remote, local), {
    ...remote,
    kind: "image",
    sizeBytes: 204800,
  });
  // Sem nada a completar devolve a mesma referência.
  const complete = { ...local, url: "/media/abc" };
  assert.equal(carryAttachmentMetadata(complete, local), complete);
  assert.equal(carryAttachmentMetadata(echo), echo);
  // kind genérico "file" da bridge não apaga o kind específico local.
  assert.equal(carryAttachmentMetadata({ ...echo, kind: "file" }, local).kind, "image");
  // Um kind explícito mais específico da bridge ganha.
  assert.equal(carryAttachmentMetadata({ ...echo, kind: "video" }, local).kind, "video");
});

test("carryAttachmentMetadata preserves voice metadata and sticker kind", () => {
  const voice = {
    name: "voz.ogg",
    meta: "OGG · 4 KB",
    kind: "voice",
    mimeType: "audio/ogg",
    durationMs: 4200,
    waveform: [0.2, 0.8, 0.4],
    sizeBytes: 4096,
  };
  const carriedVoice = carryAttachmentMetadata(
    { name: "voz.ogg", meta: "OGG · 4 KB", mimeType: "audio/ogg" },
    voice,
  );
  assert.equal(carriedVoice.kind, "voice");
  assert.equal(carriedVoice.durationMs, 4200);
  assert.deepEqual(carriedVoice.waveform, [0.2, 0.8, 0.4]);
  assert.equal(carriedVoice.sizeBytes, 4096);

  const sticker = { name: "gato.webp", meta: "WEBP · 20 KB", kind: "sticker", mimeType: "image/webp" };
  assert.equal(
    carryAttachmentMetadata({ name: "gato.webp", meta: "WEBP · 20 KB" }, sticker).kind,
    "sticker",
  );
});

test("mergeAttachmentMetadata aligns attachments by index and falls back to name", () => {
  const local = [
    { name: "a.png", meta: "PNG · 1 KB", kind: "image", mimeType: "image/png", width: 600, height: 1200, url: "blob:a" },
    { name: "b.pdf", meta: "PDF · 2 KB", mimeType: "application/pdf", sizeBytes: 2048 },
  ];
  const merged = mergeAttachmentMetadata(
    [
      { name: "a.png", meta: "PNG · 1 KB", url: "/media/a" },
      { name: "b.pdf", meta: "PDF · 2 KB" },
    ],
    local,
  );
  assert.deepEqual(merged[0], {
    name: "a.png",
    meta: "PNG · 1 KB",
    url: "/media/a",
    kind: "image",
    mimeType: "image/png",
    width: 600,
    height: 1200,
  });
  assert.equal(merged[1].sizeBytes, 2048);
  // Lista remota mais curta: o anexo alinha pelo nome, não pelo índice.
  const fewer = mergeAttachmentMetadata(
    [{ name: "b.pdf", meta: "PDF · 2 KB" }],
    local,
  );
  assert.equal(fewer[0].sizeBytes, 2048);
  // Anexo novo sem contraparte local fica como veio.
  const extended = mergeAttachmentMetadata(
    [
      { name: "a.png", meta: "PNG · 1 KB" },
      { name: "b.pdf", meta: "PDF · 2 KB" },
      { name: "c.txt", meta: "TXT · 1 KB" },
    ],
    local,
  );
  assert.equal(extended[0].width, 600);
  assert.equal(extended[1].sizeBytes, 2048);
  assert.equal(extended[2].sizeBytes, undefined);
  assert.equal(mergeAttachmentMetadata(undefined, local), local);
});
