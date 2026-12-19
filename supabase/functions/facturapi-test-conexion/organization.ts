export interface FacturapiPendingStep {
  type?: string;
  description?: string;
}

export interface FacturapiOrg {
  id?: string;
  legal_name?: string;
  name?: string;
  legal?: { legal_name?: string; name?: string; tax_id?: string };
  is_production_ready?: boolean;
  pending_steps?: FacturapiPendingStep[];
}

function cadenaOpcional(value: object, key: string): string | undefined {
  if (!(key in value)) return undefined;
  const field = (value as Record<string, unknown>)[key];
  return typeof field === "string" ? field : undefined;
}

function parseLegal(value: unknown): FacturapiOrg["legal"] | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const legal_name = cadenaOpcional(value, "legal_name");
  const name = cadenaOpcional(value, "name");
  const tax_id = cadenaOpcional(value, "tax_id");
  if (legal_name === undefined && name === undefined && tax_id === undefined) return undefined;
  return {
    ...(legal_name !== undefined ? { legal_name } : {}),
    ...(name !== undefined ? { name } : {}),
    ...(tax_id !== undefined ? { tax_id } : {}),
  };
}

function parsePendingSteps(value: unknown): FacturapiPendingStep[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value
    .filter((item): item is Record<string, unknown> => item !== null && typeof item === "object" && !Array.isArray(item))
    .map((item) => ({
      ...(typeof item.type === "string" ? { type: item.type } : {}),
      ...(typeof item.description === "string" ? { description: item.description } : {}),
    }));
}

export function parseFacturapiOrg(value: unknown): FacturapiOrg {
  const id = value && typeof value === "object" && !Array.isArray(value) ? cadenaOpcional(value, "id") : undefined;
  if (value && typeof value === "object" && !Array.isArray(value) && id && id.trim()) {
    const name = cadenaOpcional(value, "name");
    const legal_name = cadenaOpcional(value, "legal_name");
    const legal = "legal" in value ? parseLegal(value.legal) : undefined;
    const is_production_ready = "is_production_ready" in value && typeof value.is_production_ready === "boolean"
      ? value.is_production_ready
      : undefined;
    const pending_steps = "pending_steps" in value ? parsePendingSteps(value.pending_steps) : undefined;
    return {
      id,
      name,
      legal_name,
      ...(legal !== undefined ? { legal } : {}),
      ...(is_production_ready !== undefined ? { is_production_ready } : {}),
      ...(pending_steps !== undefined ? { pending_steps } : {}),
    };
  }
  throw Object.assign(new Error("Respuesta de organización inválida"), { status: 502 });
}
