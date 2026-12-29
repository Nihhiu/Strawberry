import type { ReactNode } from "react";
import { cn } from "../../lib/cn";
import { parsePhoneDisplay, phoneCountryName } from "../../lib/phone";
import { useProfileStore } from "../../lib/profile";

/**
 * Renders a standalone phone number with its country flag. Plain text (names,
 * IDs, numbers with extra text) is left untouched. The flag is a bundled SVG
 * (flag-icons) so it also renders on Windows, where Unicode flag emoji don't.
 * The raw value is kept verbatim for copy/selection/ARIA.
 */
export function PhoneText({ value, className }: { value: string; className?: string }) {
  const language = useProfileStore((s) => s.language);
  const phone = parsePhoneDisplay(value);
  if (!phone) return <span className={className}>{value}</span>;

  const country = phoneCountryName(phone.country, language) ?? phone.country;
  return (
    <span className={cn("phone-text", className)} title={country}>
      <span aria-hidden="true" className={cn("phone-flag fi", `fi-${phone.flag}`)} />
      {value}
      <span className="sr-only"> ({country})</span>
    </span>
  );
}

const PHONE_IN_TEXT = /(?<![\w+])\+\d[\d\s().-]*\d/g;

/**
 * Mantém uma frase traduzida intacta e aplica a bandeira apenas aos números
 * internacionais válidos lá dentro (ex.: "… está a escrever").
 */
export function WithPhoneFlags({ text }: { text: string }) {
  const nodes: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(PHONE_IN_TEXT)) {
    const index = match.index ?? 0;
    const candidate = match[0];
    if (!parsePhoneDisplay(candidate)) continue;
    if (index > last) nodes.push(text.slice(last, index));
    nodes.push(<PhoneText key={`${index}-${candidate}`} value={candidate} />);
    last = index + candidate.length;
  }
  if (last === 0) return <>{text}</>;
  if (last < text.length) nodes.push(text.slice(last));
  return <>{nodes}</>;
}
