/**
 * Coincidencias tarifario ↔ solicitud de pricing.
 * Criterios: modo marítimo, tipo de contenedor, país de origen/destino y
 * vigencia. El puerto, si viene, sólo ordena (primero el mismo puerto); el
 * Incoterm decide los cargos que se suman en pantalla. Se devuelven todas.
 */
import type { TarifaTarifario } from "./tarifarioService";
import { claveCanonicaTipoContenedor } from "@/features/catalogos";
import { fechaVigenciaCarga } from "@/lib/date/fechaVigenciaCarga";

export interface SolicitudBusqueda {
  pol: string | null;
  pod: string | null;
  /** País de origen (solicitudes viejas pueden traer texto libre). */
  origen: string | null;
  /** País de destino (solicitudes viejas pueden traer texto libre). */
  destino: string | null;
  servicio?: string | null;
  tipo_carga?: string | null;
  container_size?: string | null;
  fecha_tentativa_carga: string | null;
}

type Puerto = { name: string; country?: string | null } | null | undefined;

const norm = (s: string | null | undefined) =>
  (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

function coincidePuerto(pedido: string | null | undefined, puerto: string | undefined): boolean {
  const a = norm(pedido); const b = norm(puerto);
  return !!a && !!b && (b.includes(a) || a.includes(b));
}

/** País coincide por catálogo; texto viejo sin país se compara contra el puerto. */
function coincideExtremo(pais: string | null, puertoPedido: string | null, p: Puerto): boolean {
  if (norm(pais)) return norm(p?.country) === norm(pais) || coincidePuerto(pais, p?.name);
  if (norm(puertoPedido)) return coincidePuerto(puertoPedido, p?.name);
  return true;
}

function partesContenedor(campo: string) {
  const separado = norm(campo).replace(/[^a-z0-9]+/g, " ")
    .replace(/(\d+)([a-z]+)/g, "$1 $2").replace(/([a-z]+)(\d+)/g, "$1 $2");
  const tamano = separado.match(/\b(20|40|45|53)\b/)?.[1];
  const claveCategoria = claveCanonicaTipoContenedor({ name: campo, code: "20" });
  const categoria = claveCategoria.startsWith("raw:") ? undefined : claveCategoria.split("|")[1];
  return { tamano, categoria };
}

function claveSolicitada(s: SolicitudBusqueda) {
  const tipoCarga = s.tipo_carga?.trim();
  // FCL legacy describe el modo de carga; el tipo completo conserva su prioridad.
  const pedido = !tipoCarga || norm(tipoCarga) === "fcl"
    ? s.container_size?.trim()
    : tipoCarga;
  return pedido ? claveCanonicaTipoContenedor({ name: pedido, code: "" }) : null;
}

function coincideContenedor(clave: string, tipo: TarifaTarifario["tipo"]): boolean {
  if (!tipo) return false;
  const codigo = partesContenedor(tipo.code);
  const nombre = partesContenedor(tipo.name ?? "");
  if (clave === "raw:" ||
    (codigo.tamano && nombre.tamano && codigo.tamano !== nombre.tamano) ||
    (codigo.categoria && nombre.categoria && codigo.categoria !== nombre.categoria)) return false;
  return clave === claveCanonicaTipoContenedor({ name: tipo.name ?? "", code: tipo.code });
}

/** El tarifario sólo tiene tarifas marítimas. */
function esMaritimo(servicio: string | null | undefined): boolean {
  const s = norm(servicio);
  return !s || s === "maritimo";
}

function puntajePuerto(s: SolicitudBusqueda, t: TarifaTarifario): number {
  return (coincidePuerto(s.pol, t.ruta?.origen?.name) ? 0 : 1) + (coincidePuerto(s.pod, t.ruta?.destino?.name) ? 0 : 1);
}

export function tarifasCoincidentes(s: SolicitudBusqueda, tarifas: readonly TarifaTarifario[], hoy: string): TarifaTarifario[] {
  if (!esMaritimo(s.servicio)) return [];
  const fecha = fechaVigenciaCarga(s.fecha_tentativa_carga, hoy);
  const clave = claveSolicitada(s);
  if (!clave) return [];
  const porTipo = new Map<string, boolean>();
  const compatible = (tipo: TarifaTarifario["tipo"]) => {
    if (!tipo) return false;
    const id = JSON.stringify([tipo.code, tipo.name]);
    const previo = porTipo.get(id);
    if (previo != null) return previo;
    const coincide = coincideContenedor(clave, tipo);
    porTipo.set(id, coincide);
    return coincide;
  };
  return tarifas.filter((t) =>
    coincideExtremo(s.origen, s.pol, t.ruta?.origen) &&
    coincideExtremo(s.destino, s.pod, t.ruta?.destino) &&
    compatible(t.tipo) &&
    // Tarifas que inician en el futuro también se pueden cotizar.
    (!t.vigente_hasta || t.vigente_hasta >= fecha),
  ).map(tarifa => ({ tarifa, puntos: puntajePuerto(s, tarifa) }))
    .sort((a, b) => a.puntos - b.puntos || a.tarifa.flete_base - b.tarifa.flete_base)
    .map(({ tarifa }) => tarifa);
}
