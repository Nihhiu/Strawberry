// Testes da contagem de não lidas para o badge do ícone do SO.
// Corre com: node --test src/lib/appBadgeCount.test.mjs
import assert from "node:assert/strict";
import { computeAppBadgeCount } from "./appBadgeCount.ts";

const base = {
  hiddenConversationIds: [],
  conversationArchiveOverrides: {},
  unreadConversationIds: [],
};

const conv = (id, unread, archived = false) => ({ id, archived, unread });

// Soma mensagens (não chats), ignora arquivadas e removidas localmente.
assert.equal(
  computeAppBadgeCount({
    ...base,
    conversations: [
      conv("a", 3),
      conv("b", 2),
      conv("c", 9, true),
      conv("d", 7),
    ],
    hiddenConversationIds: ["d"],
  }),
  5,
);

// Override de arquivo e marcação explícita de «não lida» (0 -> 1).
assert.equal(
  computeAppBadgeCount({
    ...base,
    conversations: [conv("a", 4, true), conv("b", 0)],
    conversationArchiveOverrides: { a: false },
    unreadConversationIds: ["b"],
  }),
  5,
);

// Override de unarchive não revive conversas arquivadas por override.
assert.equal(
  computeAppBadgeCount({
    ...base,
    conversations: [conv("a", 4), conv("b", 1, true)],
    conversationArchiveOverrides: { a: true, b: false },
  }),
  1,
);

// Sem não lidas => 0 (limpa o badge).
assert.equal(computeAppBadgeCount({ ...base, conversations: [conv("a", 0)] }), 0);
