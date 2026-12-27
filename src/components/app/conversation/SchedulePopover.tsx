import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Popover } from "radix-ui";
import { cn } from "../../../lib/cn";
import { useI18n, type TranslationKey } from "../../../lib/i18n";
import {
  formatScheduleLabel,
  formatScheduleRelative,
  parseClockInput,
  parseScheduleInput,
  quickSchedulePresets,
  type SchedulePresetId,
} from "../../../lib/scheduleTime";
import { useNow } from "../../../lib/useNow";
import { Button } from "../../ui/Button";
import { Calendar } from "../../ui/Calendar";
import { Input } from "../../ui/Input";
import { Tooltip } from "../../ui/Tooltip";

const PRESET_KEYS: Record<SchedulePresetId, TranslationKey> = {
  in1h: "schedule.presetIn1h",
  todayEvening: "schedule.presetTodayEvening",
  tomorrowMorning: "schedule.presetTomorrow",
  mondayMorning: "schedule.presetMonday",
};

type Mode = "suggestions" | "calendar";

const LAST_MODE_STORAGE_KEY = "strawberry.schedule.lastMode";

/** Última aba usada no Schedule (padrão: sugestões); best-effort. */
function loadLastScheduleMode(): Mode {
  try {
    const saved = globalThis.localStorage?.getItem(LAST_MODE_STORAGE_KEY);
    if (saved === "calendar" || saved === "suggestions") return saved;
  } catch {
    /* localStorage indisponível (ex.: Node/testes) */
  }
  return "suggestions";
}

function saveLastScheduleMode(mode: Mode): void {
  try {
    globalThis.localStorage?.setItem(LAST_MODE_STORAGE_KEY, mode);
  } catch {
    /* localStorage indisponível */
  }
}

/** Mesma curva expo-out da cascata do tray de anexos (280 ms), também na altura. */
const PANEL_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];
/** Folga invisível para o anel de foco não ser cortado pelo overflow-hidden. */
const PANEL_CLIP_PAD = 3;

function formatTimeInput(at: number): string {
  const date = new Date(at);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export interface SchedulePopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Timestamp inicial quando já existe uma hora escolhida ou se reagenda. */
  initialAt?: number;
  onConfirm: (sendAt: number) => void;
  /** Remove a hora já guardada (só quando `initialAt` existe). */
  onClear?: () => void;
  trigger: ReactNode;
  /** Tooltip do DS sobre o trigger (padrão emoji: Tooltip > Popover.Trigger). */
  triggerTooltip?: ReactNode;
}

interface ScheduleOptionButtonProps {
  label: string;
  hint: string;
  active: boolean;
  onSelect: () => void;
}

/** Botão de sugestão/resultado: única forma de escolher um momento fora dos presets. */
function ScheduleOptionButton({ label, hint, active, onSelect }: ScheduleOptionButtonProps) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onSelect}
      className={cn(
        "focus-aura flex h-9 w-full min-w-0 select-none items-center justify-between gap-2 rounded-[11px] border px-2.5 text-left transition-colors active:scale-[0.985]",
        active
          ? "border-berry/45 bg-berry/[0.06] shadow-[0_0_0_1px_color-mix(in_srgb,var(--accent-berry)_24%,transparent)]"
          : "border-line-soft bg-panel hover:bg-inset",
      )}
    >
      <span
        className={cn(
          "min-w-0 truncate text-[12px] font-medium leading-none",
          active ? "text-berry" : "text-ink",
        )}
      >
        {label}
      </span>
      <span
        className={cn(
          "shrink-0 text-[10.5px] leading-none",
          active ? "text-berry" : "text-ink-secondary",
        )}
      >
        {hint}
      </span>
    </button>
  );
}

