import { motion, useAnimationControls, useMotionValue, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Switch as SwitchPrimitive } from "radix-ui";
import { cn } from "../../lib/cn";
import { Tooltip, type TooltipAlign, type TooltipSide } from "./Tooltip";

const MotionThumb = motion.create(SwitchPrimitive.Thumb);

export type SwitchProps = ComponentProps<typeof SwitchPrimitive.Root> & {
  tooltip?: ReactNode;
  tooltipSide?: TooltipSide;
  tooltipAlign?: TooltipAlign;
  tooltipDelayDuration?: number;
};

export function Switch({
  className,
  tooltip,
  tooltipSide = "top",
  tooltipAlign = "center",
  tooltipDelayDuration,
  ...props
}: SwitchProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const [uncontrolledChecked, setUncontrolledChecked] = useState(props.defaultChecked ?? false);
  const checked = props.checked ?? uncontrolledChecked;
  const controls = useAnimationControls();
  // MotionValue estável: re-criá-la a partir de `checked` em cada render faria
  // o thumb saltar direto para o destino antes da spring começar.
  const x = useMotionValue(checked ? 16 : 0);
  const prevChecked = useRef(checked);

  useEffect(() => {
    if (prevChecked.current === checked) return;
    prevChecked.current = checked;
    if (reduceMotion) {
      controls.set({ x: checked ? 16 : 0, scaleX: 1, scaleY: 1 });
      return;
    }
    // Spring amortecido (rebound ~4%) com squash/stretch no percurso;
    // `null` arranca do valor atual para não saltar em toggles rápidos.
    void controls.start({
      x: checked ? 16 : 0,
      scaleX: [null, 1.15, 0.96, 1],
      scaleY: [null, 0.9, 1.03, 1],
      transition: {
        x: { type: "spring", stiffness: 520, damping: 30, mass: 0.85 },
        scaleX: { duration: 0.3, times: [0, 0.45, 0.78, 1], ease: "easeOut" },
        scaleY: { duration: 0.3, times: [0, 0.45, 0.78, 1], ease: "easeOut" },
      },
    });
  }, [checked, reduceMotion, controls]);

  const control = (
    <SwitchPrimitive.Root
      className={cn(
        "focus-aura peer inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-pill border border-line-soft bg-inset p-0.5 outline-none transition-[background-color,border-color,box-shadow] duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] data-[state=checked]:border-berry data-[state=checked]:bg-berry data-[state=checked]:shadow-[inset_0_1px_3px_#2b0f1826,inset_0_-1px_2px_#ffffff1f] disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
      onCheckedChange={(value) => {
        if (props.checked === undefined) setUncontrolledChecked(value);
        props.onCheckedChange?.(value);
      }}
    >
      <MotionThumb
        className="block size-5 rounded-full bg-panel shadow-[0_1px_3px_#2b0f1833] transition-colors duration-200 data-[state=checked]:bg-milk"
        style={{ x }}
        animate={controls}
      />
    </SwitchPrimitive.Root>
  );

  if (!tooltip) return control;

  return (
    <Tooltip
      content={tooltip}
      side={tooltipSide}
      align={tooltipAlign}
      delayDuration={tooltipDelayDuration}
    >
      {control}
    </Tooltip>
  );
}
