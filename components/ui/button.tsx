// A button in the site's style, with shadcn's Button props (variant, size), so its examples work as written.

import { cn } from "@/lib/utils";

const VARIANT = {
  default: "bg-foreground text-background hover:opacity-90",
  outline: "border border-border bg-background hover:bg-muted",
  destructive: "bg-red-600 text-white hover:bg-red-600/90",
  ghost: "text-muted-foreground hover:bg-muted hover:text-foreground",
} as const;

const SIZE = {
  default: "h-9 px-4",
  sm: "h-8 px-3 text-xs",
  icon: "size-9",
} as const;

export function Button({
  variant = "default",
  size = "default",
  type = "button",
  className,
  ...props
}: React.ComponentProps<"button"> & { variant?: keyof typeof VARIANT; size?: keyof typeof SIZE }) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-2 rounded-full text-sm font-medium whitespace-nowrap transition-[color,background-color,opacity]",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground disabled:pointer-events-none disabled:opacity-50",
        VARIANT[variant],
        SIZE[size],
        className,
      )}
      {...props}
    />
  );
}
