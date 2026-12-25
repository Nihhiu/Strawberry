import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "../../lib/cn";
import { t } from "../../lib/i18n";
import { htmlLang, type Language } from "../../lib/profile";

export interface CalendarProps {
  /** Dia selecionado (hora local à meia-noite). */
  selected: Date | null;
  onSelect: (day: Date) => void;
  /** Dias anteriores ficam desativados (ex.: hoje). */
  minDate?: Date;
  language: Language;
  className?: string;
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function addDays(date: Date, amount: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount);
}

function addMonths(date: Date, amount: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

function daysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0, 12).getDate();
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/**
 * Calendário mensal compacto (semana a começar na segunda), com navegação
 * por teclado (setas, Home/End, PageUp/PageDown) e seleção em tokens de
 * aviso (agendado). Primitivo reutilizável — sem lógica de agendamento.
 */
export function Calendar({ selected, onSelect, minDate, language, className }: CalendarProps) {
  const locale = htmlLang(language);
  const min = useMemo(() => (minDate ? startOfDay(minDate) : null), [minDate?.getTime()]);
  const today = useMemo(() => startOfDay(new Date()), []);
  const [viewMonth, setViewMonth] = useState<Date>(() =>
    startOfMonth(startOfDay(selected ?? min ?? new Date())),
  );
  const [focusedDay, setFocusedDay] = useState<Date>(() =>
    startOfDay(selected ?? min ?? new Date()),
  );
  const gridRef = useRef<HTMLDivElement>(null);
  const shouldFocusRef = useRef(false);
  const selectedKey = selected ? selected.getTime() : null;

  // Seleção externa (texto inteligente, chips, reagendar) muda o mês visível.
  useEffect(() => {
    if (selectedKey == null) return;
    const day = startOfDay(new Date(selectedKey));
    setViewMonth(startOfMonth(day));
    setFocusedDay(day);
  }, [selectedKey]);

  useEffect(() => {
    if (!shouldFocusRef.current) return;
    shouldFocusRef.current = false;
    const node = gridRef.current?.querySelector<HTMLButtonElement>(
      `[data-date="${focusedDay.getTime()}"]`,
    );
    node?.focus();
  }, [focusedDay, viewMonth]);

  const days = useMemo(() => {
    const first = startOfMonth(viewMonth);
    const offset = (first.getDay() + 6) % 7; // segunda = 0
    const gridStart = addDays(first, -offset);
    return Array.from({ length: 42 }, (_, index) => addDays(gridStart, index));
  }, [viewMonth]);

  const weekdays = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(locale, { weekday: "short" });
    return Array.from({ length: 7 }, (_, index) => {
      // 1 de janeiro de 2024 foi uma segunda-feira.
      const day = new Date(2024, 0, 1 + index);
      return formatter.format(day).replace(/\./g, "").slice(0, 3);
    });
  }, [locale]);

  const monthLabel = useMemo(() => {
    const raw = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(
      viewMonth,
    );
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }, [locale, viewMonth]);

  const prevDisabled =
    min != null && startOfMonth(viewMonth).getTime() <= startOfMonth(min).getTime();

  function clampToMin(day: Date): Date {
    if (min && day.getTime() < min.getTime()) return min;
    return day;
  }

  function guardMonth(offset: number) {
    const next = addMonths(viewMonth, offset);
    if (min && startOfMonth(next).getTime() < startOfMonth(min).getTime()) return;
    const day = clampToMin(
      new Date(
        next.getFullYear(),
        next.getMonth(),
        Math.min(focusedDay.getDate(), daysInMonth(next.getFullYear(), next.getMonth())),
      ),
    );
    setViewMonth(next);
    setFocusedDay(day);
  }

  function moveFocus(next: Date) {
    const target = clampToMin(startOfDay(next));
    shouldFocusRef.current = true;
    setFocusedDay(target);
    setViewMonth(startOfMonth(target));
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const day = focusedDay;
    switch (event.key) {
      case "ArrowLeft":
        event.preventDefault();
        moveFocus(addDays(day, -1));
        break;
      case "ArrowRight":
        event.preventDefault();
        moveFocus(addDays(day, 1));
        break;
      case "ArrowUp":
        event.preventDefault();
        moveFocus(addDays(day, -7));
        break;
      case "ArrowDown":
        event.preventDefault();
        moveFocus(addDays(day, 7));
        break;
      case "Home": {
        event.preventDefault();
        const offset = (day.getDay() + 6) % 7;
        moveFocus(addDays(day, -offset));
        break;
      }
      case "End": {
        event.preventDefault();
        const offset = (day.getDay() + 6) % 7;
        moveFocus(addDays(day, 6 - offset));
        break;
      }
      case "PageUp":
      case "PageDown": {
        event.preventDefault();
        const delta = event.key === "PageUp" ? -1 : 1;
        const year = day.getFullYear();
        const month = day.getMonth() + delta;
        const first = new Date(year, month, 1, 12);
        const target = new Date(
          first.getFullYear(),
          first.getMonth(),
          Math.min(day.getDate(), daysInMonth(first.getFullYear(), first.getMonth())),
        );
        moveFocus(target);
        break;
      }
      default:
        break;
    }
  }

  return (
    <div className={cn("select-none", className)}>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          disabled={prevDisabled}
          onClick={() => guardMonth(-1)}
          aria-label={t(language, "schedule.prevMonth")}
          className={cn(
            "focus-aura inline-flex size-7 items-center justify-center rounded-[9px] text-ink-secondary transition-colors hover:bg-inset hover:text-ink",
            prevDisabled &&
              "pointer-events-none text-[color-mix(in_oklab,var(--text-primary)_28%,var(--text-secondary))]",
          )}
        >
          <ChevronLeft className="size-3.5" aria-hidden />
        </button>
        <span
          aria-live="polite"
          className="font-mono text-[9px] font-medium uppercase tracking-[0.1em] text-ink-secondary"
        >
          {monthLabel}
        </span>
        <button
          type="button"
          onClick={() => guardMonth(1)}
          aria-label={t(language, "schedule.nextMonth")}
          className="focus-aura inline-flex size-7 items-center justify-center rounded-[9px] text-ink-secondary transition-colors hover:bg-inset hover:text-ink"
        >
          <ChevronRight className="size-3.5" aria-hidden />
        </button>
      </div>

      <div ref={gridRef} role="grid" aria-label={monthLabel} className="mt-1.5">
        <div role="row" className="grid grid-cols-7 gap-0.5">
          {weekdays.map((label, index) => (
            <span
              key={`${label}-${index}`}
              role="columnheader"
              className="py-1 text-center font-mono text-[8px] font-medium uppercase tracking-[0.08em] text-ink-muted"
            >
              {label}
            </span>
          ))}
        </div>
        {Array.from({ length: 6 }, (_, row) => (
          <div key={row} role="row" className="mt-0.5 grid grid-cols-7 gap-0.5">
            {days.slice(row * 7, row * 7 + 7).map((day) => {
              const outside = day.getMonth() !== viewMonth.getMonth();
              const disabled = min != null && day.getTime() < min.getTime();
              const isSelected = selected != null && sameDay(day, selected);
              const isToday = sameDay(day, today);
              return (
                <button
                  key={day.getTime()}
                  type="button"
                  role="gridcell"
                  data-date={day.getTime()}
                  disabled={disabled}
                  tabIndex={sameDay(day, focusedDay) ? 0 : -1}
                  aria-selected={isSelected}
                  aria-current={isToday ? "date" : undefined}
                  onClick={() => {
                    setFocusedDay(day);
                    onSelect(day);
                  }}
                  onKeyDown={handleKeyDown}
                  className={cn(
                    "focus-aura inline-flex h-7 items-center justify-center rounded-[9px] text-[11.5px] font-medium tabular-nums outline-none transition-colors",
                    isSelected
                      ? "bg-berry/10 text-berry ring-1 ring-inset ring-berry/30"
                      : isToday
                        ? "text-ink ring-1 ring-inset ring-line-soft hover:bg-inset"
                        : "text-ink hover:bg-inset",
                    outside && !isSelected && "text-ink-muted",
                    disabled &&
                      "pointer-events-none text-[color-mix(in_oklab,var(--text-primary)_28%,var(--text-secondary))]",
                  )}
                >
                  {day.getDate()}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
