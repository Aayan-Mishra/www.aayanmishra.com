// Pantheon Playground's logo: a temple front. One colour (currentColor), so it works on any background.

import { cn } from "@/lib/utils";

const COLUMNS = [4.6, 10.6, 16.6];

export function TempleShape({ size, color = "currentColor", className }: { size?: number; color?: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden className={className}>
      <path d="M12 2.2L22 7.6V9.2H2V7.6Z" fill={color} stroke={color} strokeWidth={0.8} strokeLinejoin="round" />
      {COLUMNS.map((x) => (
        <rect key={x} x={x} y={10.8} width={2.8} height={7} rx={0.5} fill={color} />
      ))}
      <rect x={2} y={19.2} width={20} height={2.6} rx={0.7} fill={color} />
    </svg>
  );
}

export const PantheonLogo = ({ className }: { className?: string }) => <TempleShape className={cn("size-5 shrink-0", className)} />;
