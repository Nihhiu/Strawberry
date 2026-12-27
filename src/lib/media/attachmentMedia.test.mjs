import test from "node:test";
import assert from "node:assert/strict";
import {
  isMediaProxyUrl,
  mediaProxyUrl,
  parseMediaProxyUrl,
  rewriteMessageMediaUrls,
  peekResolvedMediaUrl,
  clearResolvedMediaUrls,
} from "./attachmentMedia.ts";

test("mediaProxyUrl rewrites only relative /media paths", () => {
  const url = mediaProxyUrl("com.strawberry.whatsapp", "/media/wa-abc123");
  assert.equal(url, "sbmedia://com.strawberry.whatsapp/wa-abc123");
  assert.equal(isMediaProxyUrl(url), true);
  assert.deepEqual(parseMediaProxyUrl(url), {
    accountId: "com.strawberry.whatsapp",
    mediaId: "wa-abc123",
  });
  const data = "data:image/png;base64,AA==";
  assert.equal(mediaProxyUrl("a", data), data);
  assert.equal(mediaProxyUrl("a", "https://example.test/x.png"), "https://example.test/x.png");
  assert.equal(mediaProxyUrl("a", undefined), undefined);
});

test("parseMediaProxyUrl decodes encoded ids and account ids", () => {
  const url = mediaProxyUrl("acc:1/x", "/media/wa%2Fwith%20space");
  assert.deepEqual(parseMediaProxyUrl(url), {
    accountId: "acc:1/x",
    mediaId: "wa%2Fwith%20space",
  });
  assert.equal(parseMediaProxyUrl("https://x/media/1"), null);
  assert.equal(parseMediaProxyUrl("sbmedia://only-account"), null);
});

test("rewriteMessageMediaUrls preserves message reference when nothing changes", () => {
  const msg = {
    id: "m1",
    conversationId: "c1",
    attachments: [
      { name: "a.jpg", meta: "1 MB", kind: "image", url: "/media/wa-1" },
      { name: "already", meta: "1 MB", kind: "image", url: "data:image/png;base64,AA==" },
    ],
  };
  const out = rewriteMessageMediaUrls("acc", msg);
  assert.notEqual(out, msg);
  assert.equal(out.attachments[0].url, "sbmedia://acc/wa-1");
  assert.equal(out.attachments[1], msg.attachments[1]);
  const same = rewriteMessageMediaUrls("acc", out);
  assert.equal(same, out);
  const plain = { id: "m2", text: "hi" };
  assert.equal(rewriteMessageMediaUrls("acc", plain), plain);
});

test("resolved media cache only returns cached asset URLs", () => {
  clearResolvedMediaUrls();
  assert.equal(peekResolvedMediaUrl("sbmedia://acc/wa-1"), undefined);
  clearResolvedMediaUrls("acc");
});
