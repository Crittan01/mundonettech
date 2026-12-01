import type { ClipboardEvent, KeyboardEvent } from "react";

const navigationKeys = new Set([
  "Backspace",
  "Delete",
  "Tab",
  "Escape",
  "Enter",
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
]);

export function isEditingKey(event: KeyboardEvent<HTMLInputElement>): boolean {
  return navigationKeys.has(event.key) || event.ctrlKey || event.metaKey || event.altKey;
}

export function rejectInvalidKey(event: KeyboardEvent<HTMLInputElement>, allowed: RegExp): void {
  if (!isEditingKey(event) && event.key.length === 1 && !allowed.test(event.key)) {
    event.preventDefault();
  }
}

export function pastedText(event: ClipboardEvent<HTMLInputElement>): string {
  return event.clipboardData.getData("text");
}
