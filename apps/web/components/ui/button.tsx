import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "relative inline-flex max-w-full shrink items-center justify-center gap-2 rounded-full text-center text-sm font-semibold whitespace-normal transition-[color,background-color,border-color,box-shadow,transform,translate,scale] duration-150 outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 motion-safe:active:scale-[0.975] sm:shrink-0 sm:whitespace-nowrap [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "mnt-btn-primary bg-primary text-primary-foreground hover:bg-primary/92 motion-safe:hover:-translate-y-px",
        destructive:
          "mnt-btn-destructive bg-destructive text-destructive-foreground hover:bg-destructive/92 motion-safe:hover:-translate-y-px",
        outline:
          "border border-border bg-card text-foreground shadow-2xs hover:border-primary/50 hover:bg-accent/75 hover:text-accent-foreground hover:shadow-xs motion-safe:hover:-translate-y-px",
        secondary:
          "border border-border/75 bg-secondary text-secondary-foreground shadow-2xs hover:border-primary/40 hover:bg-secondary/85 motion-safe:hover:-translate-y-px",
        ghost: "hover:bg-accent/75 hover:text-accent-foreground",
        link: "rounded-sm text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "min-h-10 px-5 py-2",
        sm: "min-h-9 px-3.5 py-1.5 text-xs",
        lg: "min-h-11 px-7 py-2.5",
        icon: "size-10 shrink-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot : "button";

  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}
