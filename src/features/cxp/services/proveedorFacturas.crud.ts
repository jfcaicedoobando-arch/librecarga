/**
 * CRUD básico de facturas de proveedor. Separado de `proveedorFacturas.ts`
 * para respetar Power-of-10 (≤200 líneas por archivo).
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap, unwrapOr, run } from "@/lib/supabase/response";
import type { TablesInsert } from "@/integrations/supabase/types";
import { registrarActividad } from "@/services/bitacora/registrar";
import { normalizarUuidFiscal } from "@/lib/domain/uuidFiscal";
import { escapeIlike } from "@/lib/search/ilike";
import { reportCaughtError } from "@/lib/observability/reportCaughtError";


// folio_interno se asigna en el trigger BEFORE INSERT de la BD; el caller no lo manda.
export type NuevaFacturaProveedorPayload =
  Omit<TablesInsert<"proveedor_facturas">, "folio_interno"> & { folio_interno?: string };

export interface VinculoFacturaAtomico {
  concepto_costo_id: string;
  descripcion: string;
  monto: number;
}

export type CrearFacturaProveedorInput = NuevaFacturaProveedorPayload & {
  vinculosAtomicos?: VinculoFacturaAtomico[];
};

export async function crearFacturaProveedor(input: CrearFacturaProveedorInput) {
  const { vinculosAtomicos, ...payload } = input;
  // La RPC inserta factura y vínculos en una sola transacción. Si el trigger
  // rechaza uno (tope, proveedor o moneda), tampoco queda la factura huérfana.
  const data = vinculosAtomicos?.length
    ? await unwrap(supabase.rpc("crear_factura_proveedor_vinculada_rpc", {
        p_factura: payload,
        p_lineas: vinculosAtomicos.map((linea) => ({
          concepto_costo_id: linea.concepto_costo_id,
          descripcion: linea.descripcion,
          monto: linea.monto,
        })),
      }))
    : await unwrap(
        supabase.from("proveedor_facturas")
          .insert(payload as TablesInsert<"proveedor_facturas">)
          .select().single(),
      );
  try {
    await registrarActividad({
      modulo: "cxp",
      accion: "crear",
      entidadId: data.id,
      entidadNombre: data.folio_interno ?? data.folio_proveedor ?? "",
      detalles: {
        proveedor_id: data.proveedor_id,
        proveedor_nombre: data.proveedor_nombre,
        folio_proveedor: data.folio_proveedor,
        total: data.total,
        moneda: data.moneda,
      },
    });
  } catch (error) {
    // El insert ya se confirmó: un fallo de bitácora no debe sugerir que es
    // seguro reintentar la captura y duplicar la factura.
    reportCaughtError(error, { feature: "cxp", op: "registrar_creacion_factura_proveedor" });
  }
  return data;
}

/**
 * Busca la factura viva (no cancelada ni borrada) que ya usa el mismo
 * proveedor + folio + fecha de emisión, devolviendo su resumen para poder
 * enlazarla desde el aviso de duplicado (v13.414.0).
 */
export async function buscarFacturaDuplicadaFolio(
  proveedorId: string,
  folioProveedor: string,
  fechaEmision: string,
  excluirId?: string,
  organizationId?: string,
): Promise<FacturaExistentePorUuid | null> {
  if (!fechaEmision) return null;
  const cols = "id, folio_interno, folio_proveedor, proveedor_nombre, estado, estado_aprobacion, embarque_id, embarques!proveedor_facturas_embarque_id_fkey(expediente)";
  let q = supabase
    .from("proveedor_facturas")
    .select(cols)
    .eq("proveedor_id", proveedorId)
    .eq("folio_proveedor", folioProveedor.trim())
    .eq("fecha_emision", fechaEmision)
    .neq("estado", "Cancelada")
    .is("deleted_at", null)
    .limit(1);
  if (excluirId) q = q.neq("id", excluirId);
  if (organizationId) q = q.eq("organization_id", organizationId);
  const data = await unwrapOr(q, []);
  return data.length > 0 ? data[0] : null;
}

/**
 * Verifica si ya existe una factura con el mismo proveedor + folio + fecha emisión
 * (excluyendo canceladas y borradas). Bloquea capturas duplicadas accidentales.
 *
 * P1-2: la fecha forma parte de la llave; sin ella no hay duplicado que evaluar
 * (el schema del formulario ya la exige antes de llegar aquí).
 */
export async function existeFacturaDuplicada(
  proveedorId: string,
  folioProveedor: string,
  fechaEmision: string,
  excluirId?: string,
): Promise<boolean> {
  const f = await buscarFacturaDuplicadaFolio(proveedorId, folioProveedor, fechaEmision, excluirId);
  return f !== null;
}


/** Resumen mínimo de una factura viva que ya usa un UUID fiscal. */
export interface FacturaExistentePorUuid {
  id: string;
  embarque_id?: string | null;
  embarques?: { expediente: string | null } | null;
  folio_interno: string | null;
  folio_proveedor: string | null;
  proveedor_nombre: string | null;
  estado: string | null;
  estado_aprobacion: string | null;
}

/**
 * Resultado explícito: distinguir "no existe" de "no se pudo consultar" evita
 * que un fallo de red o de RLS se lea como "no hay duplicado" (v13.368.0).
 */
export type BusquedaUuidFiscal =
  | { estado: "ninguno" }
  | { estado: "existe"; factura: FacturaExistentePorUuid }
  | { estado: "error" };

/**
 * Busca la factura VIVA (no borrada) de la organización que ya registró un
 * UUID fiscal, ignorando mayúsculas/minúsculas igual que el índice único.
 * Si la lectura directa falla (RLS), reintenta con el RPC seguro.
 */
export async function buscarFacturaPorUuidFiscalResultado(
  uuidFiscal: string | null | undefined,
): Promise<BusquedaUuidFiscal> {
  const uuid = normalizarUuidFiscal(uuidFiscal);
  if (!uuid) return { estado: "ninguno" };
  const cols = "id, folio_interno, folio_proveedor, proveedor_nombre, estado, estado_aprobacion";
  const { data, error } = await supabase
    .from("proveedor_facturas")
    .select(cols)
    .ilike("uuid_fiscal", escapeIlike(uuid))
    .is("deleted_at", null)
    .limit(1);
  if (!error) {
    return data && data.length > 0 ? { estado: "existe", factura: data[0] } : { estado: "ninguno" };
  }
  const rpc = await supabase.rpc("buscar_factura_proveedor_por_uuid", { p_uuid: uuid });
  if (rpc.error) return { estado: "error" };
  const f = rpc.data as FacturaExistentePorUuid | null;
  return f ? { estado: "existe", factura: f } : { estado: "ninguno" };
}

/** Compatibilidad: `null` cuando no existe o no se pudo consultar. */
export async function buscarFacturaPorUuidFiscal(
  uuidFiscal: string,
): Promise<FacturaExistentePorUuid | null> {
  const r = await buscarFacturaPorUuidFiscalResultado(uuidFiscal);
  return r.estado === "existe" ? r.factura : null;
}


export async function softDeleteFacturaProveedor(id: string, userId: string | null) {
  await run(
    supabase
      .rpc("soft_delete_proveedor_factura", {
        p_factura_id: id,
        p_deleted_by: userId ?? undefined,
      }),
  );
  await registrarActividad({
    modulo: "cxp",
    accion: "eliminar",
    entidadId: id,
    detalles: { deleted_by: userId },
  });
}
