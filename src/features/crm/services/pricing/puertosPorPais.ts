/**
 * Helpers puros para la ruta de la solicitud de pricing: países del catálogo
 * de puertos y filtrado de puertos por país. El país se guarda como texto en
 * `origen`/`destino` y el puerto como etiqueta "Nombre, País (CÓDIGO)" en
 * `pol`/`pod` (sin columnas nuevas ni migraciones).
 */
import { etiquetaPuerto, type PuertoOption } from "@/features/catalogos";
import { mapModoCrmACotizacion } from "@/features/crm/domain/modoCotizacion";
import { SERVICIOS_PRICING } from "./tiposPricing";

const normPais = (s: string) =>
  s.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase();

/** Países con al menos un puerto activo, deduplicados (sin distinguir mayúsculas/acentos) y ordenados en español. */
export function paisesDePuertos(puertos: readonly PuertoOption[]): string[] {
  const map = new Map<string, string>();
  for (const p of puertos) {
    if (p.activo === false) continue;
    const pais = p.country?.trim();
    if (!pais) continue;
    const key = normPais(pais);
    const prev = map.get(key);
    // Preferimos la variante con acentos si existe (ej. "México" sobre "Mexico").
    if (!prev || (!/\p{Diacritic}/u.test(prev.normalize("NFD")) && /\p{Diacritic}/u.test(pais.normalize("NFD")))) {
      map.set(key, pais);
    }
  }
  return [...map.values()].sort((a, b) => a.localeCompare(b, "es", { sensitivity: "base" }));
}

/** Puertos activos de un país (comparación sin distinguir mayúsculas ni acentos). */
export function puertosDePais(puertos: readonly PuertoOption[], pais: string | null | undefined): PuertoOption[] {
  const objetivo = normPais(pais ?? "");
  if (!objetivo) return [];
  return puertos.filter(
    (p) => p.activo !== false && normPais(p.country ?? "") === objetivo,
  );
}

export interface OportunidadPricingPrefill {
  modo?: string | null;
  origen?: string | null;
  destino?: string | null;
  puerto_origen_id?: string | null;
  puerto_destino_id?: string | null;
}

function resolverExtremo(
  puertos: readonly PuertoOption[],
  puertoId: string | null | undefined,
  texto: string | null | undefined,
  paisesCanonicos: readonly string[],
): { pais: string | null; puerto: string | null } {
  const activos = puertos.filter((p) => p.activo !== false);
  const porId = puertoId ? activos.find((p) => p.id === puertoId) : undefined;
  if (porId) {
    const pais = paisesCanonicos.find((c) => normPais(c) === normPais(porId.country ?? "")) ?? porId.country?.trim() ?? null;
    return { pais, puerto: etiquetaPuerto(porId) };
  }
  const t = texto?.trim();
  if (!t) return { pais: null, puerto: null };
  const porEtiqueta = activos.find((p) => etiquetaPuerto(p).toLowerCase() === t.toLowerCase() || p.name.toLowerCase() === t.toLowerCase());
  if (porEtiqueta) {
    const pais = paisesCanonicos.find((c) => normPais(c) === normPais(porEtiqueta.country ?? "")) ?? porEtiqueta.country?.trim() ?? null;
    return { pais, puerto: etiquetaPuerto(porEtiqueta) };
  }
  const paisExacto = paisesCanonicos.find((c) => normPais(c) === normPais(t));
  return { pais: paisExacto ?? null, puerto: null };
}

/** Pre-llena Modo, País y Puerto de origen/destino desde la oportunidad del CRM. */
export function prefillRutaDesdeOportunidad(puertos: readonly PuertoOption[], op?: OportunidadPricingPrefill | null) {
  if (!op) return { servicio: null, origen: null, pol: null, destino: null, pod: null };
  const modo = mapModoCrmACotizacion(op.modo);
  const servicio = modo && (SERVICIOS_PRICING as readonly string[]).includes(modo) ? modo : null;
  const paises = paisesDePuertos(puertos);
  const orig = resolverExtremo(puertos, op.puerto_origen_id, op.origen, paises);
  const dest = resolverExtremo(puertos, op.puerto_destino_id, op.destino, paises);
  return { servicio, origen: orig.pais, pol: orig.puerto, destino: dest.pais, pod: dest.puerto };
}

/**
 * Etiqueta del puerto a conservar tras cambiar el país: si el puerto guardado
 * ya no pertenece al país nuevo, se limpia (devuelve null).
 */
export function puertoTrasCambioPais(
  puertos: readonly PuertoOption[],
  paisNuevo: string | null | undefined,
  etiquetaGuardada: string | null | undefined,
): string | null {
  if (!etiquetaGuardada) return null;
  const sigue = puertosDePais(puertos, paisNuevo).some((p) => etiquetaPuerto(p) === etiquetaGuardada);
  return sigue ? etiquetaGuardada : null;
}

/** ID del puerto cuya etiqueta coincide con el texto guardado (o ""). */
export function idDeEtiqueta(puertos: readonly PuertoOption[], etiqueta: string | null | undefined): string {
  if (!etiqueta) return "";
  return puertos.find((p) => etiquetaPuerto(p) === etiqueta)?.id ?? "";
}
