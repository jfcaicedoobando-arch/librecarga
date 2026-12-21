export const areas = {
  ventas: "Facturación", compras: "Cuentas por pagar", operaciones: "Operaciones",
  tesoreria: "Tesorería", comisiones: "Comisiones", contabilidad: "Contabilidad",
};
export const stages = { open: "Abierto", working: "En proceso", verify: "Listo para comprobar", closed: "Cerrado" };
export type CaseOwner = { id: string; name: string; role: string };
export type CaseRow = {
  id: string;
  kind: string;
  source: string | null;
  status: string;
  version: number;
  stage: keyof typeof stages;
  area: keyof typeof areas;
  ownerId: string | null;
  ownerName: string | null;
  reason: string | null;
  suggestion: string;
  revision: number;
  reference: string;
  shipmentId: string | null;
};
export type CasePage = {
  userId: string; canManage: boolean; total: number; pageSize: number; rows: CaseRow[]; owners: CaseOwner[];
};
export type CaseHistory = {
  total: number; pageSize: number;
  rows: Array<Pick<CaseRow, "status" | "version" | "stage" | "revision" | "ownerName"> & {
    eventId: string; createdAt: string; actorName: string | null; action: string;
  }>;
};
export const selectStyle = "h-9 rounded-md border bg-background px-2 text-sm w-full min-w-0";
