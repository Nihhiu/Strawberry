import type { ReactNode } from "react";
import { cn } from "../../lib/cn";

/**
 * Estrutura partilhada por todas as páginas de Settings:
 *  - página: título 24 px (display) + linha inferior;
 *  - secções: separadas por linha, título 16 px semibold (mais pequeno que o
 *    título da página), espaçamento igual em todas as tabs;
 *  - conteúdo: linhas com título 13 px, descrição curta 12 px e controlo à
 *    direita, sem padding vertical duplicado.
 *
 * REGRA DA APP: nada de eyebrows (maiúsculas + mono + tracking largo).
 */

export function SettingsPage({
  title,
  actions,
  settingId,
  children,
  className,
}: {
  title: ReactNode;
  actions?: ReactNode;
  settingId?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section data-setting-id={settingId} className={cn("scroll-mt-4", className)}>
      <div className="flex items-center justify-between gap-2 border-b border-line pb-3">
        <h3 className="font-display text-[24px] leading-none text-ink">{title}</h3>
        {actions}
      </div>
      <div className="mt-5 space-y-5">{children}</div>
    </section>
  );
}

export function SettingsSection({
  title,
  settingId,
  children,
  className,
}: {
  title?: ReactNode;
  settingId?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      data-setting-id={settingId}
      className={cn(
        "scroll-mt-4 border-t border-line pt-5 first:border-t-0 first:pt-0",
        className,
      )}
    >
      {title && (
        <h4 className="mb-3 text-[16px] font-semibold leading-tight tracking-[-0.01em] text-ink">
          {title}
        </h4>
      )}
      <div>{children}</div>
    </section>
  );
}

export function SettingsRow({
  title,
  description,
  settingId,
  trailing,
  children,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  settingId?: string;
  trailing?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      data-setting-id={settingId}
      className={cn(
        "mt-4 flex scroll-mt-4 items-start justify-between gap-4 border-t border-line pt-4 first:mt-0 first:border-t-0 first:pt-0",
        className,
      )}
    >
      <div className="min-w-0">
        <p className="text-[13px] font-semibold text-ink">{title}</p>
        {description && (
          <p className="mt-0.5 text-[12px] leading-snug text-ink-muted">{description}</p>
        )}
        {children}
      </div>
      {trailing && <div className="shrink-0">{trailing}</div>}
    </div>
  );
}
