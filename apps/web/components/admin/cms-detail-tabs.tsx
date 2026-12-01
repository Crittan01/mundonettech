"use client";

import { useEffect, useState, type ReactNode } from "react";

import { AdminTabs } from "@/components/admin/ui";

export function CmsDetailTabs({
  pageContent,
  blocksContent,
  blockCount,
}: {
  readonly pageContent: ReactNode;
  readonly blocksContent: ReactNode;
  readonly blockCount: number;
}) {
  const [activeTabId, setActiveTabId] = useState("pagina");

  useEffect(() => {
    const selectHashTarget = () => {
      if (window.location.hash.startsWith("#block-")) {
        setActiveTabId("bloques");
      }
    };
    selectHashTarget();
    window.addEventListener("hashchange", selectHashTarget);
    return () => window.removeEventListener("hashchange", selectHashTarget);
  }, []);

  return (
    <AdminTabs
      ariaLabel="Secciones de la página editorial"
      activeTabId={activeTabId}
      onTabChange={setActiveTabId}
      tabs={[
        { id: "pagina", label: "Página y publicación", content: pageContent },
        {
          id: "bloques",
          label: "Bloques y versiones",
          badge: <span className="text-xs tabular-nums">{blockCount}</span>,
          content: blocksContent,
        },
      ]}
    />
  );
}
