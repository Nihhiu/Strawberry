import { useId, type SVGProps } from "react";

export function BrandMark({
  size = 28,
  ...props
}: { size?: number } & Omit<SVGProps<SVGSVGElement>, "children">) {
  const gradientId = `berry-bubble-${useId().replace(/:/g, "")}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden
      {...props}
    >
      <defs>
        <linearGradient id={gradientId} x1="3" y1="2" x2="29" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0" style={{ stopColor: "var(--aurora-1)" }} />
          <stop offset="0.32" style={{ stopColor: "var(--aurora-3)" }} />
          <stop offset="0.58" style={{ stopColor: "var(--aurora-4)" }} />
          <stop offset="0.72" style={{ stopColor: "var(--aurora-5)" }} />
          <stop offset="1" style={{ stopColor: "var(--aurora-8)" }} />
        </linearGradient>
      </defs>
      <path
        d="M15.9 2.4C8.5 2.4 2.5 7.9 2.5 14.8c0 4.3 2.2 8 5.7 10.2l-1.1 4.7 5.9-3.1c.9.2 1.9.3 2.9.3 7.4 0 13.4-5.5 13.4-12.1S23.3 2.4 15.9 2.4Z"
        fill={`url(#${gradientId})`}
      />
      <path
        d="M15.9 2.4C8.5 2.4 2.5 7.9 2.5 14.8c0 4.3 2.2 8 5.7 10.2l-1.1 4.7 5.9-3.1c.9.2 1.9.3 2.9.3 7.4 0 13.4-5.5 13.4-12.1S23.3 2.4 15.9 2.4Z"
        fill="none"
        stroke="rgba(255,255,255,.55)"
        strokeWidth="1"
      />
      <g fill="#FFF8F4" opacity="0.95">
        <ellipse cx="11.4" cy="10.8" rx="1.5" ry="2.2" transform="rotate(-28 11.4 10.8)" />
        <ellipse cx="19.6" cy="9.4" rx="1.4" ry="2.1" transform="rotate(22 19.6 9.4)" />
        <ellipse cx="15.8" cy="16.2" rx="1.5" ry="2.2" transform="rotate(6 15.8 16.2)" />
        <ellipse cx="10.6" cy="19.4" rx="1.3" ry="1.9" transform="rotate(-34 10.6 19.4)" />
        <ellipse cx="21.3" cy="17.6" rx="1.4" ry="2" transform="rotate(30 21.3 17.6)" />
        <ellipse cx="16.2" cy="24.4" rx="1.2" ry="1.7" transform="rotate(-8 16.2 24.4)" />
      </g>
    </svg>
  );
}
