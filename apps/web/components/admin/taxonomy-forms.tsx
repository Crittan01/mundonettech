"use client";

import { Plus, Save, Trash2 } from "lucide-react";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";

import { AdminConfirmDialog } from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
import { FieldHelpHint, StrictIntegerInput } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { initialActionState } from "@/lib/action-state";
import {
  archiveBrandAction,
  archiveCategoryAction,
  createBrandAction,
  createCategoryAction,
  updateBrandAction,
  updateCategoryAction,
} from "@/lib/actions/admin-taxonomy";

export interface CategoryOption {
  readonly id: string;
  readonly name: string;
  readonly depth: number;
  readonly materializedPath: string;
}

export interface EditableCategory {
  readonly id: string;
  readonly parentId: string | null;
  readonly name: string;
  readonly slug: string;
  readonly description: string | null;
  readonly materializedPath: string;
  readonly position: number;
  readonly productCount: number;
  readonly childCount: number;
}

export interface EditableBrand {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly description: string | null;
  readonly productCount: number;
  readonly deviceCount: number;
}

function slugifyTaxonomy(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

const textareaClass =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

export function CreateCategoryForm({
  parentOptions,
}: {
  readonly parentOptions: readonly CategoryOption[];
}) {
  const [state, action, pending] = useActionState(createCategoryAction, initialActionState);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [resetTick, setResetTick] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const handledSuccess = useRef(state);

  useEffect(() => {
    if (state.status === "success" && handledSuccess.current !== state) {
      handledSuccess.current = state;
      formRef.current?.reset();
      setName("");
      setSlug("");
      setSlugEdited(false);
      setResetTick((tick) => tick + 1);
    }
  }, [state]);

  return (
    <form
      ref={formRef}
      key={resetTick}
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="space-y-4"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="new-category-name">Nombre de la categoría</Label>
          <Input
            id="new-category-name"
            name="name"
            required
            minLength={2}
            maxLength={120}
            placeholder="Ej. Audio profesional"
            value={name}
            onChange={(event) => {
              const nextName = event.target.value;
              setName(nextName);
              if (!slugEdited) setSlug(slugifyTaxonomy(nextName));
            }}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="new-category-slug">Slug URL</Label>
          <Input
            id="new-category-slug"
            name="slug"
            required
            minLength={2}
            maxLength={120}
            pattern="^[a-z0-9]+(?:-[a-z0-9]+)*$"
            placeholder="audio-profesional"
            className="font-mono"
            value={slug}
            onChange={(event) => {
              setSlugEdited(true);
              setSlug(event.target.value.toLowerCase());
            }}
          />
          <FieldHelpHint
            description="Identificador único en minúsculas (ej. audio-profesional)."
            impact="Ruta pública /categoria/[slug]"
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="new-category-parent">Categoría padre (opcional)</Label>
          <Select id="new-category-parent" name="parentId" defaultValue="">
            <option value="">Categoría raíz (nivel principal)</option>
            {parentOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {"— ".repeat(option.depth)}
                {option.name}
              </option>
            ))}
          </Select>
        </div>
        <StrictIntegerInput
          id="new-category-position"
          name="position"
          label="Orden de aparición"
          defaultValue="0"
          min={0}
          max={100_000}
          description="Número entero ≥ 0. Menor número aparece primero."
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="new-category-description">Descripción corta (opcional)</Label>
        <textarea
          id="new-category-description"
          name="description"
          rows={2}
          maxLength={500}
          placeholder="Resume qué productos viven en esta categoría."
          className={textareaClass}
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          <Plus className="size-4" aria-hidden="true" />
          <span>{pending ? "Creando categoría…" : "Crear categoría"}</span>
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function EditCategoryForm({
  category,
  parentOptions,
}: {
  readonly category: EditableCategory;
  readonly parentOptions: readonly CategoryOption[];
}) {
  const [state, action, pending] = useActionState(updateCategoryAction, initialActionState);
  const availableParents = parentOptions.filter(
    (option) =>
      option.id !== category.id && !option.materializedPath.startsWith(category.materializedPath),
  );
  const parentLocked = category.childCount > 0;

  return (
    <form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="space-y-3"
    >
      <input type="hidden" name="categoryId" value={category.id} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1">
          <Label htmlFor={`cat-name-${category.id}`}>Nombre</Label>
          <Input
            id={`cat-name-${category.id}`}
            name="name"
            required
            minLength={2}
            maxLength={120}
            defaultValue={category.name}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`cat-slug-${category.id}`}>Slug</Label>
          <Input
            id={`cat-slug-${category.id}`}
            name="slug"
            required
            minLength={2}
            maxLength={120}
            pattern="^[a-z0-9]+(?:-[a-z0-9]+)*$"
            defaultValue={category.slug}
            className="font-mono"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`cat-parent-${category.id}`}>Categoría padre</Label>
          {parentLocked ? (
            <input type="hidden" name="parentId" value={category.parentId ?? ""} />
          ) : null}
          <Select
            id={`cat-parent-${category.id}`}
            name={parentLocked ? undefined : "parentId"}
            defaultValue={category.parentId ?? ""}
            disabled={parentLocked}
          >
            <option value="">Categoría raíz</option>
            {availableParents.map((option) => (
              <option key={option.id} value={option.id}>
                {"— ".repeat(option.depth)}
                {option.name}
              </option>
            ))}
          </Select>
          {parentLocked ? (
            <p className="text-[11px] text-muted-foreground">
              Mueve primero sus subcategorías antes de cambiar el nivel.
            </p>
          ) : null}
        </div>
        <StrictIntegerInput
          id={`cat-pos-${category.id}`}
          name="position"
          label="Orden"
          defaultValue={String(category.position)}
          min={0}
          max={100_000}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`cat-desc-${category.id}`}>Descripción</Label>
        <Input
          id={`cat-desc-${category.id}`}
          name="description"
          maxLength={500}
          defaultValue={category.description ?? ""}
          placeholder="Sin descripción"
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          <Save className="size-3.5" aria-hidden="true" />
          <span>{pending ? "Guardando…" : "Guardar cambios"}</span>
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function ArchiveCategoryForm({ category }: { readonly category: EditableCategory }) {
  const [state, action, pending] = useActionState(archiveCategoryAction, initialActionState);
  const [open, setOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const blocked = category.productCount > 0 || category.childCount > 0;

  return (
    <div className="space-y-2">
      <form ref={formRef} action={action} aria-busy={pending}>
        <input type="hidden" name="categoryId" value={category.id} />
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={pending || blocked}
          title={
            blocked
              ? "Reasigna primero productos y subcategorías activas antes de archivar."
              : undefined
          }
          onClick={() => setOpen(true)}
        >
          <Trash2 className="size-3.5" aria-hidden="true" />
          <span>{pending ? "Archivando…" : "Archivar"}</span>
        </Button>
      </form>
      <AdminConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Archivar categoría «${category.name}»`}
        description="Esta categoría dejará de mostrarse en el catálogo y en la tienda pública. Podrás auditar el cambio en el historial."
        confirmLabel="Confirmar archivo"
        busy={pending}
        onConfirm={() => {
          setOpen(false);
          startTransition(() => {
            formRef.current?.requestSubmit();
          });
        }}
      />
      <FormMessage state={state} />
    </div>
  );
}

export function CreateBrandForm() {
  const [state, action, pending] = useActionState(createBrandAction, initialActionState);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const handledSuccess = useRef(state);

  useEffect(() => {
    if (state.status === "success" && handledSuccess.current !== state) {
      handledSuccess.current = state;
      formRef.current?.reset();
      setName("");
      setSlug("");
      setSlugEdited(false);
    }
  }, [state]);

  return (
    <form
      ref={formRef}
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="space-y-4"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="new-brand-name">Nombre de la marca</Label>
          <Input
            id="new-brand-name"
            name="name"
            required
            minLength={2}
            maxLength={120}
            placeholder="Ej. Logitech"
            value={name}
            onChange={(event) => {
              const nextName = event.target.value;
              setName(nextName);
              if (!slugEdited) setSlug(slugifyTaxonomy(nextName));
            }}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="new-brand-slug">Slug URL</Label>
          <Input
            id="new-brand-slug"
            name="slug"
            required
            minLength={2}
            maxLength={120}
            pattern="^[a-z0-9]+(?:-[a-z0-9]+)*$"
            placeholder="logitech"
            className="font-mono"
            value={slug}
            onChange={(event) => {
              setSlugEdited(true);
              setSlug(event.target.value.toLowerCase());
            }}
          />
          <FieldHelpHint
            description="Identificador único en minúsculas (ej. logitech)."
            impact="Ruta pública /marca/[slug]"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="new-brand-description">Descripción corta (opcional)</Label>
        <textarea
          id="new-brand-description"
          name="description"
          rows={2}
          maxLength={500}
          placeholder="Breve resumen comercial de la marca."
          className={textareaClass}
        />
      </div>

      <div>
        <Button type="submit" disabled={pending}>
          <Plus className="size-4" aria-hidden="true" />
          <span>{pending ? "Creando marca…" : "Crear marca"}</span>
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function EditBrandForm({ brand }: { readonly brand: EditableBrand }) {
  const [state, action, pending] = useActionState(updateBrandAction, initialActionState);

  return (
    <form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="space-y-3"
    >
      <input type="hidden" name="brandId" value={brand.id} />
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor={`brand-name-${brand.id}`}>Nombre</Label>
          <Input
            id={`brand-name-${brand.id}`}
            name="name"
            required
            minLength={2}
            maxLength={120}
            defaultValue={brand.name}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`brand-slug-${brand.id}`}>Slug</Label>
          <Input
            id={`brand-slug-${brand.id}`}
            name="slug"
            required
            minLength={2}
            maxLength={120}
            pattern="^[a-z0-9]+(?:-[a-z0-9]+)*$"
            defaultValue={brand.slug}
            className="font-mono"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`brand-desc-${brand.id}`}>Descripción</Label>
          <Input
            id={`brand-desc-${brand.id}`}
            name="description"
            maxLength={500}
            defaultValue={brand.description ?? ""}
            placeholder="Sin descripción"
          />
        </div>
      </div>
      <div>
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          <Save className="size-3.5" aria-hidden="true" />
          <span>{pending ? "Guardando…" : "Guardar cambios"}</span>
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function ArchiveBrandForm({ brand }: { readonly brand: EditableBrand }) {
  const [state, action, pending] = useActionState(archiveBrandAction, initialActionState);
  const [open, setOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const blocked = brand.productCount > 0 || brand.deviceCount > 0;

  return (
    <div className="space-y-2">
      <form ref={formRef} action={action} aria-busy={pending}>
        <input type="hidden" name="brandId" value={brand.id} />
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={pending || blocked}
          title={
            blocked
              ? "Reasigna primero productos o dispositivos de compatibilidad activos antes de archivar."
              : undefined
          }
          onClick={() => setOpen(true)}
        >
          <Trash2 className="size-3.5" aria-hidden="true" />
          <span>{pending ? "Archivando…" : "Archivar"}</span>
        </Button>
      </form>
      <AdminConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Archivar marca «${brand.name}»`}
        description="Esta marca dejará de aparecer en los selectores del catálogo y en la tienda pública."
        confirmLabel="Confirmar archivo"
        busy={pending}
        onConfirm={() => {
          setOpen(false);
          startTransition(() => {
            formRef.current?.requestSubmit();
          });
        }}
      />
      <FormMessage state={state} />
    </div>
  );
}
