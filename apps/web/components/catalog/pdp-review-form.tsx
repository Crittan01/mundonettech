"use client";

import { useActionState, useState } from "react";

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
  const [state, action, pending] = useActionState(createReviewAction, initialActionState);
  const [selectedOrderItemId, setSelectedOrderItemId] = useState(
    eligibleItems[0]?.orderItemId ?? "",
  );
  const [rating, setRating] = useState("5");
  const [authorDisplayName, setAuthorDisplayName] = useState(defaultDisplayName);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");

  const selectedItem =
    eligibleItems.find((item) => item.orderItemId === selectedOrderItemId) ?? eligibleItems[0];
  if (!selectedItem) return null;

  return (
    <form
      action={action}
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

      {eligibleItems.length > 1 ? (
        <div className="space-y-1.5">
          <Label htmlFor="pdp-review-order-item">Compra entregada a calificar</Label>
          <Select
            id="pdp-review-order-item"
            value={selectedItem.orderItemId}
            onChange={(event) => setSelectedOrderItemId(event.target.value)}
            disabled={pending}
          >
            {eligibleItems.map((item) => (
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
          required
          disabled={pending}
        />
        <p className="text-xs text-muted-foreground">Mínimo 20 caracteres sobre tu compra real.</p>
      </div>

      <Button type="submit" disabled={pending} aria-busy={pending}>
        {pending ? "Enviando…" : "Enviar reseña a moderación"}
      </Button>

      <FormMessage state={state} />
    </form>
  );
}
