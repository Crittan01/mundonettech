import { describe, expect, it } from "vitest";

import {
  analyzeUxPokaYokeSource,
  auditUxPokaYoke,
  createUxPokaYokeVirtualHost,
  type UxPokaYokeDiagnosticCategory,
} from "../../scripts/lib/ux-poka-yoke-guard.mjs";

function audit(files: Readonly<Record<string, string>>) {
  return auditUxPokaYoke(createUxPokaYokeVirtualHost(files));
}

function findings(files: Readonly<Record<string, string>>, category: UxPokaYokeDiagnosticCategory) {
  return audit(files).diagnostics.filter((diagnostic) => diagnostic.category === category);
}

describe("U6 guarda AST de jerga interna visible", () => {
  it("detecta texto JSX y propiedades label, description, help y placeholder", () => {
    const result = findings(
      {
        "apps/web/components/admin/example-form.tsx": `
          export function ExampleForm() {
            const help = "Escribe puntos básicos.";
            return (
              <section>
                <p>Ingresa centavos COP.</p>
                <Field
                  label="Valor en centavos"
                  description="Comisión en bps"
                  help={help}
                  placeholder="1500 bps"
                />
              </section>
            );
          }
        `,
      },
      "ui-jargon",
    );

    expect(result).toHaveLength(5);
    expect(result.map((diagnostic) => diagnostic.message)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('"centavos"'),
        expect.stringContaining('"bps"'),
        expect.stringContaining('"puntos básicos"'),
      ]),
    );
    expect(new Set(result.map((diagnostic) => diagnostic.file))).toEqual(
      new Set(["apps/web/components/admin/example-form.tsx"]),
    );
  });

  it("detecta copia en descriptores, expresiones, plantillas y propiedades de objetos", () => {
    const result = findings(
      {
        "apps/web/app/admin/(protected)/precios/page.tsx": `
          const fields = [
            {
              label: "Monto en centavos",
              description: "Digita puntos basicos",
              help: "Usa bps",
              placeholder: "Centavos",
            },
          ];
          const copy = { heading: "Porcentaje expresado en bps" };
          export function Example({ invalid }: { invalid: boolean }) {
            const label = invalid ? "Comisión en bps" : "Comisión";
            return (
              <div>
                <h1>{copy.heading}</h1>
                <p>{label}</p>
                <span>{\`Valor en \${"centavos"}\`}</span>
              </div>
            );
          }
        `,
      },
      "ui-jargon",
    );

    expect(result).toHaveLength(7);
    expect(result.every((diagnostic) => diagnostic.line > 1)).toBe(true);
    expect(result.every((diagnostic) => diagnostic.column > 0)).toBe(true);
  });

  it("sigue constantes, parámetros y retornos locales hasta mensajes renderizados", () => {
    const source = `
      function formatBoundedPercentageBps(bps: bigint): string {
        if (bps < 0n || bps > 10_000n) {
          return \`\${bps.toString()} bps\`;
        }
        return \`\${bps / 100n} %\`;
      }

      function combinedError(externalError: string | undefined, localError: string | undefined) {
        return externalError || localError;
      }

      export function PercentageField({
        externalError,
        maxBps,
      }: {
        externalError?: string;
        maxBps: bigint;
      }) {
        function evaluateBoundsError(value: bigint): string | undefined {
          if (value > maxBps) {
            return \`El porcentaje máximo permitido es \${formatBoundedPercentageBps(maxBps)}.\`;
          }
          return undefined;
        }
        const boundsError = evaluateBoundsError(maxBps);
        const error = combinedError(externalError, boundsError);
        return <FieldShell error={error} />;
      }
    `;

    const result = analyzeUxPokaYokeSource("apps/web/components/forms/example.tsx", source);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ category: "ui-jargon", line: 4 });
    expect(result[0]?.message).toContain('"bps"');
  });

  it("acepta identificadores bps, plantillas de cálculo y literales no visibles", () => {
    const result = findings(
      {
        "apps/web/app/api/internal/route.ts": `
          const internalUnit = "bps";
          const field = { bps: 1500n, internalUnit };
          function formatRatePercent(bps: bigint): string {
            const percent = bps / 100n;
            if (percent < 0n) throw new Error("Invalid bps calculation");
            return \`\${percent} %\`;
          }
          export async function GET() {
            const commissionBps = field.bps * 2n;
            return Response.json({ commissionBps, rate: formatRatePercent(commissionBps) });
          }
        `,
        "apps/web/components/forms/example.tsx": `
          export function Percentage({ bps }: { bps: bigint }) {
            const percent = \`\${bps / 100n} %\`;
            return (
              <Field
                label="Porcentaje"
                description="Ingresa un porcentaje entre 0 y 100."
                help="Usa hasta dos decimales."
                placeholder="15,5 %"
              >
                <output>{percent}</output>
              </Field>
            );
          }
        `,
      },
      "ui-jargon",
    );

    expect(result).toEqual([]);
  });

  it("no analiza fuentes fuera de apps/web/components y apps/web/app", () => {
    const result = audit({
      "packages/core/src/example.tsx": `export const view = <p>Ingresa centavos o bps.</p>;`,
      "apps/web/lib/example.tsx": `export const view = <p>Ingresa centavos o bps.</p>;`,
      "apps/web/components/example.tsx": `export const view = <p>Ingresa un porcentaje.</p>;`,
    });

    expect(result.diagnostics).toEqual([]);
    expect(result.stats.files).toBe(1);
  });
});

