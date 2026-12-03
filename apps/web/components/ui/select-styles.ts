import { cn } from "../../lib/utils";

export interface SelectStyleOptions {
  className?: string | undefined;
  compact?: boolean;
  fullWidth?: boolean;
  focusRing?: boolean;
}

export function selectStyles({
  className,
  compact = false,
  fullWidth = true,
  focusRing = true,
}: SelectStyleOptions = {}): string {
  return cn(
    "max-w-full rounded-xl border border-input bg-card px-3.5 text-base text-foreground shadow-2xs transition-[border-color,box-shadow,background-color] duration-150 hover:border-primary/60 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:focus-visible:ring-destructive sm:text-sm",
    compact ? "h-11 sm:h-10" : "h-11",
    fullWidth && "w-full",
    focusRing &&
      "outline-hidden focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring",
    className,
  );
}
