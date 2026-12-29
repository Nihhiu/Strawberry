import assert from "node:assert/strict";
import { memberContactInfo } from "./memberInfo.ts";

// WhatsApp: PN vira contacto legível; LID fica como identificador.
const wa = memberContactInfo("351910354785@s.whatsapp.net", [
  "97371337810077@lid",
  "351910354785:4@s.whatsapp.net",
]);
assert.equal(wa.contact, "+351910354785");
assert.deepEqual(wa.ids, ["97371337810077@lid"]);

// LID sem PN conhecido: só identificador, sem inventar contacto.
const lid = memberContactInfo("97371337810077@lid", []);
assert.equal(lid.contact, null);
assert.deepEqual(lid.ids, ["97371337810077@lid"]);

// Outros providers: id genérico preservado, sem duplicar aliases iguais.
const generic = memberContactInfo("sip:ana@example.org", ["sip:ana@example.org", "ana"]);
assert.equal(generic.contact, null);
assert.deepEqual(generic.ids, ["sip:ana@example.org", "ana"]);

assert.deepEqual(memberContactInfo("", []), { contact: null, ids: [] });
console.log("memberInfo: OK");