describe("U6 guarda AST de entradas numéricas", () => {
  const defensiveAttributes: Readonly<Record<string, string>> = {
    onChange: "onChange={(event) => setValue(sanitizeNumericInput(event.target.value))}",
    onKeyDown: "onKeyDown={(event) => rejectInvalidKey(event, /^[0-9]$/)}",
    onBeforeInput: "onBeforeInput={(event) => rejectInvalidBeforeInput(event, /^[0-9]+$/)}",
    onPaste:
      "onPaste={(event) => { event.preventDefault(); applyNumericText(pastedText(event)); }}",
    onDrop: "onDrop={(event) => { event.preventDefault(); applyNumericText(droppedText(event)); }}",
  };

  function defensesExcept(omitted: readonly string[] = []): string {
    return Object.entries(defensiveAttributes)
      .filter(([name]) => !omitted.includes(name))
      .map(([, attribute]) => attribute)
      .join("\n");
  }

  it("mantiene el rechazo de type number directo, por expresión, constante y descriptor", () => {
    const result = findings(
      {
        "apps/web/components/admin/example-form.tsx": `
          const numberType = "number";
          const fields = [
            {
              name: "invoiceStart",
              label: "Inicio del rango",
              type: "number" as const,
              inputMode: "numeric",
            },
          ];
          export function Example({ alternate }: { alternate: boolean }) {
            return (
              <form>
                <input type="number" />
                <Input type={"number"} />
                <input type={numberType} />
                <Input type={alternate ? "text" : \`number\`} />
              </form>
            );
          }
        `,
      },
      "numeric-input",
    );

    expect(result).toHaveLength(5);
    expect(result.map((diagnostic) => diagnostic.line)).toEqual([8, 14, 15, 16, 17]);
    expect(result.every((diagnostic) => diagnostic.message.includes('safe type="text"'))).toBe(
      true,
    );
  });

  it("rechaza text con inputMode sin handlers y decimal con solo onChange", () => {
    const result = findings(
      {
        "apps/web/components/forms/example.tsx": `
          export const view = (
            <>
              <Input type="text" inputMode="numeric" />
              <Input
                type="text"
                inputMode="decimal"
                onChange={(event) => setValue(sanitizeNumericInput(event.target.value))}
              />
            </>
          );
        `,
      },
      "numeric-input",
    );

    expect(result).toHaveLength(2);
    for (const defense of [
      "onChange sanitization",
      "onKeyDown defense",
      "onBeforeInput defense",
      "onPaste defense",
      "onDrop defense",
    ]) {
      expect(result[0]?.message).toContain(defense);
    }
    expect(result[1]?.message).not.toContain("onChange sanitization");
    expect(result[1]?.message).toContain("onKeyDown defense");
    expect(result[1]?.message).toContain("onBeforeInput defense");
    expect(result[1]?.message).toContain("onPaste defense");
    expect(result[1]?.message).toContain("onDrop defense");
  });

  it.each(["onChange", "onKeyDown", "onBeforeInput", "onPaste", "onDrop"])(
    "exige evidencia de %s aunque las demás defensas estén presentes",
    (omitted) => {
      const result = findings(
        {
          "apps/web/components/forms/example.tsx": `
            export const view = (
              <Input
                type="text"
                inputMode="numeric"
                ${defensesExcept([omitted])}
              />
            );
          `,
        },
        "numeric-input",
      );

      expect(result).toHaveLength(1);
      expect(result[0]?.message).toContain(omitted);
    },
  );

  it("no acepta handlers cuya implementación no bloquea ni sanea", () => {
    const result = findings(
      {
        "apps/web/components/forms/example.tsx": `
          export const view = (
            <Input
              type="text"
              inputMode="numeric"
              onChange={(event) => setValue(event.target.value)}
              onKeyDown={(event) => console.log(event.key)}
              onBeforeInput={(event) => console.log(event)}
              onPaste={(event) => console.log(event)}
              onDrop={(event) => console.log(event)}
            />
          );
        `,
      },
      "numeric-input",
    );

    expect(result).toHaveLength(1);
    expect(result[0]?.message).toContain("onChange sanitization or blocking");
    expect(result[0]?.message).toContain("onKeyDown defense");
    expect(result[0]?.message).toContain("onBeforeInput defense");
    expect(result[0]?.message).toContain("onPaste defense");
    expect(result[0]?.message).toContain("onDrop defense");
  });

  it("acepta defensa completa inline con type text o con el default text seguro", () => {
    const result = findings(
      {
        "apps/web/components/forms/example.tsx": `
          export const view = (
            <>
              <Input type="text" inputMode="numeric" ${defensesExcept()} />
              <input inputMode="decimal" ${defensesExcept()} />
            </>
          );
        `,
      },
      "numeric-input",
    );

    expect(result).toEqual([]);
  });

  it("resuelve modos, tipos y defensas mediante constantes, propiedades y spreads", () => {
    const result = findings(
      {
        "apps/web/components/forms/example.tsx": `
          const numericMode = "numeric";
          const config = { mode: "decimal", safeType: "text" };
          const guards = {
            onChange: (event) => setValue(sanitizeNumericInput(event.target.value)),
            onKeyDown: (event) => rejectInvalidKey(event, /^[0-9]$/),
            onBeforeInput: (event) => rejectInvalidBeforeInput(event, /^[0-9]+$/),
            onPaste: (event) => {
              event.preventDefault();
              applyNumericText(pastedText(event));
            },
            onDrop: (event) => {
              event.preventDefault();
              applyNumericText(droppedText(event));
            },
          };
          const descriptor = {
            label: "Cantidad",
            type: "text",
            inputMode: numericMode,
            ...guards,
          };
          export const view = (
            <>
              <Input {...descriptor} />
              <Input
                type={config.safeType}
                inputMode={config.mode}
                {...guards}
              />
            </>
          );
        `,
      },
      "numeric-input",
    );

    expect(result).toEqual([]);
  });

  it("rechaza descriptores incompletos incluso cuando llegan por spread a Input", () => {
    const result = findings(
      {
        "apps/web/components/forms/example.tsx": `
          const descriptor = {
            label: "Cantidad",
            type: "text",
            inputMode: "numeric",
            onChange: (event) => setValue(sanitizeNumericInput(event.target.value)),
          };
          export const view = <Input {...descriptor} />;
        `,
      },
      "numeric-input",
    );

    expect(result).toHaveLength(2);
    for (const diagnostic of result) {
      expect(diagnostic.message).toContain("onKeyDown defense");
      expect(diagnostic.message).toContain("onPaste defense");
      expect(diagnostic.message).toContain("onDrop defense");
    }
  });

  it("acepta handlers nombrados con saneamiento y preventDefault comprobables", () => {
    const result = findings(
      {
        "apps/web/components/forms/example.tsx": `
          function handleChange(event) {
            setValue(event.target.value.replace(/\\D/g, ""));
          }
          function handleKeyDown(event) {
            if (!/^[0-9]$/.test(event.key)) event.preventDefault();
          }
          function handleBeforeInput(event) {
            if (!/^[0-9]+$/.test(event.data)) event.preventDefault();
          }
          function handlePaste(event) {
            event.preventDefault();
          }
          function handleDrop(event) {
            event.preventDefault();
          }
          export const view = (
            <Input
              type="text"
              inputMode="numeric"
              onChange={handleChange}
              onKeyDown={handleKeyDown}
              onBeforeInput={handleBeforeInput}
              onPaste={handlePaste}
              onDrop={handleDrop}
            />
          );
        `,
      },
      "numeric-input",
    );

    expect(result).toEqual([]);
  });

  it("reconoce saneamiento en actualizadores funcionales y bloqueo por validación", () => {
    const result = findings(
      {
        "apps/web/components/forms/example.tsx": `
          function updateValue(value: string) {
            setValue(formatColombianPhoneInput(value));
          }
          export const view = (
            <>
              <Input
                type="text"
                inputMode="numeric"
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    quantity: event.target.value.replace(/\\D/g, ""),
                  }))
                }
                onKeyDown={(event) => rejectInvalidKey(event, /^[0-9]$/)}
                onBeforeInput={(event) => event.preventDefault()}
                onPaste={(event) => event.preventDefault()}
                onDrop={(event) => event.preventDefault()}
              />
              <Input
                type="text"
                inputMode="numeric"
                onChange={(event) => {
                  if (!/^[0-9]*$/.test(event.target.value)) return;
                  setValue(event.target.value);
                }}
                onKeyDown={(event) => rejectInvalidKey(event, /^[0-9]$/)}
                onBeforeInput={(event) => event.preventDefault()}
                onPaste={(event) => event.preventDefault()}
                onDrop={(event) => event.preventDefault()}
              />
              <Input
                type="text"
                inputMode="numeric"
                onChange={(event) => updateValue(event.target.value)}
                onKeyDown={(event) => rejectInvalidKey(event, /^[0-9]$/)}
                onBeforeInput={(event) => event.preventDefault()}
                onPaste={(event) => event.preventDefault()}
                onDrop={(event) => event.preventDefault()}
              />
            </>
          );
        `,
      },
      "numeric-input",
    );

    expect(result).toEqual([]);
  });

  it("propaga inputMode y handlers desde wrappers locales", () => {
    const result = findings(
      {
        "apps/web/components/forms/example.tsx": `
          function Bridge({ inputMode, onChange }: { inputMode: "text" | "numeric"; onChange: (event) => void }) {
            return (
              <Input
                type="text"
                inputMode={inputMode}
                onChange={onChange}
                onKeyDown={(event) => rejectInvalidKey(event, /^[0-9]$/)}
                onBeforeInput={(event) => rejectInvalidBeforeInput(event, /^[0-9]+$/)}
                onPaste={(event) => event.preventDefault()}
                onDrop={(event) => event.preventDefault()}
              />
            );
          }
          function UnsafeBridge({ inputMode }: { inputMode: "text" | "numeric" }) {
            return <Input type="text" inputMode={inputMode} />;
          }
          export const view = (
            <>
              <Bridge
                inputMode="numeric"
                onChange={(event) => setValue(sanitizeNumericInput(event.target.value))}
              />
              <UnsafeBridge inputMode="text" />
              <UnsafeBridge inputMode="numeric" />
            </>
          );
        `,
      },
      "numeric-input",
    );

    expect(result).toHaveLength(1);
    expect(result[0]?.message).toContain("onChange sanitization or blocking");
  });

  it("exime solo readOnly o disabled estáticamente verdaderos", () => {
    const result = findings(
      {
        "apps/web/components/forms/example.tsx": `
          export function Example({ pending }: { pending: boolean }) {
            return (
              <>
                <Input inputMode="numeric" readOnly />
                <input inputMode="decimal" disabled={true} />
                <Input inputMode="numeric" disabled={pending} />
                <Input inputMode="numeric" readOnly={false} />
              </>
            );
          }
        `,
      },
      "numeric-input",
    );

    expect(result).toHaveLength(2);
    expect(result.map((diagnostic) => diagnostic.line)).toEqual([7, 8]);
  });

  it("descarta configuraciones no UI y tipos no numéricos", () => {
    const result = findings(
      {
        "apps/web/app/admin/(protected)/facturacion/page.tsx": `
          const chartValue = { type: "number", role: "metric" };
          const inputTypes = { safe: "text" };
          export const view = (
            <form>
              <Input type={inputTypes.safe} />
              <Input type="date" />
              <input type="hidden" />
              <output>{chartValue.role}</output>
            </form>
          );
        `,
      },
      "numeric-input",
    );

    expect(result).toEqual([]);
  });

  it("resuelve variables locales sombreadas al ámbito más cercano y no al más externo", () => {
    const result = auditUxPokaYoke(
      createUxPokaYokeVirtualHost({
        "apps/web/components/forms/shadowed.tsx": `
          const label = "Valor en pesos COP";
          const inputType = "text";
          export function Shadowed() {
            const label = "Valor en centavos COP";
            const inputType = "number";
            return (
              <>
                <p>{label}</p>
                <Input type={inputType} />
              </>
            );
          }
        `,
      }),
    ).diagnostics;

    expect(result.map((diagnostic) => diagnostic.category)).toEqual(["ui-jargon", "numeric-input"]);
  });

  it("detecta spreads {...props} y {...rest} en wrappers locales, concatenaciones y comparaciones falsas", () => {
    const result = findings(
      {
        "apps/web/components/forms/spreads.tsx": `
          function ForwardAll(props: Record<string, unknown>) {
            return <Input {...props} />;
          }
          function ForwardRest({ id, ...rest }: { id: string; inputMode?: string }) {
            return <Input id={id} {...rest} />;
          }
          const sharedMode = { inputMode: "numeric" };
          export const view = (
            <>
              <ForwardAll type="number" />
              <ForwardRest id="qty" inputMode="numeric" />
              <Input type={"num" + "ber"} />
              <Input type={\`\${"num"}ber\`} />
              <Input inputMode="numeric" disabled={true !== true} />
              <Input inputMode="tel" />
              <Input {...sharedMode} />
              <Input {...sharedMode} />
            </>
          );
        `,
      },
      "numeric-input",
    );

    // 1 descriptor object (sharedMode) + 8 unsafe <Input> sites (both sharedMode spreads reported)
    expect(result).toHaveLength(9);
    expect(result.filter((diagnostic) => diagnostic.line >= 17).map((d) => d.line)).toEqual([
      17, 18,
    ]);
  });

  it("detecta jerga prohibida ampliada (medianoche, DANE por coma, zonas Flex, helperText y admin-help.ts) sin bloquear Mercado Envíos Flex", () => {
    const result = findings(
      {
        "apps/web/components/admin/logistics-sample.tsx": `
          export const badCopy = {
            helperText: "Ingresa minutos desde medianoche",
            description: "Escribe códigos DANE separados por coma",
            subtitle: "Configura zonas Flex locales",
            note: "Envío por Mercado Envíos Flex de Mercado Libre",
          };
        `,
        "packages/core/src/admin-help.ts": `
          export const help = [
            {
              purpose: "Gestiona Entrega local Flex",
              securityTip: "Valida en centavos COP.",
            },
          ];
        `,
      },
      "ui-jargon",
    );

    expect(result).toHaveLength(5);
    expect(result.some((diagnostic) => diagnostic.message.includes("Mercado"))).toBe(false);
  });
});
