import type { ComponentProps, ReactNode, Ref } from "react";
import { cn } from "../../lib/cn";
import { FocusVapor } from "./FocusVapor";

export interface InputProps extends Omit<ComponentProps<"input">, "size"> {
  leading?: ReactNode;
  trailing?: ReactNode;
  wrapperClassName?: string;
  inputSize?: "sm" | "md";
  /** Ref opcional para o <input> nativo (ex.: atalho ⌘K foca a pesquisa). */
  inputRef?: Ref<HTMLInputElement>;
}

export function Input({
  leading,
  trailing,
  className,
  wrapperClassName,
  inputSize = "md",
  inputRef,
  ...props
}: InputProps) {
  return (
    <label
      className={cn(
        "focus-gradient focus-gradient-bordered flex items-center gap-2 rounded-button border border-line-soft bg-panel text-ink",
        inputSize === "sm" ? "h-9 px-3" : "h-11 px-3.5",
        wrapperClassName,
      )}
    >
      <FocusVapor />
      {leading && (
        <span className="shrink-0 text-ink-muted [&_svg]:size-4" aria-hidden>
          {leading}
        </span>
      )}
      <input
        ref={inputRef}
        className={cn(
          "min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-muted focus-visible:outline-none",
          inputSize === "sm" ? "text-[12.5px]" : "text-[13.5px]",
          className,
        )}
        {...props}
      />
      {trailing && <span className="inline-flex shrink-0 items-center">{trailing}</span>}
    </label>
  );
}