/**
 * Escolha da hora de envio reduzida a inputs e botões: campo de texto livre,
 * zona de opções (presets quando está vazio; sugestões interpretadas quando
 * se escreve; calendário + hora numa aba própria) e guardar. Clicar seleciona;
 * Enter ou segundo clique na opção ativa confirma. Não envia nem agenda nada
 * por si — o Send é o único commit do composer.
 * Seleção nos tokens berry do tema (como os cartões selecionados); confirmar
 * não-Aurora (o Send continua a ser
 * o único primary Aurora do composer).
 */
export function SchedulePopover({
  open,
  onOpenChange,
  initialAt,
  onConfirm,
  onClear,
  trigger,
  triggerTooltip,
}: SchedulePopoverProps) {
  const { t, language } = useI18n();
  const now = useNow();
  const reduceMotion = useReducedMotion() ?? false;
  const baseId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const tabRefs = useRef<Record<Mode, HTMLButtonElement | null>>({
    suggestions: null,
    calendar: null,
  });

  const [mode, setMode] = useState<Mode>(loadLastScheduleMode);
  /** Altura natural do painel ativo, para o popover esticar/encolher entre abas. */
  const [panelHeight, setPanelHeight] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [selectedAt, setSelectedAt] = useState<number | null>(initialAt ?? null);
  const [timeText, setTimeText] = useState(() =>
    initialAt != null ? formatTimeInput(initialAt) : "09:00",
  );
  const [timeError, setTimeError] = useState(false);
  /** Referência fixa para os presets e para o parser (evita saltos a cada tick). */
  const [sessionNow, setSessionNow] = useState(() => Date.now());
  const [parseNow, setParseNow] = useState(() => Date.now());
  /** Seleção antes de começar a escrever: repõe-se ao apagar a query. */
  const preQuerySelectionRef = useRef<number | null>(initialAt ?? null);

  // Memória da última aba: enquanto aberto, a aba atual fica guardada para a
  // próxima abertura (cobre clique, teclado e a troca automática ao escrever).
  useEffect(() => {
    if (open) saveLastScheduleMode(mode);
  }, [open, mode]);

  // Cada abertura recomeça limpa a partir do valor de origem (novo ou reagendar),
  // mas repõe a aba deixada da vez anterior em vez de voltar sempre às sugestões.
  useEffect(() => {
    if (!open) return;
    const stamp = Date.now();
    setMode(loadLastScheduleMode());
    setQuery("");
    setSelectedAt(initialAt ?? null);
    setTimeText(initialAt != null ? formatTimeInput(initialAt) : "09:00");
    setTimeError(false);
    setSessionNow(stamp);
    setParseNow(stamp);
    preQuerySelectionRef.current = initialAt ?? null;
  }, [open, initialAt]);

  // Uma seleção válida mantém HH:MM sincronizado (presets, sugestões, calendário).
  useEffect(() => {
    if (selectedAt == null) return;
    setTimeText(formatTimeInput(selectedAt));
    setTimeError(false);
  }, [selectedAt]);

  // O painel ativo é medido sem transforms (offsetHeight) para a altura do
  // popover o acompanhar. Fica num callback ref porque o Portal do Radix só
  // monta o conteúdo depois de abrir; só o painel do modo ativo actualiza.
  const activeModeRef = useRef(mode);
  activeModeRef.current = mode;
  const observePanel = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const measure = () => {
      if (activeModeRef.current === node.dataset.mode) setPanelHeight(node.offsetHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const presets = useMemo(() => quickSchedulePresets(sessionNow), [sessionNow]);
  const selectedDate = useMemo(
    () => (selectedAt != null ? new Date(selectedAt) : null),
    [selectedAt],
  );
  const minDate = useMemo(() => startOfDay(new Date(now)), [now]);

  const trimmedQuery = query.trim();
  const parsed = useMemo(
    () => (trimmedQuery ? parseScheduleInput(query, parseNow) : null),
    [query, trimmedQuery, parseNow],
  );
  const parsedAt = parsed?.ok ? parsed.at : null;
  const queryError = parsed
    ? !parsed.ok
      ? parsed.reason
      : parsedAt != null && parsedAt <= now
        ? "past"
        : null
    : null;
  const suggestionAt = queryError == null && parsedAt != null && parsedAt > now ? parsedAt : null;

  const selectionPast = selectedAt != null && selectedAt <= now;
  const hasCustomSelection =
    selectedAt != null && !presets.some((preset) => preset.at === selectedAt);
  const canConfirm =
    selectedAt != null &&
    !selectionPast &&
    !timeError &&
    (mode !== "calendar" || parseClockInput(timeText) != null);
  /** Edição local por guardar: clique-fora não pode descartá-la em silêncio. */
  const hasUnsavedChanges = selectedAt !== (initialAt ?? null) || timeError;

  function resetTimeFromSelection() {
    setTimeError(false);
    setTimeText(selectedAt != null ? formatTimeInput(selectedAt) : "09:00");
  }

  function selectMode(next: Mode) {
    if (next === mode) return;
    if (next === "calendar") {
      setQuery("");
      setMode("calendar");
      setTimeError(false);
      setTimeText(selectedAt != null ? formatTimeInput(selectedAt) : "09:00");
    } else {
      resetTimeFromSelection();
      setMode("suggestions");
    }
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    event.preventDefault();
    const next: Mode =
      event.key === "ArrowLeft" || event.key === "Home" ? "suggestions" : "calendar";
    selectMode(next);
    tabRefs.current[next]?.focus();
  }

  function handleQueryChange(value: string) {
    setQuery(value);
    setParseNow(Date.now());
    if (mode === "calendar") {
      resetTimeFromSelection();
      setMode("suggestions");
    } else {
      setTimeError(false);
    }
    if (!query.trim() && value.trim()) {
      preQuerySelectionRef.current = selectedAt;
    }
    if (!value.trim()) {
      // Apagar a query repõe a seleção que existia antes de escrever.
      setSelectedAt((current) => current ?? preQuerySelectionRef.current);
      return;
    }
    const next = parseScheduleInput(value, Date.now());
    // Só um parse válido e diferente limpa a seleção; texto parcial/inválido
    // mostra erro mas não destrói a escolha anterior.
    if (next.ok) {
      setSelectedAt((current) => (next.at === current ? current : null));
    }
  }

  function chooseAt(at: number) {
    setSelectedAt(at);
    setTimeError(false);
  }

  function handleCalendarSelect(day: Date) {
    const current = selectedAt != null ? new Date(selectedAt) : null;
    const parsedTime = parseClockInput(timeText);
    const h = current ? current.getHours() : (parsedTime?.h ?? 9);
    const m = current ? current.getMinutes() : (parsedTime?.m ?? 0);
    let at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m, 0, 0).getTime();
    // Dia válido com hora já passada (ex.: hoje às 09:00 depois das 09:00):
    // rola para amanhã à mesma hora, como o parser (“hora sem data”).
    if (at <= Date.now()) {
      at = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1, h, m, 0, 0).getTime();
    }
    setSelectedAt(at);
  }

  function handleTimeChange(value: string) {
    setTimeText(value);
    const parsedTime = parseClockInput(value);
    if (!parsedTime) {
      setTimeError(true);
      return;
    }
    setTimeError(false);
    const base = selectedAt != null ? new Date(selectedAt) : new Date(now);
    let at = new Date(
      base.getFullYear(),
      base.getMonth(),
      base.getDate(),
      parsedTime.h,
      parsedTime.m,
      0,
      0,
    ).getTime();
    if (at <= now) {
      at = new Date(
        base.getFullYear(),
        base.getMonth(),
        base.getDate() + 1,
        parsedTime.h,
        parsedTime.m,
        0,
        0,
      ).getTime();
    }
    setSelectedAt(at);
  }

  function confirmWith(at: number) {
    if (at <= Date.now()) return;
    onConfirm(at);
    onOpenChange(false);
  }

  function confirm() {
    if (!canConfirm || selectedAt == null) return;
    confirmWith(selectedAt);
  }

  /** 1.º clique seleciona; clicar a opção já ativa confirma (atalho de velocidade). */
  function handleOptionSelect(at: number) {
    if (selectedAt === at) {
      confirmWith(at);
    } else {
      chooseAt(at);
    }
  }

  const suggestionsTabId = `${baseId}-tab-suggestions`;
  const calendarTabId = `${baseId}-tab-calendar`;
  const panelId = `${baseId}-panel`;
  const timeId = `${baseId}-time`;
  const queryErrorId = `${baseId}-query-error`;
  const timeErrorId = `${baseId}-time-error`;

  const triggerControl = <Popover.Trigger asChild>{trigger}</Popover.Trigger>;

  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      {triggerTooltip ? (
        <Tooltip content={triggerTooltip} side="top" align="center">
          {triggerControl}
        </Tooltip>
      ) : (
        triggerControl
      )}
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="end"
          sideOffset={10}
          collisionPadding={12}
          aria-label={t("schedule.sendTimeLabel")}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            inputRef.current?.focus();
          }}
          onInteractOutside={(event) => {
            // Com seleção por guardar, clique-fora não descarta em silêncio
            // (ex.: clicar Send fecharia o popover e enviaria já).
            if (hasUnsavedChanges) event.preventDefault();
          }}
          className="schedule-popover z-[85] max-h-[calc(100dvh-24px)] w-[328px] max-w-[calc(100vw-24px)] overflow-x-hidden overflow-y-auto rounded-[16px] border border-line bg-panel p-3 outline-none"
        >
          <Input
            inputRef={inputRef}
            value={query}
            onChange={(event) => handleQueryChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              if (mode === "suggestions" && suggestionAt != null) {
                confirmWith(suggestionAt);
                return;
              }
              confirm();
            }}
            placeholder={t("schedule.inputPlaceholder")}
            aria-label={t("schedule.inputAria")}
            aria-invalid={queryError ? true : undefined}
            aria-describedby={queryError ? queryErrorId : undefined}
            inputSize="sm"
            autoComplete="off"
            spellCheck={false}
            wrapperClassName="h-9 overflow-hidden rounded-[11px] px-3"
            className="text-[12.5px]"
          />

          <div
            role="tablist"
            aria-label={t("schedule.tabsAria")}
            className="mt-2.5 grid grid-cols-2 gap-0.5 rounded-[11px] border border-line-soft bg-inset p-0.5"
          >
            <button
              ref={(node) => {
                tabRefs.current.suggestions = node;
              }}
              type="button"
              role="tab"
              id={suggestionsTabId}
              aria-selected={mode === "suggestions"}
              aria-controls={panelId}
              tabIndex={mode === "suggestions" ? 0 : -1}
              onClick={() => selectMode("suggestions")}
              onKeyDown={handleTabKeyDown}
              className={cn(
                "focus-aura h-7 min-w-0 truncate rounded-[8px] px-2 text-[11.5px] font-medium transition-colors",
                mode === "suggestions"
                  ? "bg-panel text-ink shadow-[0_1px_0_var(--glass-highlight)]"
                  : "text-ink-secondary hover:text-ink",
              )}
            >
              {t("schedule.tabSuggestions")}
            </button>
            <button
              ref={(node) => {
                tabRefs.current.calendar = node;
              }}
              type="button"
              role="tab"
              id={calendarTabId}
              aria-selected={mode === "calendar"}
              aria-controls={panelId}
              tabIndex={mode === "calendar" ? 0 : -1}
              onClick={() => selectMode("calendar")}
              onKeyDown={handleTabKeyDown}
              className={cn(
                "focus-aura h-7 min-w-0 truncate rounded-[8px] px-2 text-[11.5px] font-medium transition-colors",
                mode === "calendar"
                  ? "bg-panel text-ink shadow-[0_1px_0_var(--glass-highlight)]"
                  : "text-ink-secondary hover:text-ink",
              )}
            >
              {t("schedule.tabCalendar")}
            </button>
          </div>

          <motion.div
            id={panelId}
            role="tabpanel"
            aria-labelledby={mode === "suggestions" ? suggestionsTabId : calendarTabId}
            initial={false}
            animate={{
              height: panelHeight != null ? panelHeight + PANEL_CLIP_PAD * 2 : "auto",
            }}
            transition={reduceMotion ? { duration: 0 } : { duration: 0.28, ease: PANEL_EASE }}
            className="relative -mx-[3px] -mb-[3px] mt-[5px] min-w-0 overflow-hidden px-[3px] pb-[3px] pt-[3px]"
          >
            <AnimatePresence initial={false} mode="popLayout">
              <motion.div
                key={mode}
                ref={observePanel}
                data-mode={mode}
                initial={
                  reduceMotion
                    ? false
                    : { opacity: 0, filter: "blur(4px)", y: 6, scale: 0.97 }
                }
                animate={{ opacity: 1, filter: "blur(0px)", y: 0, scale: 1 }}
                exit={
                  reduceMotion
                    ? { opacity: 0, transition: { duration: 0.01 } }
                    : {
                        opacity: 0,
                        filter: "blur(3px)",
                        transition: { duration: 0.1, ease: [0.4, 0, 1, 1] },
                      }
                }
                transition={
                  reduceMotion ? { duration: 0.01 } : { duration: 0.28, ease: PANEL_EASE }
                }
                style={{ transformOrigin: "top center" }}
                className="min-w-0"
              >
                {mode === "suggestions" ? (
                  <div className="flex min-h-[70px] min-w-0 flex-col justify-center">
                    {queryError ? (
                      <p
                        id={queryErrorId}
                        role="alert"
                        className="cascade-option rounded-[11px] bg-inset px-2.5 py-2 text-[11px] font-medium leading-snug text-error"
                        style={{ "--i": 0 } as CSSProperties}
                      >
                        {t(
                          queryError === "past"
                            ? "schedule.errorPast"
                            : "schedule.errorInvalid",
                        )}
                      </p>
                    ) : trimmedQuery ? (
                      suggestionAt != null ? (
                        <div
                          role="radiogroup"
                          aria-label={t("schedule.quickLabel")}
                          className="cascade-option"
                          style={{ "--i": 0 } as CSSProperties}
                        >
                          <ScheduleOptionButton
                            label={formatScheduleLabel(suggestionAt, now, language)}
                            hint={formatScheduleRelative(suggestionAt, now, language)}
                            active={selectedAt === suggestionAt}
                            onSelect={() => handleOptionSelect(suggestionAt)}
                          />
                        </div>
                      ) : null
                    ) : (
                      <div className="space-y-1.5">
                        {hasCustomSelection && selectedAt != null && (
                          <div
                            aria-current="true"
                            className="cascade-option flex h-9 w-full min-w-0 select-none items-center justify-between gap-2 rounded-[11px] border border-berry/45 bg-berry/[0.06] px-2.5 shadow-[0_0_0_1px_color-mix(in_srgb,var(--accent-berry)_24%,transparent)]"
                            style={{ "--i": 0 } as CSSProperties}
                          >
                            <span className="min-w-0 truncate text-[12px] font-medium leading-none text-berry">
                              {formatScheduleLabel(selectedAt, now, language)}
                            </span>
                            <span className="shrink-0 text-[10.5px] leading-none text-berry">
                              {formatScheduleRelative(selectedAt, now, language)}
                            </span>
                          </div>
                        )}
                        <div
                          role="radiogroup"
                          aria-label={t("schedule.quickLabel")}
                          className="grid grid-cols-2 gap-1.5"
                        >
                          {presets.map((preset, index) => {
                            const active = selectedAt === preset.at;
                            return (
                              <div
                                key={preset.id}
                                className="cascade-option"
                                style={
                                  {
                                    "--i": index + (hasCustomSelection ? 1 : 0),
                                  } as CSSProperties
                                }
                              >
                                <button
                                  type="button"
                                  role="radio"
                                  aria-checked={active}
                                  onClick={() => handleOptionSelect(preset.at)}
                                  className={cn(
                                    "focus-aura inline-flex h-8 w-full min-w-0 select-none items-center justify-center rounded-[10px] border px-2 text-[11.5px] font-medium transition-colors active:scale-[0.985]",
                                    active
                                      ? "border-berry/45 bg-berry/[0.06] text-berry shadow-[0_0_0_1px_color-mix(in_srgb,var(--accent-berry)_24%,transparent)]"
                                      : "border-line-soft bg-panel text-ink-secondary hover:bg-inset hover:text-ink",
                                  )}
                                >
                                  <span className="truncate">{t(PRESET_KEYS[preset.id])}</span>
                                </button>
                              </div>
                            );
                          })}
                        </div>
                        {selectionPast && (
                          <p
                            role="alert"
                            className="cascade-option px-0.5 text-[11px] font-medium leading-snug text-error"
                            style={
                              {
                                "--i": presets.length + (hasCustomSelection ? 1 : 0),
                              } as CSSProperties
                            }
                          >
                            {t("schedule.errorPast")}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="min-w-0">
                    <div className="cascade-option" style={{ "--i": 0 } as CSSProperties}>
                      <Calendar
                        selected={selectedDate}
                        onSelect={handleCalendarSelect}
                        minDate={minDate}
                        language={language}
                      />
                    </div>
                    <div
                      className="cascade-option mt-2 flex items-center justify-between gap-2 border-t border-line-soft pt-2"
                      style={{ "--i": 1 } as CSSProperties}
                    >
                      <label
                        htmlFor={timeId}
                        className="shrink-0 text-[11px] font-medium text-ink-secondary"
                      >
                        {t("schedule.timeLabel")}
                      </label>
                      {selectedAt != null && !selectionPast && (
                        <span className="min-w-0 flex-1 truncate text-center text-[11px] font-medium text-berry">
                          {formatScheduleLabel(selectedAt, now, language)}
                        </span>
                      )}
                      <Input
                        id={timeId}
                        value={timeText}
                        onChange={(event) => handleTimeChange(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key !== "Enter") return;
                          event.preventDefault();
                          confirm();
                        }}
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={5}
                        placeholder="09:00"
                        aria-label={t("schedule.timeAria")}
                        aria-invalid={timeError || undefined}
                        aria-describedby={(timeError || selectionPast) ? timeErrorId : undefined}
                        inputSize="sm"
                        wrapperClassName={cn(
                          "h-8 w-[68px] shrink-0 rounded-[9px] px-2",
                          timeError && "border-error",
                        )}
                        className="text-center font-mono text-[11px] tabular-nums"
                      />
                    </div>
                    {(timeError || selectionPast) && (
                      <p
                        id={timeErrorId}
                        role="alert"
                        className="cascade-option mt-1.5 px-0.5 text-[11px] font-medium leading-snug text-error"
                        style={{ "--i": 2 } as CSSProperties}
                      >
                        {timeError ? t("schedule.errorTime") : t("schedule.errorPast")}
                      </p>
                    )}
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </motion.div>

          <div className="mt-2.5 flex items-center justify-between gap-2">
            {initialAt != null && onClear ? (
              <Button
                variant="ghost"
                size="sm"
                className="h-8 shrink-0 rounded-[10px] px-2.5 text-[12px] text-error hover:bg-error-bg hover:text-error"
                onClick={() => {
                  onClear();
                  onOpenChange(false);
                }}
              >
                {t("schedule.clear")}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                variant="ghost"
                size="sm"
                className="h-8 rounded-[10px] px-2.5 text-[12px]"
                onClick={() => onOpenChange(false)}
              >
                {t("schedule.close")}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                className="h-8 rounded-[10px] px-3 text-[12px]"
                disabled={!canConfirm}
                onClick={confirm}
              >
                {t("schedule.saveTime")}
              </Button>
            </div>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
