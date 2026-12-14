export interface FacturapiOrg {
  id?: string;
  legal_name?: string;
  name?: string;
}

export function parseFacturapiOrg(value: unknown): FacturapiOrg {
  if (value && typeof value === "object" && "id" in value && typeof value.id === "string" && value.id.trim()) {
    const name = "name" in value && typeof value.name === "string" ? value.name : undefined;
    const legal_name = "legal_name" in value && typeof value.legal_name === "string" ? value.legal_name : undefined;
    return { id: value.id, name, legal_name };
  }
  throw Object.assign(new Error("Respuesta de organización inválida"), { status: 502 });
}
