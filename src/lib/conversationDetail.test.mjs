import assert from "node:assert/strict";
import { conversationDetail } from "./conversationDetail.ts";

const conv = (platformName, subtitle) => ({
  id: "x",
  providerId: "simulator",
  externalId: "x",
  platformId: platformName.toLowerCase(),
  platformName,
  title: "Ana Martins",
  initials: "AM",
  kind: "dm",
  unread: 0,
  priority: false,
  archived: false,
  groupLabel: "Today",
  lastPreview: "",
  lastAtLabel: "10:46",
  sortKey: 1,
  capabilities: [],
  subtitle,
});

// Prefixo da plataforma é removido, contexto mantido.
assert.equal(conversationDetail(conv("WhatsApp", "WhatsApp · online")), "");
assert.equal(conversationDetail(conv("WhatsApp", "WhatsApp · Brand Lead, Lisbon")), "Brand Lead, Lisbon");
assert.equal(conversationDetail(conv("Signal", "Signal · online")), "");
assert.equal(conversationDetail(conv("Signal", "Signal · offline")), "");
assert.equal(conversationDetail(conv("Signal", "Signal · grupo"), "Grupo"), "Grupo");
assert.equal(conversationDetail(conv("Slack", "Slack - group"), "Group"), "Group");

// Subtitles que são só o nome da plataforma não produzem contexto.
assert.equal(conversationDetail(conv("WhatsApp", "WhatsApp")), "");
assert.equal(conversationDetail(conv("WhatsApp", undefined)), "");
assert.equal(conversationDetail(conv("WhatsApp", "")), "");

// Contexto sem prefixo da plataforma passa intacto (ex.: Messenger @username).
assert.equal(conversationDetail(conv("Messenger", "@tiago_dev")), "@tiago_dev");
assert.equal(conversationDetail(conv("Strawberry", "Only you")), "Only you");

console.log("conversationDetail: OK");
