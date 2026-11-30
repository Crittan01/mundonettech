"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

interface LiveEditPageSummary {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
}

interface LiveEditSessionPayload {
  readonly active?: boolean;
  readonly canWriteSettings?: boolean;
  readonly pages?: readonly LiveEditPageSummary[];
}

interface ActiveLiveEditState {
  readonly canWriteSettings: boolean;
  readonly pages: readonly LiveEditPageSummary[];
}

const LazyLiveEditOverlay = dynamic(
  () => import("@/components/cms/live-edit-overlay").then(({ LiveEditOverlay }) => LiveEditOverlay),
  { ssr: false },
);

export function LiveEditMount() {
  const [session, setSession] = useState<ActiveLiveEditState | null>(null);

  useEffect(() => {
    const hasHint = document.cookie
      .split(";")
      .some((part) => part.trim() === "mnt_live_edit_hint=1");
    if (!hasHint) return;

    let cancelled = false;
    const controller = new AbortController();

    void (async () => {
      try {
        const response = await fetch("/api/admin/live-edit/session", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok || cancelled) return;
        const payload = (await response.json()) as LiveEditSessionPayload;
        if (!payload.active || !Array.isArray(payload.pages) || cancelled) return;
        setSession({
          canWriteSettings: Boolean(payload.canWriteSettings),
          pages: payload.pages,
        });
      } catch {
        // Silently stay inactive when unauthorized or aborted.
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

  if (!session) return null;
  return <LazyLiveEditOverlay pages={session.pages} canWriteSettings={session.canWriteSettings} />;
}
