import { parsePhoneNumberFromString } from "libphonenumber-js/min";

/** International number display metadata resolved from the full dialable value. */
export interface PhoneDisplay {
  /** ISO 3166-1 alpha-2 country code resolved by libphonenumber. */
  country: string;
  /** Country code whose bundled SVG flag exists in flag-icons. */
  flag: string;
  /** Country calling code, without the leading `+`. */
  callingCode: string;
}

// Countries without their own flag-icons asset reuse the closest available one.
const FLAG_ALIASES: Record<string, string> = {
  AC: "sh",
  TA: "sh",
};

// Only standalone international numbers: reject names, labels with extra text,
// and local numbers (without `+`) that could be mistaken for a country code.
const INTERNATIONAL_PHONE = /^\s*\+\d[\d\s().-]*\d\s*$/;

/**
 * Identify the country of a phone number string. Returns null unless the
 * entire value is a valid international number with a resolvable country, so
 * ordinary conversation names / IDs keep rendering unchanged.
 */
export function parsePhoneDisplay(value: string | null | undefined): PhoneDisplay | null {
  if (!value || !INTERNATIONAL_PHONE.test(value)) return null;

  let parsed;
  try {
    parsed = parsePhoneNumberFromString(value.trim());
  } catch {
    return null;
  }
  if (!parsed || !parsed.isValid() || !parsed.country) return null;

  const country = parsed.country;
  return {
    country,
    flag: FLAG_ALIASES[country] ?? country.toLowerCase(),
    callingCode: parsed.countryCallingCode,
  };
}

/** Localized country name for tooltips / accessible labels. */
export function phoneCountryName(country: string, language: string): string | undefined {
  try {
    const names = new Intl.DisplayNames([language], { type: "region" });
    return names.of(country);
  } catch {
    return undefined;
  }
}
