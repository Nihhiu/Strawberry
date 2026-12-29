import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { useI18n } from "../../../lib/i18n";
import type { Conversation } from "../../../lib/providers/types";
import { ConversationAvatar } from "../ChatAvatars";
import { IconButton } from "../../ui/Button";
import { Input } from "../../ui/Input";
import { PhoneText, WithPhoneFlags } from "../../ui/PhoneText";

/**
 * Seletor pesquisável para «Associar conversa»: lista as outras conversas DM
 * (nunca grupos) que ainda não pertencem a esta pessoa. Conversas noutra
 * plataforma aparecem primeiro — o objetivo é juntar a mesma pessoa entre
 * plataformas. Conversas já ligadas a outra pessoa aparecem com essa indicação
 * e, ao escolher, as duas pessoas são fundidas.
 */
export function ContactLinkPicker({
  current,
  candidates,
  personNameByConversation,
  onPick,
  onClose,
}: {
  current: Conversation;
  candidates: readonly Conversation[];
  /** Nome visível da pessoa de cada conversa já ligada (para a dica «Em …»). */
  personNameByConversation: ReadonlyMap<string, string>;
  onPick: (other: Conversation) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();

  const rows = useMemo(() => {
    const list = candidates.filter((c) => c.id !== current.id && c.kind === "dm");
    const filtered = q
      ? list.filter((c) =>
          `${c.title} ${c.platformName} ${c.subtitle ?? ""}`.toLowerCase().includes(q),
        )
      : list;
    return [...filtered].sort((a, b) => {
      const aOtherPlatform = a.platformId !== current.platformId ? 0 : 1;
      const bOtherPlatform = b.platformId !== current.platformId ? 0 : 1;
      return aOtherPlatform - bOtherPlatform || b.sortKey - a.sortKey;
    });
  }, [candidates, current.id, current.platformId, q]);

  return (
    <div className="mt-2 rounded-[14px] border border-line bg-inset/40 p-2">
      <div className="flex items-center justify-between gap-2 pb-1.5 pl-1">
        <h3 className="text-[12px] font-semibold text-ink-secondary">{t("people.pickerTitle")}</h3>
        <IconButton variant="ghost" size="sm" aria-label={t("chat.close")} onClick={onClose}>
          <X />
        </IconButton>
      </div>
      <Input
        inputSize="sm"
        leading={<Search />}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t("people.pickerSearchPlaceholder")}
        aria-label={t("people.pickerSearchAria")}
        wrapperClassName="rounded-[12px]"
      />
      {rows.length === 0 ? (
        <p className="px-1 pb-1 pt-3 text-[11.5px] leading-snug text-ink-muted">
          {q ? t("people.pickerEmptyQuery") : t("people.pickerEmpty")}
        </p>
      ) : (
        <ul className="mt-1.5 max-h-[264px] space-y-0.5 overflow-y-auto">
          {rows.map((c) => {
            const personName = personNameByConversation.get(c.id);
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => onPick(c)}
                  className="focus-aura flex w-full items-center gap-2.5 rounded-[10px] px-1.5 py-1.5 text-left transition-colors hover:bg-inset"
                >
                  <ConversationAvatar
                    conversation={c}
                    size="sm"
                    badgeSize={12}
                    ringClassName="border-panel"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-medium leading-tight text-ink">
                      <PhoneText value={c.title} />
                    </span>
                    <span className="mt-0.5 block truncate text-[10.5px] leading-tight text-ink-muted">
                      {c.platformName}
                      {personName ? (
                        <WithPhoneFlags text={` · ${t("people.pickerInPerson", { name: personName })}`} />
                      ) : (
                        ""
                      )}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
