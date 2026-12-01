import type { ClipboardEvent, DragEvent, KeyboardEvent } from "react";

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
  return navigationKeys.has(event.key) || ((event.ctrlKey || event.metaKey) && !event.altKey);
}

export function rejectInvalidKey(event: KeyboardEvent<HTMLInputElement>, allowed: RegExp): void {
  if (!isEditingKey(event) && event.key.length === 1 && !allowed.test(event.key)) {
    event.preventDefault();
  }
}

export function pastedText(event: ClipboardEvent<HTMLInputElement>): string {
  return event.clipboardData.getData("text");
}

export function droppedText(event: DragEvent<HTMLInputElement>): string {
  return event.dataTransfer.getData("text");
}

export function valueWithInsertedText(input: HTMLInputElement, text: string): string {
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? start;
  return `${input.value.slice(0, start)}${text}${input.value.slice(end)}`;
}
