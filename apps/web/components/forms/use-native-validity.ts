"use client";

import { useEffect, type RefObject } from "react";

export function useNativeValidity(
  reference: RefObject<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null>,
  error: string | undefined,
): void {
  useEffect(() => {
    reference.current?.setCustomValidity(error ?? "");
  }, [error, reference]);
}
