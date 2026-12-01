import {
  assertRedirectAllowed,
  isReservedRedirectSource,
  isReservedRedirectTarget,
  normalizeRedirectPath,
  redirectChain,
  type RedirectEdge,
} from "@mundonettech/core/url-redirect";

export interface RedirectContextEdge extends RedirectEdge {
  readonly id: string;
}

export interface RedirectDraft {
  readonly fromPath: string;
  readonly toPath: string;
  readonly active: boolean;
  readonly currentId?: string | undefined;
}

export interface RedirectValidation {
  readonly fromError?: string | undefined;
  readonly toError?: string | undefined;
  readonly normalizedFrom?: string | undefined;
  readonly normalizedTo?: string | undefined;
  readonly chain: readonly string[];
  readonly valid: boolean;
}

function specificPathError(value: string): string | undefined {
  if (!value) return "Esta ruta es obligatoria.";
  if (value.length > 2048) return "La ruta admite máximo 2.048 caracteres.";
  if (value.trim() !== value) return "Elimina los espacios al inicio y al final.";
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith("//")) {
    return "Usa una ruta relativa que inicie con /, sin protocolo ni dominio.";
  }
  if (!value.startsWith("/")) return "La ruta debe iniciar con / y no incluir el dominio.";
  if (/[?#]/.test(value))
    return "No incluyas parámetros de consulta ni fragmentos; el sistema conserva la consulta original.";
  if (value.includes("\\")) return "Usa barras / y evita barras invertidas.";
  if (value.includes("//")) return "Evita barras repetidas dentro de la ruta.";
  if (/(?:^|\/)\.\.?(?:\/|$)/.test(value) || /%2e|%2f|%5c|%3f|%23|%25/i.test(value)) {
    return "No uses traversal, barras codificadas ni segmentos codificados ambiguos.";
  }
  return undefined;
}

function normalizeForValidation(value: string): { value?: string; error?: string } {
  const specific = specificPathError(value);
  if (specific) return { error: specific };
  try {
    return { value: normalizeRedirectPath(value) };
  } catch {
    return {
      error:
        "La ruta contiene codificación, controles o segmentos no permitidos. Usa una ruta local inequívoca.",
    };
  }
}

export function validateRedirectDraft(
  draft: RedirectDraft,
  edges: readonly RedirectContextEdge[],
): RedirectValidation {
  const from = normalizeForValidation(draft.fromPath);
  const to = normalizeForValidation(draft.toPath);
  let fromError = from.error;
  let toError = to.error;

  if (from.value && isReservedRedirectSource(from.value)) {
    fromError =
      "Esta ruta está reservada para autenticación, cuenta, legal, comercio, seguimiento o infraestructura. Elige una ruta histórica no protegida.";
  }
  if (!fromError && from.value) {
    const hasActiveDuplicate = edges.some((edge) => {
      if (edge.active === false || edge.deletedAt || edge.id === draft.currentId) return false;
      try {
        return normalizeRedirectPath(edge.fromPath) === from.value;
      } catch {
        return false;
      }
    });
    if (hasActiveDuplicate) {
      fromError =
        "Ya existe otra redirección activa con esta ruta de origen. Edita la existente o elige otra ruta.";
    }
  }
  if (to.value && isReservedRedirectTarget(to.value)) {
    toError =
      "El destino no puede apuntar a administración, API, infraestructura, bajas ni referidos.";
  }

  let chain: readonly string[] = [];
  if (from.value && to.value && !fromError && !toError) {
    if (from.value === to.value) {
      toError = "El destino no puede ser igual al origen: crearía un bucle directo.";
    } else if (draft.active) {
      try {
        assertRedirectAllowed(from.value, to.value, edges, {
          ...(draft.currentId ? { excludeId: draft.currentId } : {}),
        });
        const candidateEdges: RedirectContextEdge[] = [
          ...edges.filter(
            (edge) =>
              edge.active !== false &&
              !edge.deletedAt &&
              edge.id !== draft.currentId &&
              normalizeRedirectPath(edge.fromPath) !== from.value,
          ),
          {
            id: draft.currentId ?? "candidate",
            fromPath: from.value,
            toPath: to.value,
            active: true,
          },
        ];
        chain = redirectChain(from.value, candidateEdges);
      } catch {
        toError =
          "Esta conexión cierra un bucle o supera el máximo de 100 saltos. Elige otro destino.";
      }
    } else {
      chain = [from.value, to.value];
    }
  }

  return {
    ...(fromError ? { fromError } : {}),
    ...(toError ? { toError } : {}),
    ...(from.value ? { normalizedFrom: from.value } : {}),
    ...(to.value ? { normalizedTo: to.value } : {}),
    chain,
    valid: !fromError && !toError,
  };
}

export function normalizeRedirectInput(value: string): string {
  try {
    return normalizeRedirectPath(value.trim());
  } catch {
    return value.trim();
  }
}

export function redirectPreviewLabel(validation: RedirectValidation): string {
  if (!validation.valid || validation.chain.length === 0) {
    return "Completa dos rutas válidas para revisar el recorrido.";
  }
  const hops = validation.chain.length - 1;
  return `${hops} ${hops === 1 ? "salto" : "saltos"} hasta ${validation.chain.at(-1)!}`;
}
