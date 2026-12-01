import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  actionError,
  actionSuccess,
  formEntries,
  formSnapshot,
  formString,
  initialActionState,
  type ActionState,
} from "../../apps/web/lib/action-state";
import { parseDecimalCopToCents, rfmClasses } from "../../packages/core/dist/index.js";
import { loadActionModule } from "./a2-action-loader";

const createSegmentMock = vi.fn();
const revalidatePathMock = vi.fn();

class AdminAuthorizationError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

class LifecycleError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

class AdminOperationRateLimitError extends Error {
  readonly retryAfterSeconds = 60;
}

type CreateSegmentAction = (previous: ActionState, formData: FormData) => Promise<ActionState>;

const { createSegmentAction } = loadActionModule<{
  createSegmentAction: CreateSegmentAction;
}>("admin-lifecycle", {
  "@mundonettech/core": { parseDecimalCopToCents, rfmClasses },
  "next/cache": { revalidatePath: revalidatePathMock },
  "@/lib/action-state": {
    actionError,
    actionSuccess,
    formEntries,
    formSnapshot,
    formString,
  },
  "@/lib/db": { getDatabase: () => ({}) },
  "@/lib/lifecycle": {
    segmentationService: () => ({ createSegment: createSegmentMock }),
    lifecycleService: () => ({}),
  },
  "@/lib/security/admin-auth": {
    getAdminSession: vi.fn(async () => ({
      profile: { id: "11111111-1111-4111-8111-111111111111" },
    })),
    AdminAuthorizationError,
  },
  "@/lib/security/request-context": {
    getRequestSecurityContext: vi.fn(async () => ({
      ipHash: new Uint8Array(32),
      userAgentHash: null,
    })),
  },
  "@mundonettech/db": {
    consumeAdminOperationRateLimit: vi.fn(),
    AdminOperationRateLimitError,
    LifecycleError,
  },
});

const segmentId = "22222222-2222-4222-8222-222222222222";

function segmentForm(): FormData {
  const form = new FormData();
  form.set("name", "Segmento exacto U4");
  form.set("description", "Validación de importes exactos.");
  form.set("rfmClass", "");
  form.set("minFrequency", "1");
  form.set("maxFrequency", "10");
  form.set("lastPurchaseWithinDays", "30");
  form.set("lastPurchaseOlderThanDays", "15");
  return form;
}

beforeEach(() => {
  createSegmentMock.mockReset();
  createSegmentMock.mockResolvedValue({ id: segmentId });
  revalidatePathMock.mockClear();
});

describe("U4 Crecimiento — serialización monetaria de Server Actions", () => {
  it("acepta los enteros exactos emitidos por CopCurrencyInput", async () => {
    const form = segmentForm();
    form.set("minNetLtvCents", "12345");
    form.set("maxNetLtvCents", "20000");

    const result = await createSegmentAction(initialActionState, form);

    expect(result.status, result.message).toBe("success");
    expect(createSegmentMock).toHaveBeenCalledTimes(1);
    expect(createSegmentMock.mock.calls[0]?.[0]).toMatchObject({
      definition: { minNetLtvCents: "12345", maxNetLtvCents: "20000" },
    });
    expect(revalidatePathMock).toHaveBeenCalledWith(`/admin/segmentos?segmento=${segmentId}`);
  });

  it("mantiene la compatibilidad con el formato COP decimal anterior", async () => {
    const form = segmentForm();
    form.set("minNetLtvCop", "123,45");
    form.set("maxNetLtvCop", "200.00");

    const result = await createSegmentAction(initialActionState, form);

    expect(result.status, result.message).toBe("success");
    expect(createSegmentMock.mock.calls[0]?.[0]).toMatchObject({
      definition: { minNetLtvCents: "12345", maxNetLtvCents: "20000" },
    });
  });

  it("rechaza entradas monetarias ambiguas sin llamar al dominio", async () => {
    const form = segmentForm();
    form.set("minNetLtvCents", "12345");
    form.set("minNetLtvCop", "123,45");
    form.set("maxNetLtvCents", "20000");

    const result = await createSegmentAction(initialActionState, form);

    expect(result.status).toBe("error");
    expect(createSegmentMock).not.toHaveBeenCalled();
  });

  it.each(["12.34", "-1", "1e3", "9223372036854775808"])(
    "rechaza serializaciones no enteras o fuera de INT8: %s",
    async (value) => {
      const form = segmentForm();
      form.set("minNetLtvCents", value);
      form.set("maxNetLtvCents", "20000");

      const result = await createSegmentAction(initialActionState, form);

      expect(result.status).toBe("error");
      expect(createSegmentMock).not.toHaveBeenCalled();
    },
  );
});
