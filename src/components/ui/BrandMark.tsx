import type { ImgHTMLAttributes } from "react";
import { cn } from "../../lib/cn";

/** Berry Bubble monocromático a partir de `/strawberry_mono.svg`
 *  (corpo `#FFF8F5` com as 7 sementes vazadas em transparência real). */
export function BrandMark({
  size = 28,
  className,
  style,
  ...props
}: { size?: number } & Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "width" | "height" | "alt">) {
  return (
    <img
      src="/strawberry_mono.svg"
      alt=""
      aria-hidden
      width={size}
      height={size}
      className={cn("brand-mark block shrink-0", className)}
      style={{ width: size, height: size, ...style }}
      {...props}
    />
  );
}
