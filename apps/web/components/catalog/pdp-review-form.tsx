"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useId, useRef, useState } from "react";

import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { initialActionState } from "@/lib/action-state";
import { createReviewAction } from "@/lib/actions/postsale";

export interface EligiblePdpReviewItem {
  readonly orderId: string;
  readonly orderNumber: string;
  readonly orderItemId: string;
  readonly titleSnapshot: string;
  readonly skuSnapshot: string;
  readonly deliveredAt: string;
}

export function PdpReviewForm({
  eligibleItems,
  defaultDisplayName = "",
}: {
  readonly eligibleItems: readonly EligiblePdpReviewItem[];
  readonly defaultDisplayName?: string;
}) {
  const router = useRouter();
  const bodyHelpId = useId();
  const [state, action, pending] = useActionState(createReviewAction, initialActionState);
  const [submittedIds, setSubmittedIds] = useState<readonly string[]>([]);
  const lastSubmittedRef = useRef<string | null>(null);
  const remainingItems = eligibleItems.filter((item) => !submittedIds.includes(item.orderItemId));

  const [selectedOrderItemId, setSelectedOrderItemId] = useState(
    eligibleItems[0]?.orderItemId ?? "",
  );
  const [rating, setRating] = useState("5");
  const [authorDisplayName, setAuthorDisplayName] = useState(defaultDisplayName);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");

  useEffect(() => {
    if (state.status !== "success") return;
    const submittedId = lastSubmittedRef.current;
    if (submittedId) {
      setSubmittedIds((prev) => (prev.includes(submittedId) ? prev : [...prev, submittedId]));
    }
    setRating("5");
    setTitle("");
    setBody("");
    router.refresh();
  }, [router, state]);

  if (remainingItems.length === 0) {
    return (
      <div
        role="status"
        data-testid="pdp-review-submitted"
        className="rounded-xl border border-success/40 bg-card p-4 text-sm text-foreground shadow-xs"
      >
        <p className="font-semibold text-success">
          Ya enviaste tu reseña verificada para este producto.
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {state.message ??
            "Aparecerá publicada en esta página en cuanto nuestro equipo complete la verificación."}
        </p>
      </div>
    );
  }

  const selectedItem =
    remainingItems.find((item) => item.orderItemId === selectedOrderItemId) ?? remainingItems[0]!;

  return (
    <form
      action={action}
      onSubmit={() => {
        lastSubmittedRef.current = selectedItem.orderItemId;
      }}
      aria-busy={pending}
      data-testid="pdp-verified-review-form"
      className="space-y-4 rounded-2xl border border-primary/25 bg-card p-5 shadow-xs"
    >
      <input type="hidden" name="channel" value="account" />
      <input type="hidden" name="orderId" value={selectedItem.orderId} />
      <input type="hidden" name="orderItemId" value={selectedItem.orderItemId} />
      <input type="hidden" name="idempotencyKey" value={`pdp-review-${selectedItem.orderItemId}`} />

      <div>
        <h3 className="text-base font-bold text-foreground">Escribe tu reseña verificada</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Pedido <span className="font-mono">{selectedItem.orderNumber}</span> · SKU{" "}
          <span className="font-mono">{selectedItem.skuSnapshot}</span>. Tu reseña pasará por
          moderación antes de publicarse.
        </p>
      </div>

      {remainingItems.length > 1 ? (
        <div className="space-y-1.5">
          <Label htmlFor="pdp-review-order-item">Compra entregada a calificar</Label>
          <Select
            id="pdp-review-order-item"
            value={selectedItem.orderItemId}
            onChange={(event) => setSelectedOrderItemId(event.target.value)}
            disabled={pending}
          >
            {remainingItems.map((item) => (
              <option key={item.orderItemId} value={item.orderItemId}>
                {item.orderNumber} · {item.skuSnapshot}
              </option>
            ))}
          </Select>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="pdp-review-rating">Calificación</Label>
          <Select
            id="pdp-review-rating"
            name="rating"
            value={rating}
            onChange={(event) => setRating(event.target.value)}
            disabled={pending}
            required
          >
            {[5, 4, 3, 2, 1].map((score) => (
              <option key={score} value={score}>
                {score} {score === 1 ? "estrella" : "estrellas"}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pdp-review-author">Nombre público</Label>
          <Input
            id="pdp-review-author"
            name="authorDisplayName"
            value={authorDisplayName}
            onChange={(event) => setAuthorDisplayName(event.target.value)}
            minLength={2}
            maxLength={80}
            required
            disabled={pending}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="pdp-review-title">Título</Label>
        <Input
          id="pdp-review-title"
          name="title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          minLength={3}
          maxLength={120}
          required
          disabled={pending}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="pdp-review-body">Tu experiencia con el producto</Label>
        <Textarea
          id="pdp-review-body"
          name="body"
          value={body}
          onChange={(event) => setBody(event.target.value)}
          minLength={20}
          maxLength={2000}
          aria-describedby={bodyHelpId}
          required
          disabled={pending}
        />
        <p id={bodyHelpId} className="text-xs text-muted-foreground">
          Mínimo 20 caracteres sobre tu compra real.
        </p>
      </div>

      <p className="text-xs leading-5 text-muted-foreground">
        Al publicar autorizas mostrar tu nombre público y opinión en esta ficha conforme a nuestra{" "}
        <Link
          href="/legal/privacidad"
          className="font-medium text-primary underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          política de tratamiento de datos (Ley 1581)
        </Link>
        .
      </p>

      <Button type="submit" disabled={pending} aria-busy={pending}>
        {pending ? "Enviando…" : "Enviar reseña a moderación"}
      </Button>

      <FormMessage state={state} />
    </form>
  );
}
