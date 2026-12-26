import {
  Fragment,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
  type SyntheticEvent,
  type TextareaHTMLAttributes,
  type UIEvent,
} from "react";
import { Popover } from "radix-ui";
import {
  findFormattingSpans,
  getTextFormattingEscape,
  getTextFormattingRules,
  hasTextFormatting,
  type TextFormat,
  type TextFormatting,
} from "../../lib/formatting";
import { BookOpen, EyeOff } from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../lib/cn";
import { useI18n } from "../../lib/i18n";
import { areDictionariesReady, matchCase, suggestWords } from "../../lib/spellcheck/engine";
import { useSpellcheckStore } from "../../lib/spellcheck/store";
import type { Token } from "../../lib/spellcheck/tokenize";
import { Keycap } from "../ui/Keycap";
import { useSpellcheckIssues, useSpellcheckSettings } from "./useSpellcheck";

const HOVER_OPEN_DELAY_MS = 110;
const HOVER_CLOSE_DELAY_MS = 190;
/** A typed character that completes the word before it (space, newline, punctuation). */
const DELIMITER_CHAR = /[\s\p{P}]/u;

export interface SpellcheckedTextareaProps
  extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "defaultValue" | "onChange"> {
  value: string;
  onValueChange: (value: string) => void;
  textareaRef?: Ref<HTMLTextAreaElement>;
  onKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  onBlur?: (event: FocusEvent<HTMLTextAreaElement>) => void;
  onFocus?: (event: FocusEvent<HTMLTextAreaElement>) => void;
  onScroll?: (event: UIEvent<HTMLTextAreaElement>) => void;
  /**
   * Chamado no botão direito sobre uma seleção não vazia do textarea (ou de
   * uma palavra realçada). Devolver `true` significa que o clique foi tratado
   * (o menu nativo e o popover de ortografia não abrem).
   */
  onSelectionContextMenu?: (selection: {
    start: number;
    end: number;
    x: number;
    y: number;
  }) => boolean;
  /**
   * Chamado quando a seleção do textarea muda (`select`) ou um arrasto do
   * rato termina sobre o campo/espelho (`mouseup`, com `x`/`y` do rato).
   * Devolver `true` fecha o popover de ortografia (a seleção foi tratada,
   * ex.: abriu a toolbar de formatação).
   */
  onSelectionSettled?: (selection: {
    start: number;
    end: number;
    x?: number;
    y?: number;
  }) => boolean;
  /** Sintaxe declarada pela extensão; quando presente mostra preview rico. */
  formatting?: TextFormatting;
  /** Avisa o composer quando o popover de sugestões ortográficas abre/fecha. */
  onSpellOpenChange?: (open: boolean) => void;
}

interface OpenPopover {
  token: Token;
  suggestions: string[];
}

/**
 * Textarea with "quiet proofreading": an overlay mirror renders the same text
 * invisibly above the real field and frames every completed unknown word with
 * a delicate rounded red ring (rings/glows only — never a background fill, so
 * the real glyphs stay crisp ink). A suggestion popover opens above the word
 * on hover / tap / right-click, automatically when typing completes a flagged
 * word, or via Alt+ArrowDown / Ctrl+. Its primary suggestion sits at the bottom
 * (closest to the word); ↑/↓ follow that visual order and Tab accepts. Works
 * inside portalled dialogs too (the popover portals to `document.body` at
 * `z-[95]`).
 *
 * The real textarea keeps its ref, value flow and keyboard behaviour; all
 * extra props are forwarded to it. `className` is shared by the textarea and
 * the mirror so typography, padding and wrapping stay pixel-identical.
 */
