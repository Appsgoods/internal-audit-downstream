// Kolom kustom terkendali untuk template, penugasan, dan temuan.
// Definisi disimpan sebagai JSON; nilai temuan disimpan terpisah di
// findings.custom_values_json dan adhoc_fields_json (Fase 1).

export const CUSTOM_FIELD_TYPES = ["text", "number", "percent", "currency", "date", "dropdown", "boolean"] as const;
export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number];

export const MAX_CUSTOM_FIELDS_PER_TEMPLATE = 20;
export const MAX_CUSTOM_FIELDS_PER_ASSIGNMENT = 10;
export const MAX_ADHOC_FIELDS_PER_FINDING = 5;

export type CustomFieldDef = {
  key: string;
  label: string;
  type: CustomFieldType;
  unit?: string | null;
  options?: string[];
  required?: boolean;
  is_active?: boolean;
};

export function isCustomFieldType(value: unknown): value is CustomFieldType {
  return typeof value === "string" && (CUSTOM_FIELD_TYPES as readonly string[]).includes(value);
}

function cleanText(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
}

export function validateCustomField(raw: unknown): { field: CustomFieldDef | null; errors: string[] } {
  const errors: string[] = [];
  const body = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const key = cleanText(body.key, 60).toLowerCase();
  const label = cleanText(body.label, 120);
  const typeRaw = cleanText(body.type, 20);
  if (!/^[a-z][a-z0-9_]{0,49}$/.test(key)) errors.push("Kunci kolom kustom harus diawali huruf dan hanya berisi huruf kecil, angka, atau underscore (maks. 50 karakter)");
  if (!label) errors.push("Label kolom kustom wajib diisi");
  if (!isCustomFieldType(typeRaw)) errors.push(`Tipe kolom kustom tidak valid (pilihan: ${CUSTOM_FIELD_TYPES.join(", ")})`);

  const numeric = typeRaw === "number" || typeRaw === "percent" || typeRaw === "currency";
  const unit = cleanText(body.unit, 30) || null;
  if (numeric && !unit) errors.push("Satuan wajib diisi untuk kolom numerik");

  let options: string[] = [];
  if (Array.isArray(body.options)) {
    const seen = new Set<string>();
    for (const item of body.options) {
      const opt = cleanText(item, 80);
      if (opt && !seen.has(opt)) { seen.add(opt); options.push(opt); }
      if (options.length >= 20) break;
    }
  }
  if (typeRaw === "dropdown" && options.length === 0) errors.push("Opsi wajib diisi untuk kolom dropdown");

  if (errors.length) return { field: null, errors };
  return {
    field: {
      key,
      label,
      type: typeRaw as CustomFieldType,
      unit,
      ...(typeRaw === "dropdown" ? { options } : {}),
      required: body.required === true || body.required === 1,
      is_active: body.is_active === false || body.is_active === 0 ? false : true,
    },
    errors,
  };
}

export function normalizeFieldList(raw: unknown): { fields: CustomFieldDef[]; errors: string[] } {
  if (!Array.isArray(raw)) return { fields: [], errors: ["Daftar kolom kustom harus berupa array"] };
  const fields: CustomFieldDef[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  raw.forEach((item, index) => {
    const { field, errors: itemErrors } = validateCustomField(item);
    for (const err of itemErrors) errors.push(`Baris ${index + 1}: ${err}`);
    if (!field) return;
    if (seen.has(field.key)) { errors.push(`Kunci kolom kustom duplikat: ${field.key}`); return; }
    seen.add(field.key);
    fields.push(field);
  });
  return { fields, errors };
}

export function parseCustomFieldsJson(value: string | null | undefined): CustomFieldDef[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((f) => f && typeof f === "object" && typeof (f as CustomFieldDef).key === "string") as CustomFieldDef[];
  } catch {
    return [];
  }
}

/**
 * Gabungkan daftar pencoming ke daftar tersimpan. Kunci yang tidak disertakan
 * dipertahankan sebagai nonaktif (soft-delete) agar nilai historis tetap terbaca.
 */
export function mergeFieldLists(existing: CustomFieldDef[], incoming: CustomFieldDef[]): CustomFieldDef[] {
  const incomingKeys = new Set(incoming.map((f) => f.key));
  const merged = existing.map((field) =>
    incomingKeys.has(field.key) ? field : { ...field, is_active: false }
  );
  const byKey = new Map(merged.map((f) => [f.key, f]));
  for (const field of incoming) byKey.set(field.key, field);
  // Kembalikan dalam urutan masuk, lalu kunci lama yang dinonaktifkan.
  const ordered: CustomFieldDef[] = [];
  for (const field of incoming) ordered.push(byKey.get(field.key) as CustomFieldDef);
  for (const field of merged) if (!incomingKeys.has(field.key)) ordered.push(field);
  return ordered;
}

export function activeFields(fields: CustomFieldDef[]): CustomFieldDef[] {
  return fields.filter((f) => f.is_active !== false);
}

function isEmptyValue(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === "string" && value.trim() === "");
}

/** Validasi nilai isian terhadap definisi kolom (tipe + required bila diminta). */
export function validateCustomValues(
  values: Record<string, unknown>,
  defs: CustomFieldDef[],
  opts: { requireRequired?: boolean } = {}
): string[] {
  const errors: string[] = [];
  if (!values || typeof values !== "object" || Array.isArray(values)) {
    return ["Nilai kolom kustom harus berupa objek"];
  }
  const byKey = new Map(activeFields(defs).map((d) => [d.key, d]));
  for (const def of byKey.values()) {
    const value = values[def.key];
    if (isEmptyValue(value)) {
      if (opts.requireRequired && def.required) errors.push(`Kolom kustom "${def.label}" wajib diisi`);
      continue;
    }
    switch (def.type) {
      case "number":
      case "percent":
      case "currency": {
        const cleaned = String(value).replace(/[^\d.,-]/g, "").replace(",", ".");
        if (!cleaned || !/\d/.test(cleaned)) {
          errors.push(`Kolom kustom "${def.label}" harus berupa angka`);
          break;
        }
        const n = Number(cleaned);
        if (!Number.isFinite(n)) errors.push(`Kolom kustom "${def.label}" harus berupa angka`);
        break;
      }
      case "date": {
        const text = String(value);
        if (!/^\d{4}-\d{2}-\d{2}/.test(text) || Number.isNaN(Date.parse(text))) {
          errors.push(`Kolom kustom "${def.label}" harus berupa tanggal (YYYY-MM-DD)`);
        }
        break;
      }
      case "boolean":
        if (typeof value !== "boolean" && value !== 0 && value !== 1 && value !== "true" && value !== "false") {
          errors.push(`Kolom kustom "${def.label}" harus bernilai true/false`);
        }
        break;
      case "dropdown":
        if (Array.isArray(def.options) && def.options.length && !def.options.includes(String(value))) {
          errors.push(`Kolom kustom "${def.label}" harus salah satu opsi: ${def.options.join(", ")}`);
        }
        break;
      default:
        if (String(value).length > 1000) errors.push(`Kolom kustom "${def.label}" melebihi 1000 karakter`);
    }
  }
  return errors;
}
