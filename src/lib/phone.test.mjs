import assert from "node:assert/strict";
import { parsePhoneDisplay, phoneCountryName } from "./phone.ts";

const phone = (value) => parsePhoneDisplay(value);

// Portuguese-speaking countries.
assert.deepEqual(phone("+351910354785"), { country: "PT", flag: "pt", callingCode: "351" });
assert.deepEqual(phone("+244923000000"), { country: "AO", flag: "ao", callingCode: "244" });
assert.deepEqual(phone("+258840000000"), { country: "MZ", flag: "mz", callingCode: "258" });
assert.deepEqual(phone("+5511987654321"), { country: "BR", flag: "br", callingCode: "55" });

// Shared calling codes are disambiguated by the full number.
assert.deepEqual(phone("+14155552671"), { country: "US", flag: "us", callingCode: "1" });
assert.deepEqual(phone("+14165552671"), { country: "CA", flag: "ca", callingCode: "1" });
assert.deepEqual(phone("+79161234567"), { country: "RU", flag: "ru", callingCode: "7" });
assert.deepEqual(phone("+77012345678"), { country: "KZ", flag: "kz", callingCode: "7" });

// Formatting is accepted; raw value stays untouched for callers.
assert.deepEqual(phone("  +351 910 354 785 "), { country: "PT", flag: "pt", callingCode: "351" });
assert.deepEqual(phone("+1 (415) 555-2671"), { country: "US", flag: "us", callingCode: "1" });

// Countries without a dedicated flag-icons asset fall back to SH.
assert.deepEqual(phone("+290 8123"), { country: "TA", flag: "sh", callingCode: "290" });

// Invalid numbers, non-geographic codes, names and embedded numbers are ignored.
assert.equal(phone("+351123456789"), null);
assert.equal(phone("+80012345678"), null);
assert.equal(phone("+351 910 354 785 (trabalho)"), null);
assert.equal(phone("Contacto +351910354785"), null);
assert.equal(phone("351910354785"), null);
assert.equal(phone("Ana Martins"), null);
assert.equal(phone("+"), null);
assert.equal(phone(""), null);
assert.equal(phone(null), null);
assert.equal(phone(undefined), null);

// Localized country names via Intl.DisplayNames.
assert.equal(phoneCountryName("PT", "pt"), "Portugal");
assert.equal(phoneCountryName("US", "pt"), "Estados Unidos");
assert.equal(phoneCountryName("KZ", "pt"), "Cazaquistão");
assert.equal(phoneCountryName("PT", "en"), "Portugal");

console.log("phone: OK");