export function SpellcheckedTextarea({
  value,
  onValueChange,
  textareaRef,
  onKeyDown,
  onBlur,
  onFocus,
  onScroll,
  onSelectionContextMenu,
  onSelectionSettled,
  onSpellOpenChange,
  onSelect,
  onContextMenu,
  className,
  formatting,
  placeholder,
  spellCheck = false,
  ...rest
}: SpellcheckedTextareaProps) {
  const { t } = useI18n();
  const { enabled, activeIds, personalWords, ignoredWords } = useSpellcheckSettings();
  const addPersonalWord = useSpellcheckStore((s) => s.addPersonalWord);
  const ignoreWord = useSpellcheckStore((s) => s.ignoreWord);

  const innerRef = useRef<HTMLTextAreaElement | null>(null);
  const mirrorInnerRef = useRef<HTMLDivElement | null>(null);
  const [mirrorWidth, setMirrorWidth] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);
  const [blurred, setBlurred] = useState(false);
  const [hasUserInput, setHasUserInput] = useState(false);

  const issues = useSpellcheckIssues({
    text: value,
    enabled,
    activeIds,
    personalWords,
    ignoredWords,
    finalizeAll: blurred,
    // Load dictionaries only after the user actually types non-empty text —
    // not on focus alone or for a programmatic/prefilled sample value.
    shouldLoad: enabled && hasUserInput && value.trim().length > 0,
  });

  // Latest values for callbacks invoked from timers / DOM handlers.
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const activeIdsRef = useRef(activeIds);
  activeIdsRef.current = activeIds;
  const issuesRef = useRef(issues);
  issuesRef.current = issues;
  const selectionContextMenuRef = useRef(onSelectionContextMenu);
  selectionContextMenuRef.current = onSelectionContextMenu;
  const selectionSettledRef = useRef(onSelectionSettled);
  selectionSettledRef.current = onSelectionSettled;

  // ---------------------------------------------------------------- refs ----
  const setTextareaRef = useCallback(
    (node: HTMLTextAreaElement | null) => {
      innerRef.current = node;
      if (typeof textareaRef === "function") textareaRef(node);
      else if (textareaRef && typeof textareaRef === "object") {
        (textareaRef as { current: HTMLTextAreaElement | null }).current = node;
      }
    },
    [textareaRef],
  );

  // -------------------------------------------------------------- popover ----
  const [open, setOpen] = useState(false);

  useEffect(() => {
    onSpellOpenChange?.(open);
  }, [open, onSpellOpenChange]);
  const [popover, setPopover] = useState<OpenPopover | null>(null);
  const [activeIndex, setActiveIndexState] = useState(0);
  const activeIndexRef = useRef(0);
  const openRef = useRef(false);
  const hoverOpenedRef = useRef(false);
  const popoverRef = useRef<OpenPopover | null>(null);
  const popoverElRef = useRef<HTMLDivElement | null>(null);
  const virtualAnchorRef = useRef<{ getBoundingClientRect: () => DOMRect } | null>(null);
  const openTimerRef = useRef<number | undefined>(undefined);
  const closeTimerRef = useRef<number | undefined>(undefined);
  const pendingCaretRef = useRef<number | null>(null);

  const setActiveIndex = useCallback((index: number) => {
    activeIndexRef.current = index;
    setActiveIndexState(index);
  }, []);

  const clearOpenTimer = useCallback(() => {
    window.clearTimeout(openTimerRef.current);
    openTimerRef.current = undefined;
  }, []);

  const clearCloseTimer = useCallback(() => {
    window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = undefined;
  }, []);

  const closePopover = useCallback(
    (restoreFocus = false) => {
      clearOpenTimer();
      clearCloseTimer();
      if (openRef.current) {
        openRef.current = false;
        hoverOpenedRef.current = false;
        setOpen(false);
      }
      if (restoreFocus) innerRef.current?.focus({ preventScroll: true });
    },
    [clearOpenTimer, clearCloseTimer],
  );

  const openFor = useCallback(
    (token: Token, span?: HTMLElement | null, viaHover = false) => {
      if (!enabledRef.current) return;
      // The token must still be flagged at the exact same range (a pending
      // hover timer could fire after a dictionary / draft change).
      const stillFlagged = issuesRef.current.some(
        (issue) =>
          issue.start === token.start && issue.end === token.end && issue.text === token.text,
      );
      if (!stillFlagged) return;
      const target =
        span ??
        mirrorInnerRef.current?.querySelector<HTMLElement>(
          `[data-spell-start="${token.start}"][data-spell-end="${token.end}"]`,
        ) ??
        null;
      if (!target) return;
      clearOpenTimer();
      clearCloseTimer();
      const suggestions = suggestWords(token.text, activeIdsRef.current).map((suggestion) =>
        matchCase(token.text, suggestion),
      );
      virtualAnchorRef.current = { getBoundingClientRect: () => target.getBoundingClientRect() };
      popoverRef.current = { token, suggestions };
      // Only hover-opened menus close when the pointer leaves them; click,
      // tap, keyboard and auto-opened ones stay until an explicit dismissal
      // (a stationary pointer can end up over a flipped popover by accident).
      hoverOpenedRef.current = viaHover;
      setPopover(popoverRef.current);
      setActiveIndex(0);
      openRef.current = true;
      setOpen(true);
    },
    [clearOpenTimer, clearCloseTimer, setActiveIndex],
  );

  const scheduleClose = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => closePopover(), HOVER_CLOSE_DELAY_MS);
  }, [clearCloseTimer, closePopover]);

  // Cleanup timers on unmount.
  useEffect(
    () => () => {
      window.clearTimeout(openTimerRef.current);
      window.clearTimeout(closeTimerRef.current);
    },
    [],
  );

  // Master switch off: drop any open suggestions immediately.
  useEffect(() => {
    if (!enabled) closePopover();
  }, [enabled, closePopover]);

  // Any draft change closes the popover (its offsets may be stale) and then, if
  // the change was real typing that just completed a flagged word with a
  // delimiter, opens the suggestions for that word (mouse-free flow). The
  // pending request is only ever set from a typing input event, never from
  // paste, programmatic updates, dictionary toggles or blur.
  const lastValueRef = useRef(value);
  const autoOpenRef = useRef<{ value: string; wordEnd: number } | null>(null);
  useEffect(() => {
    const valueChanged = lastValueRef.current !== value;
    if (valueChanged) {
      lastValueRef.current = value;
      if (openRef.current) closePopover();
    }
    const pending = autoOpenRef.current;
    if (!pending || pending.value !== value) return;
    if (!enabledRef.current) {
      autoOpenRef.current = null;
      return;
    }
    // Wait for the dictionaries on the very first keystrokes (issues arrive
    // later through the engine tick and re-run this effect).
    if (!areDictionariesReady(activeIdsRef.current)) return;
    autoOpenRef.current = null;
    const token = issues.find((issue) => issue.end === pending.wordEnd && issue.finalized);
    if (token) openFor(token);
  }, [value, issues, closePopover, openFor]);

  // A token that is no longer flagged (dictionary toggle, add/ignore) closes.
  useEffect(() => {
    const current = popoverRef.current;
    if (!openRef.current || !current) return;
    const stillFlagged = issues.some(
      (issue) =>
        issue.start === current.token.start &&
        issue.end === current.token.end &&
        issue.text === current.token.text,
    );
    if (!stillFlagged) closePopover();
  }, [issues, closePopover]);

  // After a suggestion replaces the token, refocus and land the caret after it.
  useEffect(() => {
    const caret = pendingCaretRef.current;
    if (caret === null) return;
    pendingCaretRef.current = null;
    const el = innerRef.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    const position = Math.min(caret, el.value.length);
    el.setSelectionRange(position, position);
  }, [value]);

  // ------------------------------------------------------ metrics / scroll ---
  const syncMetrics = useCallback((el: HTMLTextAreaElement) => {
    setScrollTop(el.scrollTop);
    // Mirror inner is the textarea's border box minus the scrollbar: clientWidth
    // (content + padding, no scrollbar) plus the horizontal borders it shares
    // via `className`. This keeps wrapped text aligned even when a scrollbar
    // appears or the field has its own border.
    const style = window.getComputedStyle(el);
    const borderX =
      (Number.parseFloat(style.borderLeftWidth) || 0) +
      (Number.parseFloat(style.borderRightWidth) || 0);
    const width = el.clientWidth + borderX;
    setMirrorWidth((previous) => (previous === width ? previous : width));
  }, []);

  useEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    const update = () => syncMetrics(el);
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [syncMetrics]);

  // Sync after the draft changes (typing can add/remove the textarea scrollbar).
  useEffect(() => {
    const el = innerRef.current;
    if (el) syncMetrics(el);
  }, [value, syncMetrics]);

  // ----------------------------------------------------------- applying ------
  const applySuggestion = useCallback(
    (suggestion: string) => {
      const current = popoverRef.current;
      const el = innerRef.current;
      if (!current || !el) return;
      const { token } = current;
      const draft = el.value;
      // Only replace when the exact token is still at the same offsets.
      if (draft.slice(token.start, token.end) !== token.text) {
        closePopover();
        return;
      }
      const replacement = matchCase(token.text, suggestion);
      const delta = replacement.length - (token.end - token.start);
      const selectionStart = el.selectionStart ?? token.end;
      // When the caret already sits after the trailing delimiter (e.g. after
      // auto-open on "gousto ") keep its position relative to the text so the
      // user can keep typing; when it is inside/at the end of the token, land
      // right after the replacement.
      const caret =
        selectionStart > token.end
          ? selectionStart + delta
          : token.start + replacement.length;
      const next = draft.slice(0, token.start) + replacement + draft.slice(token.end);
      pendingCaretRef.current = Math.max(0, Math.min(caret, next.length));
      closePopover();
      onValueChange(next);
    },
    [closePopover, onValueChange],
  );

  const handleAddToDictionary = useCallback(() => {
    const current = popoverRef.current;
    if (!current) return;
    const word = current.token.text;
    addPersonalWord(word);
    toast.success(t("spell.addedToast"), { description: word });
    closePopover(true);
  }, [addPersonalWord, closePopover, t]);

  const handleIgnore = useCallback(() => {
    const current = popoverRef.current;
    if (!current) return;
    ignoreWord(current.token.text);
    closePopover(true);
  }, [closePopover, ignoreWord]);

  // ------------------------------------------------------------ word events --
  const handleWordPointerEnter = useCallback(
    (event: PointerEvent<HTMLSpanElement>, token: Token) => {
      if (event.pointerType !== "mouse" || !enabledRef.current) return;
      clearCloseTimer();
      const current = popoverRef.current;
      if (
        openRef.current &&
        current &&
        current.token.start === token.start &&
        current.token.end === token.end
      ) {
        return;
      }
      clearOpenTimer();
      const span = event.currentTarget;
      openTimerRef.current = window.setTimeout(
        () => openFor(token, span, true),
        HOVER_OPEN_DELAY_MS,
      );
    },
    [clearCloseTimer, clearOpenTimer, openFor],
  );

  const handleWordPointerLeave = useCallback(
    (event: PointerEvent<HTMLSpanElement>) => {
      if (event.pointerType !== "mouse") return;
      const pendingOpen = openTimerRef.current !== undefined;
      clearOpenTimer();
      // Only hover-opened menus follow the pointer; click / tap / keyboard /
      // auto-opened ones stay until an explicit dismissal.
      if (pendingOpen) {
        // Left before the hover delay elapsed: still close a hover-opened
        // menu that was showing for the previous word.
        if (openRef.current && hoverOpenedRef.current) scheduleClose();
        return;
      }
      if (openRef.current && hoverOpenedRef.current) scheduleClose();
    },
    [clearOpenTimer, scheduleClose],
  );

  const handleWordClick = useCallback(
    (event: MouseEvent<HTMLSpanElement>, token: Token) => {
      event.preventDefault();
      event.stopPropagation();
      if (!enabledRef.current) return;
      openFor(token, event.currentTarget);
      // Keep the writing context: the textarea stays focused (caret untouched).
      const el = innerRef.current;
      if (el && document.activeElement !== el) el.focus({ preventScroll: true });
    },
    [openFor],
  );

  const trySelectionContextMenu = useCallback(
    (event: MouseEvent<HTMLElement>): boolean => {
      const handler = selectionContextMenuRef.current;
      const sourceEl = innerRef.current;
      if (!handler || !sourceEl) return false;
      const start = sourceEl.selectionStart ?? 0;
      const end = sourceEl.selectionEnd ?? 0;
      if (start === end || !sourceEl.value.slice(start, end).trim()) return false;
      if (!handler({ start, end, x: event.clientX, y: event.clientY })) return false;
      event.preventDefault();
      event.stopPropagation();
      closePopover();
      return true;
    },
    [closePopover],
  );

  const notifySelectionSettled = useCallback(
    (point?: { x: number; y: number }) => {
      const handler = selectionSettledRef.current;
      const sourceEl = innerRef.current;
      if (!handler || !sourceEl) return;
      const start = sourceEl.selectionStart ?? 0;
      const end = sourceEl.selectionEnd ?? 0;
      const handled = handler({ start, end, x: point?.x, y: point?.y });
      if (handled) closePopover();
    },
    [closePopover],
  );

  const handleTextareaSelect = useCallback(
    (event: SyntheticEvent<HTMLTextAreaElement>) => {
      onSelect?.(event);
      notifySelectionSettled();
    },
    [notifySelectionSettled, onSelect],
  );

  const handleSelectionMouseUp = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      notifySelectionSettled({ x: event.clientX, y: event.clientY });
    },
    [notifySelectionSettled],
  );

  const handleWordContextMenu = useCallback(
    (event: MouseEvent<HTMLSpanElement>, token: Token) => {
      if (trySelectionContextMenu(event)) return;
      event.preventDefault();
      event.stopPropagation();
      if (!enabledRef.current) return;
      openFor(token, event.currentTarget);
    },
    [openFor, trySelectionContextMenu],
  );

  const handleTextareaContextMenu = useCallback(
    (event: MouseEvent<HTMLTextAreaElement>) => {
      onContextMenu?.(event);
      if (event.defaultPrevented) return;
      trySelectionContextMenu(event);
    },
    [onContextMenu, trySelectionContextMenu],
  );

  const handlePopoverPointerEnter = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (event.pointerType === "mouse") clearCloseTimer();
    },
    [clearCloseTimer],
  );

  const handlePopoverPointerLeave = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (event.pointerType === "mouse" && hoverOpenedRef.current) scheduleClose();
    },
    [scheduleClose],
  );

  // -------------------------------------------------------- textarea events --
  const handleTextareaKeyDown = useCallback(
    (event: KeyboardEvent<HTMLTextAreaElement>) => {
      const current = popoverRef.current;
      if (openRef.current && current) {
        const count = current.suggestions.length;
        // Arrow keys always follow the VISUAL direction, whichever side the
        // popover opened on (Radix sets `data-side` on the content):
        // - above the word (side=top): primary (index 0) is the bottom row, so
        //   ArrowUp goes toward lower-ranked suggestions (index + 1);
        // - below the word (side=bottom): primary is the top row, so ArrowUp
        //   moves toward the primary (index - 1) and ArrowDown moves down
        //   toward lower-ranked suggestions (index + 1).
        const flipped = popoverElRef.current?.getAttribute("data-side") === "bottom";
        const upStep = flipped ? -1 : 1;
        if (event.key === "ArrowUp") {
          event.preventDefault();
          event.stopPropagation();
          if (count > 0) {
            setActiveIndex((activeIndexRef.current + upStep + count) % count);
          }
          return;
        }
        if (event.key === "ArrowDown") {
          event.preventDefault();
          event.stopPropagation();
          if (count > 0) {
            setActiveIndex((activeIndexRef.current - upStep + count) % count);
          }
          return;
        }
        if (event.key === "Tab") {
          if (event.shiftKey) {
            // Shift+Tab dismisses the menu and resumes normal focus traversal.
            closePopover();
          } else {
            // Tab accepts the active suggestion and keeps focus in the textarea.
            event.preventDefault();
            event.stopPropagation();
            const pick = current.suggestions[activeIndexRef.current];
            if (pick) applySuggestion(pick);
            else closePopover();
            return;
          }
        }
        if (event.key === "Enter") {
          // Enter never accepts: dismiss and let the composer's Enter run
          // (send on Enter, newline on Shift+Enter).
          closePopover();
          onKeyDown?.(event);
          return;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          closePopover();
          return;
        }
        if (
          event.key === "ArrowLeft" ||
          event.key === "ArrowRight" ||
          event.key === "Home" ||
          event.key === "End" ||
          event.key === "PageUp" ||
          event.key === "PageDown"
        ) {
          // Moving the caret away leaves the word's context: dismiss the menu.
          closePopover();
        }
      } else if (
        (event.altKey && event.key === "ArrowDown") ||
        (event.ctrlKey && (event.key === "." || event.code === "Period"))
      ) {
        if (!enabledRef.current) {
          // Spellcheck off: leave the shortcut alone.
        } else {
          const el = event.currentTarget;
          const caret = el.selectionStart ?? value.length;
          const candidates = issuesRef.current;
          const before = candidates
            .filter((token) => token.start < caret)
            .sort((a, b) => b.end - a.end)[0];
          const candidate = before ?? candidates[0];
          if (candidate) {
            event.preventDefault();
            event.stopPropagation();
            openFor(candidate);
            return;
          }
        }
      }
      onKeyDown?.(event);
    },
    [applySuggestion, closePopover, onKeyDown, openFor, setActiveIndex, value.length],
  );

  const handleTextareaChange = useCallback(
    (event: ChangeEvent<HTMLTextAreaElement>) => {
      const nextValue = event.currentTarget.value;
      const caret = event.currentTarget.selectionStart ?? nextValue.length;
      const native = event.nativeEvent as InputEvent;
      const inputType = native.inputType ?? "";
      const typedInsert =
        native.isComposing !== true &&
        (inputType === "insertText" ||
          inputType === "insertLineBreak" ||
          inputType === "insertParagraph");
      autoOpenRef.current = null;
      if (typedInsert && caret >= 1) {
        const inserted = inputType === "insertText" ? (native.data ?? "") : "\n";
        const lastChar = inserted.slice(-1);
        // Only a delimiter typed after a word can complete it; the word then
        // ends at the character right before the delimiter.
        if (lastChar && DELIMITER_CHAR.test(lastChar)) {
          autoOpenRef.current = { value: nextValue, wordEnd: caret - 1 };
        }
      }
      onValueChange(nextValue);
      if (nextValue.trim().length > 0) setHasUserInput(true);
    },
    [onValueChange],
  );

  const handleTextareaFocus = useCallback(
    (event: FocusEvent<HTMLTextAreaElement>) => {
      setBlurred(false);
      onFocus?.(event);
    },
    [onFocus],
  );

  const handleTextareaBlur = useCallback(
    (event: FocusEvent<HTMLTextAreaElement>) => {
      setBlurred(true);
      closePopover();
      onBlur?.(event);
    },
    [closePopover, onBlur],
  );

  const handleTextareaScroll = useCallback(
    (event: UIEvent<HTMLTextAreaElement>) => {
      syncMetrics(event.currentTarget);
      if (openRef.current) closePopover();
      onScroll?.(event);
    },
    [closePopover, onScroll, syncMetrics],
  );

  // ---------------------------------------------------------------- mirror ---
  const richPreview = hasTextFormatting(formatting);
  const mirrorContent: ReactNode[] = [];
  if (richPreview && value) {
    const spans = findFormattingSpans(value, formatting);
    const markerChars = new Array<boolean>(value.length).fill(false);
    const escapeChars = new Array<boolean>(value.length).fill(false);
    const charFormats = new Array<TextFormat[] | undefined>(value.length);
    const boundaries = new Set<number>([0, value.length]);
    const escapeChar = getTextFormattingEscape(formatting);
    if (escapeChar) {
      const escapable = new Set<string>();
      const rules = getTextFormattingRules(formatting);
      for (const rule of Object.values(rules)) {
        if (!rule) continue;
        if (rule.type === "wrap") {
          if (rule.start[0]) escapable.add(rule.start[0]);
          if (rule.end[0]) escapable.add(rule.end[0]);
        } else {
          const first = rule.prefix.trimStart()[0];
          if (first) escapable.add(first);
        }
      }
      for (let i = 0; i + 1 < value.length; i++) {
        if (value[i] === escapeChar && escapable.has(value[i + 1]!)) {
          escapeChars[i] = true;
          boundaries.add(i);
          boundaries.add(i + 1);
          if (i + 2 <= value.length) boundaries.add(i + 2);
          i++;
        }
      }
    }
    for (const span of spans) {
      for (const range of span.markerRanges) {
        const from = Math.max(0, range.start);
        const to = Math.min(value.length, range.end);
        for (let i = from; i < to; i++) markerChars[i] = true;
        boundaries.add(from);
        boundaries.add(to);
      }
      const from = Math.max(0, span.contentStart);
      const to = Math.min(value.length, span.contentEnd);
      for (let i = from; i < to; i++) {
        const list = charFormats[i] ?? (charFormats[i] = []);
        for (const format of span.formats) {
          if (!list.includes(format)) list.push(format);
        }
      }
      boundaries.add(from);
      boundaries.add(to);
    }
    if (enabled) {
      for (const token of issues) {
        if (token.start >= 0 && token.start <= value.length) boundaries.add(token.start);
        if (token.end >= 0 && token.end <= value.length) boundaries.add(token.end);
      }
    }
    const points = [...boundaries].sort((a, b) => a - b);

    let activeToken: Token | null = null;
    let activeNodes: ReactNode[] = [];
    const flushWord = () => {
      if (!activeToken) return;
      const token = activeToken;
      const isActive =
        open &&
        popover !== null &&
        popover.token.start === token.start &&
        popover.token.end === token.end;
      mirrorContent.push(
        <span
          key={`word-${token.start}-${token.end}`}
          data-spell-word=""
          data-spell-start={token.start}
          data-spell-end={token.end}
          data-active={isActive ? "true" : undefined}
          className="spell-word"
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => handleWordClick(event, token)}
          onContextMenu={(event) => handleWordContextMenu(event, token)}
          onPointerEnter={(event) => handleWordPointerEnter(event, token)}
          onPointerLeave={handleWordPointerLeave}
        >
          {activeNodes}
        </span>,
      );
      activeToken = null;
      activeNodes = [];
    };

    for (let p = 0; p + 1 < points.length; p++) {
      const from = points[p]!;
      const to = points[p + 1]!;
      if (to <= from) continue;
      const token = enabled
        ? (issues.find((item) => item.start <= from && item.end >= to) ?? null)
        : null;
      if (token !== activeToken) flushWord();
      activeToken = token;
      const slice = value.slice(from, to);
      let node: ReactNode;
      const formats = charFormats[from];
      if (escapeChars[from]) {
        node = (
          <span key={`e-${from}-${to}`} className="rich-escape">
            {slice}
          </span>
        );
      } else if (markerChars[from]) {
        node = (
          <span key={`m-${from}-${to}`} className="rich-marker">
            {slice}
          </span>
        );
      } else if (formats && formats.length > 0) {
        const classes = [
          formats.includes("quote") && "rich-quote",
          formats.includes("code") && "rich-code",
          formats.includes("strikethrough") && "rich-strike",
          formats.includes("italic") && "rich-italic",
          formats.includes("bold") && "rich-bold",
        ]
          .filter(Boolean)
          .join(" ");
        node = (
          <span
            key={`r-${from}-${to}`}
            className={classes}
            data-rich-from={from}
            data-rich-to={to}
            data-rich-formats={formats.join(" ")}
          >
            {slice}
          </span>
        );
      } else {
        node = <Fragment key={`p-${from}-${to}`}>{slice}</Fragment>;
      }
      if (activeToken) activeNodes.push(node);
      else mirrorContent.push(node);
    }
    flushWord();
  } else if (richPreview) {
    if (placeholder) {
      mirrorContent.push(
        <span key="placeholder" className="text-ink-muted">
          {placeholder}
        </span>,
      );
    }
  } else if (enabled && issues.length > 0) {
    let cursor = 0;
    for (const token of issues) {
      if (token.start < cursor) continue;
      if (token.start > cursor) {
        mirrorContent.push(
          <Fragment key={`text-${cursor}`}>{value.slice(cursor, token.start)}</Fragment>,
        );
      }
      const isActive =
        open &&
        popover !== null &&
        popover.token.start === token.start &&
        popover.token.end === token.end;
      mirrorContent.push(
        <span
          key={`word-${token.start}-${token.end}`}
          data-spell-word=""
          data-spell-start={token.start}
          data-spell-end={token.end}
          data-active={isActive ? "true" : undefined}
          className="spell-word"
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => handleWordClick(event, token)}
          onContextMenu={(event) => handleWordContextMenu(event, token)}
          onPointerEnter={(event) => handleWordPointerEnter(event, token)}
          onPointerLeave={handleWordPointerLeave}
        >
          {token.text}
        </span>,
      );
      cursor = token.end;
    }
    if (cursor < value.length) {
      mirrorContent.push(<Fragment key={`text-${cursor}`}>{value.slice(cursor)}</Fragment>);
    }
  } else {
    mirrorContent.push(<Fragment key="text">{value}</Fragment>);
  }
  // A trailing newline collapses in a block; the zero-width space keeps the
  // mirror's last line measurable like the textarea's.
  if (value.endsWith("\n")) {
    mirrorContent.push(<Fragment key="tail">{"\u200b"}</Fragment>);
  }

  const currentPopover = popover;
  const activeSuggestion =
    currentPopover && activeIndex >= 0 && activeIndex < currentPopover.suggestions.length
      ? currentPopover.suggestions[activeIndex]
      : undefined;

  return (
    <div className="relative" onMouseUp={handleSelectionMouseUp}>
      <textarea
        spellCheck={spellCheck}
        {...rest}
        placeholder={placeholder}
        ref={setTextareaRef}
        value={value}
        onChange={handleTextareaChange}
        onSelect={handleTextareaSelect}
        onKeyDown={handleTextareaKeyDown}
        onContextMenu={handleTextareaContextMenu}
        onFocus={handleTextareaFocus}
        onBlur={handleTextareaBlur}
        onScroll={handleTextareaScroll}
        className={cn(className, "relative", richPreview && "rich-textarea")}
      />

      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[1] select-none overflow-hidden"
        style={
          richPreview
            ? { caretColor: "transparent" }
            : { color: "transparent", caretColor: "transparent", WebkitTextFillColor: "transparent" }
        }
      >
        <div
          ref={mirrorInnerRef}
          className={cn(
            className,
            // The mirror only paints boxes: never a background or shadow from
            // the shared textarea classes (it sits above the real text and
            // would hide it). Borders stay (transparent) to keep the same box
            // metrics as a bordered textarea.
            "whitespace-pre-wrap break-words select-none border-transparent bg-transparent shadow-none",
            richPreview && "rich-mirror",
          )}
          style={
            richPreview
              ? {
                  width: mirrorWidth > 0 ? `${mirrorWidth}px` : undefined,
                  transform: `translateY(${-scrollTop}px)`,
                }
              : {
                  width: mirrorWidth > 0 ? `${mirrorWidth}px` : undefined,
                  transform: `translateY(${-scrollTop}px)`,
                  color: "transparent",
                  caretColor: "transparent",
                  WebkitTextFillColor: "transparent",
                }
          }
        >
          {mirrorContent}
        </div>
      </div>

      <Popover.Root
        open={open}
        onOpenChange={(next) => {
          if (!next) closePopover();
        }}
      >
        <Popover.Anchor virtualRef={virtualAnchorRef} />
        <Popover.Portal>
          <Popover.Content
            ref={popoverElRef}
            side="top"
            align="center"
            sideOffset={8}
            collisionPadding={12}
            data-spell-popover=""
            aria-label={t("spell.popoverAria", { word: currentPopover?.token.text ?? "" })}
            onOpenAutoFocus={(event) => event.preventDefault()}
            onCloseAutoFocus={(event) => event.preventDefault()}
            onEscapeKeyDown={(event) => {
              event.preventDefault();
              closePopover();
            }}
            onPointerEnter={handlePopoverPointerEnter}
            onPointerLeave={handlePopoverPointerLeave}
            onMouseDown={(event) => event.preventDefault()}
            className="overlay-popover pointer-events-auto z-[95] w-[230px] max-w-[calc(100vw-24px)] rounded-[15px] border border-line bg-panel p-1 text-ink shadow-float outline-none"
          >
            <Popover.Arrow width={10} height={5} className="fill-panel" />

            {/* Anatomy is side-aware (see the SPELLCHECK rules in index.css):
                the suggestion block always sits against the arrow/word and the
                actions always sit at the far end, with the separator between
                them. Above the word: actions, separator, suggestions (primary
                at the bottom). Below the word: suggestions (primary at the
                top), separator, actions. DOM order stays primary-first; CSS
                `order` + `flex-direction` mirror it per `data-side`. */}
            <div data-spell-suggestions="">
              {currentPopover && currentPopover.suggestions.length > 0 ? (
                <div
                  role="listbox"
                  aria-label={t("spell.popoverAria", { word: currentPopover.token.text })}
                  data-spell-list=""
                  className="gap-0.5"
                >
                  {currentPopover.suggestions.map((suggestion, index) => {
                    const isActive = index === activeIndex;
                    return (
                      <button
                        key={suggestion}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        onMouseEnter={() => setActiveIndex(index)}
                        onClick={() => applySuggestion(suggestion)}
                        className={cn(
                          "focus-aura flex min-h-7 w-full items-center justify-between gap-2 rounded-[9px] px-2.5 py-1 text-left text-[12.5px] font-medium leading-none text-ink transition-colors duration-100",
                          isActive ? "bg-inset" : "hover:bg-inset/70",
                        )}
                      >
                        <span className="min-w-0 flex-1 truncate">{suggestion}</span>
                        {isActive && (
                          <Keycap
                            variant="soft"
                            className="h-[18px] min-w-0 rounded-[5px] px-1.5 text-[9px] font-medium"
                          >
                            Tab
                          </Keycap>
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="px-2.5 py-1.5 text-[12px] leading-snug text-ink-secondary">
                  {t("spell.noSuggestions")}
                </p>
              )}
            </div>

            <div data-spell-separator="" aria-hidden="true" className="mx-0.5 my-1 h-px shrink-0 bg-line" />

            <div data-spell-actions="" className="px-0.5 py-1">
              <button
                type="button"
                onClick={handleAddToDictionary}
                className="focus-aura flex min-h-7 w-full items-center gap-2 rounded-[8px] px-2 py-1 text-left text-[11.5px] font-medium leading-none text-ink-secondary transition-colors duration-100 hover:bg-inset hover:text-ink"
              >
                <BookOpen className="size-3.5 shrink-0 text-ink-muted" strokeWidth={1.9} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{t("spell.addToDictionary")}</span>
              </button>
              <button
                type="button"
                onClick={handleIgnore}
                className="focus-aura mt-0.5 flex min-h-7 w-full items-center gap-2 rounded-[8px] px-2 py-1 text-left text-[11.5px] font-medium leading-none text-ink-secondary transition-colors duration-100 hover:bg-inset hover:text-ink"
              >
                <EyeOff className="size-3.5 shrink-0 text-ink-muted" strokeWidth={1.9} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{t("spell.ignore")}</span>
              </button>
            </div>

            {activeSuggestion && (
              <span className="sr-only" aria-live="polite">
                {activeSuggestion}
              </span>
            )}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}
