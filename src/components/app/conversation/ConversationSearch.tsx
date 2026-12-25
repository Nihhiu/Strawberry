import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowDown, ArrowUp, Info, Loader2, Search, X } from "lucide-react";
import { cn } from "../../../lib/cn";
import { useI18n } from "../../../lib/i18n";
import type { Conversation, Message } from "../../../lib/providers/types";
import { useAppStore } from "../../../lib/store";
import { IconButton } from "../../ui/Button";
import { Input } from "../../ui/Input";
import { Tooltip } from "../../ui/Tooltip";
import { HighlightedMessageText } from "../chat/HighlightedMessageText";
import { messageMetaLabel } from "../chat/MessageMeta";

export const IS_MAC =
  typeof navigator !== "undefined" && /mac|iphone|ipad|ipod/i.test(navigator.platform);
export const SEARCH_SHORTCUT = IS_MAC ? "Meta+F" : "Control+F";

/** Remove diacríticos e normaliza caixa para pesquisa "ação" ≈ "acao". */
function normalizeSearchText(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export interface SearchHit {
  messageId: string;
  /** Intervalos [início, fim) em índices UTF-16 do texto original. */
  ranges: Array<[number, number]>;
}

/** Calcula todas as ocorrências por mensagem, preservando os índices do texto
 *  original para realçar sem alterar caracteres acentuados ou emoji. */
function findSearchHits(messages: Message[], query: string): SearchHit[] {
  const q = normalizeSearchText(query.trim());
  if (!q) return [];
  const hits: SearchHit[] = [];
  for (const message of messages) {
    if (message.deleted || message.text === "[mensagem apagada]" || !message.text) continue;
    let normalized = "";
    const map: number[] = [];
    let offset = 0;
    for (const ch of Array.from(message.text)) {
      const n = normalizeSearchText(ch);
      for (let k = 0; k < n.length; k++) {
        normalized += n[k];
        map.push(offset);
      }
      offset += ch.length;
    }
    map.push(offset);
    const ranges: Array<[number, number]> = [];
    let from = 0;
    for (;;) {
      const start = normalized.indexOf(q, from);
      if (start < 0) break;
      const end = start + q.length;
      ranges.push([map[start], map[end]]);
      from = start + Math.max(1, q.length);
    }
    if (ranges.length > 0) hits.push({ messageId: message.id, ranges });
  }
  return hits;
}

/** Recorta o texto à volta da primeira ocorrência para o snippet da lista. */
function buildSearchSnippet(
  text: string,
  ranges: Array<[number, number]>,
  maxLength = 150,
): { text: string; ranges: Array<[number, number]> } {
  const first = ranges[0]?.[0] ?? 0;
  const start = Math.max(0, Math.min(first - 32, Math.max(0, text.length - maxLength)));
  const end = Math.min(text.length, start + maxLength);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < text.length ? "…" : "";
  const sliced = ranges
    .filter(([s, e]) => s >= start && e <= end)
    .map(([s, e]) => [s - start + prefix.length, e - start + prefix.length] as [number, number]);
  return { text: `${prefix}${text.slice(start, end)}${suffix}`, ranges: sliced };
}

interface UseConversationSearchOptions {
  messages: Message[];
  conversationId: string;
  canSearchExtension: boolean;
  scrollRef: RefObject<HTMLDivElement | null>;
  reduceMotion: boolean;
  /** Chamado ao abrir a pesquisa (ex.: fechar o drawer de contacto). */
  onBeforeOpen?: () => void;
}

/** Pesquisa na conversa (local + extensão, Bridge v1.3) e navegação nos
 *  resultados. Mantém o realce e o scroll da conversa sob o mesmo estado. */
export function useConversationSearch({
  messages,
  conversationId,
  canSearchExtension,
  scrollRef,
  reduceMotion,
  onBeforeOpen,
}: UseConversationSearchOptions) {
  const searchConversation = useAppStore((s) => s.searchConversation);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchActive, setSearchActive] = useState(0);
  const [searchSource, setSearchSource] = useState<"local" | "extension">("local");
  const [searchFallback, setSearchFallback] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchRemoteTotal, setSearchRemoteTotal] = useState<number | null>(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchListRef = useRef<HTMLDivElement>(null);
  const searchSeqRef = useRef(0);
  const highlightTimerRef = useRef<number | undefined>(undefined);
  const beforeOpenRef = useRef(onBeforeOpen);
  beforeOpenRef.current = onBeforeOpen;

  const searchHits = useMemo(() => findSearchHits(messages, searchQuery), [messages, searchQuery]);
  /** Lista de resultados, mais recente primeiro (índice 0 = última ocorrência). */
  const searchResults = useMemo(() => [...searchHits].reverse(), [searchHits]);
  const activeResultIndex = Math.min(searchActive, Math.max(0, searchResults.length - 1));
  const activeHitIndex = searchHits.length - 1 - activeResultIndex;
  const searchTotal = searchRemoteTotal ?? searchHits.length;

  /** Ordinal da ocorrência ativa DENTRO de cada mensagem (para realce). */
  const activeOrdinalByMessage = useMemo(() => {
    const map = new Map<string, number>();
    let ordinal = 0;
    searchHits.forEach((hit, hitIndex) => {
      for (let i = 0; i < hit.ranges.length; i++) {
        if (hitIndex === activeHitIndex) map.set(hit.messageId, i);
        ordinal++;
      }
    });
    return map;
  }, [searchHits, activeHitIndex]);

  const hitsByMessage = useMemo(() => {
    const map = new Map<string, Array<[number, number]>>();
    for (const hit of searchHits) map.set(hit.messageId, hit.ranges);
    return map;
  }, [searchHits]);

  const messageById = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);

  useEffect(
    () => () => {
      window.clearTimeout(highlightTimerRef.current);
    },
    [],
  );

  /** Percorre a lista de resultados sem mover o chat (pré-visualiza o realce). */
  function selectResult(delta: number) {
    if (searchResults.length === 0) return;
    if (document.activeElement?.closest('[role="listbox"]')) {
      searchInputRef.current?.focus({ preventScroll: true });
    }
    setSearchActive((current) => {
      const count = searchResults.length;
      return ((current + delta) % count + count) % count;
    });
  }

  /** Navega até à mensagem selecionada e destaca-a na conversa. */
  function jumpToResult(index: number) {
    if (searchResults.length === 0) return;
    const wrapped = ((index % searchResults.length) + searchResults.length) % searchResults.length;
    setSearchActive(wrapped);
    const id = searchResults[wrapped].messageId;
    if (document.activeElement?.closest('[role="listbox"]')) {
      searchInputRef.current?.focus({ preventScroll: true });
    }
    window.clearTimeout(highlightTimerRef.current);
    setHighlightedMessageId(id);
    window.requestAnimationFrame(() => {
      const el = scrollRef.current?.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(id)}"]`);
      el?.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
    });
    highlightTimerRef.current = window.setTimeout(() => setHighlightedMessageId(null), 1800);
  }

  /** Atalhos do dock: funcionam com o foco no input ou em qualquer botão da lista. */
  function handleSearchKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeSearch();
    } else if (e.key === "Enter" && e.target instanceof HTMLButtonElement) {
      // Enter num botão do dock já ativa o clique nativo; não duplicar o salto.
      return;
    } else if (e.key === "Enter") {
      e.preventDefault();
      jumpToResult(activeResultIndex);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      selectResult(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      selectResult(-1);
    }
  }

  function openSearch() {
    beforeOpenRef.current?.();
    setSearchOpen(true);
    window.requestAnimationFrame(() => searchInputRef.current?.focus());
  }

  function closeSearch(restoreFocus = true) {
    setSearchOpen(false);
    setSearchQuery("");
    setSearchActive(0);
    setSearchFallback(false);
    setSearchLoading(false);
    setSearchRemoteTotal(null);
    setHighlightedMessageId(null);
    window.clearTimeout(highlightTimerRef.current);
    searchSeqRef.current++;
    if (restoreFocus) document.querySelector<HTMLButtonElement>("[data-search-trigger]")?.focus();
  }

  // Cmd/Ctrl+F abre a pesquisa da conversa (⌘K continua a ser da sidebar).
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        openSearch();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Consulta a bridge (quando declara `search`) com debounce; erros/501 caem
  // sempre para o estado local sem interromper a pesquisa.
  useEffect(() => {
    if (!searchOpen) return;
    const q = searchQuery.trim();
    const seq = ++searchSeqRef.current;
    if (q.length < 2) {
      setSearchLoading(false);
      setSearchFallback(false);
      setSearchRemoteTotal(null);
      setSearchSource(canSearchExtension ? "extension" : "local");
      return;
    }
    if (!canSearchExtension) {
      setSearchLoading(false);
      setSearchFallback(false);
      setSearchRemoteTotal(null);
      setSearchSource("local");
      return;
    }
    setSearchLoading(true);
    const timer = window.setTimeout(() => {
      void searchConversation(conversationId, q).then((outcome) => {
        if (seq !== searchSeqRef.current) return;
        setSearchLoading(false);
        setSearchSource(outcome.source);
        setSearchFallback(Boolean(outcome.fallback));
        setSearchRemoteTotal(outcome.total ?? null);
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchOpen, searchQuery, conversationId, canSearchExtension, searchConversation]);

  // Nova query começa no resultado mais recente, sem mover o chat: o utilizador
  // escolhe na lista (clique ou Enter) antes de navegar até à mensagem.
  useEffect(() => {
    setSearchActive(0);
  }, [searchQuery]);

  // Mantém o resultado ativo inteiro (incluindo o ring) visível na lista,
  // sem nunca mexer no scroll da conversa.
  useEffect(() => {
    const list = searchListRef.current;
    const option = list?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]');
    if (!list || !option) return;
    const margin = 6;
    const top = option.offsetTop;
    const bottom = top + option.offsetHeight;
    if (top - margin < list.scrollTop) list.scrollTop = Math.max(0, top - margin);
    else if (bottom + margin > list.scrollTop + list.clientHeight) {
      list.scrollTop = bottom + margin - list.clientHeight;
    }
  }, [activeResultIndex, searchResults.length, searchOpen]);

  // Clicar fora do dock fecha a pesquisa (sem roubar o foco para o header).
  useEffect(() => {
    if (!searchOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target?.closest("#conversation-search, [data-search-trigger]")) return;
      closeSearch(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchOpen]);

  return {
    open: searchOpen,
    query: searchQuery,
    setQuery: setSearchQuery,
    source: searchSource,
    fallback: searchFallback,
    loading: searchLoading,
    remoteTotal: searchRemoteTotal,
    total: searchTotal,
    hitCount: searchHits.length,
    results: searchResults,
    activeIndex: activeResultIndex,
    highlightedMessageId,
    hitsByMessage,
    activeOrdinalByMessage,
    messageById,
    inputRef: searchInputRef,
    listRef: searchListRef,
    openSearch,
    closeSearch,
    selectResult,
    jumpToResult,
    handleKeyDown: handleSearchKeyDown,
  };
}

export type ConversationSearchState = ReturnType<typeof useConversationSearch>;

/** Dock de pesquisa abaixo do header, alinhado à coluna das mensagens. */
export function ConversationSearchDock({
  search,
  conversation,
  selfLabel,
  columnClass,
  reduceMotion,
}: {
  search: ConversationSearchState;
  conversation: Conversation;
  selfLabel: string;
  columnClass: string;
  reduceMotion: boolean;
}) {
  const { t } = useI18n();
  const {
    open,
    query,
    setQuery,
    source,
    fallback,
    loading,
    remoteTotal,
    total,
    hitCount,
    results,
    activeIndex,
    messageById,
    inputRef,
    listRef,
    closeSearch,
    selectResult,
    jumpToResult,
    handleKeyDown,
  } = search;

  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          key="conversation-search"
          id="conversation-search"
          role="search"
          aria-label={t("chat.searchConversation")}
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: reduceMotion ? 0 : 0.18, ease: "easeOut" }}
          className="absolute inset-x-0 top-[72px] z-20 overflow-visible md:top-[88px]"
        >
          <div className={cn(columnClass, "pb-2 pt-2")}>
            <div
              className="rounded-[16px] border border-line bg-panel/95 px-2 py-1.5 shadow-card backdrop-blur-xl"
              onKeyDown={handleKeyDown}
            >
              <Input
                inputRef={inputRef}
                inputSize="sm"
                leading={<Search />}
                placeholder={t("chat.searchPlaceholder")}
                aria-label={t("chat.searchPlaceholder")}
                aria-keyshortcuts={SEARCH_SHORTCUT}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                trailing={
                  <div className="flex items-center gap-0.5 sm:gap-1.5">
                    <Tooltip
                      content={
                        source === "extension"
                          ? t("chat.searchSourceExtensionHint")
                          : t("chat.searchSourceLocalHint")
                      }
                    >
                      <span className="inline-flex h-6 items-center gap-1.5 rounded-full border border-line-soft bg-inset px-2 text-[10.5px] font-medium text-ink-secondary">
                        {loading ? (
                          <Loader2 className="size-3 animate-spin text-berry" aria-hidden />
                        ) : (
                          <span
                            aria-hidden
                            className={cn(
                              "size-1.5 rounded-full",
                              source === "extension" ? "bg-berry" : "bg-ink-muted",
                            )}
                          />
                        )}
                        <span className="hidden sm:inline">
                          {loading
                            ? t("chat.searchLoading")
                            : source === "extension"
                              ? t("chat.searchSourceExtension")
                              : t("chat.searchSourceLocal")}
                        </span>
                        <span className="sr-only sm:hidden">
                          {source === "extension"
                            ? t("chat.searchSourceExtension")
                            : t("chat.searchSourceLocal")}
                        </span>
                      </span>
                    </Tooltip>
                    {query.trim().length >= 2 && hitCount > 0 && (
                      <span
                        aria-live="polite"
                        className="shrink-0 rounded-[8px] bg-inset px-1.5 py-1 font-mono text-[10.5px] leading-none text-ink-secondary"
                      >
                        {t("chat.searchCounter", {
                          active: activeIndex + 1,
                          total,
                        })}
                      </span>
                    )}
                    <IconButton
                      variant="ghost"
                      size="sm"
                      tooltip={t("chat.searchPrev")}
                      aria-label={t("chat.searchPrev")}
                      disabled={results.length === 0}
                      onClick={() => selectResult(-1)}
                    >
                      <ArrowUp />
                    </IconButton>
                    <IconButton
                      variant="ghost"
                      size="sm"
                      tooltip={t("chat.searchNext")}
                      aria-label={t("chat.searchNext")}
                      disabled={results.length === 0}
                      onClick={() => selectResult(1)}
                    >
                      <ArrowDown />
                    </IconButton>
                    <IconButton
                      variant="ghost"
                      size="sm"
                      tooltip={t("chat.searchClose")}
                      aria-label={t("chat.searchClose")}
                      onClick={() => closeSearch()}
                    >
                      <X />
                    </IconButton>
                  </div>
                }
              />
              {query.trim().length >= 2 && results.length > 0 && (
                <div
                  ref={listRef}
                  role="listbox"
                  aria-label={t("chat.searchResults")}
                  className="relative mt-1.5 max-h-[280px] overflow-y-auto border-t border-line-soft px-1 pb-1.5 pt-1.5"
                >
                  {results.map((hit, index) => {
                    const message = messageById.get(hit.messageId);
                    if (!message) return null;
                    const snippet = buildSearchSnippet(message.text, hit.ranges);
                    const selected = index === activeIndex;
                    return (
                      <button
                        key={hit.messageId}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onClick={() => jumpToResult(index)}
                        className={cn(
                          "focus-aura flex w-full flex-col gap-0.5 rounded-[10px] px-2.5 py-2 text-left transition-colors duration-150",
                          selected ? "bg-inset ring-1 ring-berry/30" : "hover:bg-inset",
                        )}
                      >
                        <span className="flex items-center justify-between gap-2 text-[11px] leading-none">
                          <span className="truncate font-semibold text-ink">
                            {message.side === "out" ? selfLabel : message.authorName}
                          </span>
                          <span className="shrink-0 font-mono text-[10px] text-ink-muted">
                            {messageMetaLabel(message.atLabel, conversation.platformName)}
                          </span>
                        </span>
                        <span className="line-clamp-2 text-[12px] leading-snug text-ink-secondary">
                          <HighlightedMessageText
                            text={snippet.text}
                            ranges={snippet.ranges}
                            activeOrdinal={selected ? 0 : undefined}
                          />
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              {(fallback ||
                (remoteTotal != null && remoteTotal > hitCount) ||
                (query.trim().length >= 2 &&
                  hitCount === 0 &&
                  !loading) ||
                (query.trim().length >= 2 &&
                  results.length > 0 &&
                  !fallback &&
                  !(remoteTotal != null && remoteTotal > hitCount))) && (
                <div
                  aria-live="polite"
                  className="flex items-center gap-1.5 px-3 pb-0.5 pt-1.5 text-[11.5px] leading-snug text-ink-muted"
                >
                  {fallback ? (
                    <>
                      <Info className="size-3.5 shrink-0 text-warning" aria-hidden />
                      <span>{t("chat.searchFallbackHint")}</span>
                    </>
                  ) : remoteTotal != null && remoteTotal > hitCount ? (
                    <>
                      <Info className="size-3.5 shrink-0" aria-hidden />
                      <span>
                        {t("chat.searchRemoteMore", {
                          total: remoteTotal,
                          loaded: hitCount,
                        })}
                      </span>
                    </>
                  ) : results.length > 0 ? (
                    <span>{t("chat.searchJumpHint")}</span>
                  ) : (
                    <span>{t("chat.searchNoResults", { query: query.trim() })}</span>
                  )}
                </div>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
