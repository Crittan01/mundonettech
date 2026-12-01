import { cn } from "@/lib/utils";

type AdminCharacterCountProps = {
  readonly id: string;
  readonly maximum: number;
  readonly className?: string | undefined;
} & (
  | { readonly length: number; readonly current?: never }
  | { readonly current: number; readonly length?: never }
);

export function AdminCharacterCount(props: AdminCharacterCountProps) {
  const count = typeof props.current === "number" ? props.current : props.length;
  const overLimit = count > props.maximum;
  return (
    <p
      id={props.id}
      className={cn(
        "text-right text-xs tabular-nums",
        overLimit ? "font-medium text-destructive" : "text-muted-foreground",
        props.className,
      )}
    >
      {count}/{props.maximum}
      <span className="sr-only"> caracteres</span>
    </p>
  );
}
