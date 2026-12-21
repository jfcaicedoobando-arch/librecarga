/**
 * Importación masiva de tarifas (CSV/Excel) para el tarifario.
 * Usa las mismas columnas que «Descargar Excel», así el archivo descargado
 * sirve de plantilla. Cada renglón puede generar una tarifa de 20" y otra de 40".
 * Lógica pura: no toca la base; la pantalla decide qué guardar.
 */
import { indiceRutas } from "./indiceRutas.ts";
import { fechaIso, numero } from "./valoresImportacion.ts";
export { fechaIso } from "./valoresImportacion.ts";
import type { TarifaInput } from "@/features/costeo/services/tarifas";

export interface CatalogosImport {
  puertos: ReadonlyArray<{ id: string; name: string; code: string | null }>;
  agentes: ReadonlyArray<{ id: string; nombre: string }>;
  navieras: ReadonlyArray<{ id: string; name: string; code?: string | null }>;
  tipos: ReadonlyArray<{ id: string; code: string }>;
  rutas: ReadonlyArray<{ id: string; puerto_origen_id: string; puerto_destino_id: string }>;
}

/** Tarifa lista para guardar; `ruta_id` vacío = la ruta se crea al importar. */
export interface TarifaImport { fila: number; input: TarifaInput; origenId: string; destinoId: string }
export interface ResultadoImport { tarifas: TarifaImport[]; errores: string[] }

/** Errores del último guardado o, si no hay, los de la revisión previa. */
export function erroresVisibles(
  resultado: { errores: string[] } | null | undefined,
  estado: { prep: { errores: string[] } } | null | undefined,
): string[] {
  return resultado?.errores ?? estado?.prep.errores ?? [];
}

const norm = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

/** Encabezado normalizado → campo. Acepta variantes comunes. */
function campoContenedor(h: string): string | null {
  if (h.startsWith("moneda")) return h.includes("20") ? "moneda20" : h.includes("40") ? "moneda40" : "moneda";
  if (h.startsWith("contenedor")) return h.includes("20") ? "contenedor20" : "contenedor40";
  if (h.includes("20")) return "t20";
  if (h.includes("40")) return "t40";
  return null;
}

function campo(header: string): string | null {
  const h = norm(header).replace(/["”]/g, "");
  if (h.startsWith("origen")) return "origen";
  if (h.startsWith("destino")) return "destino";
  if (h.startsWith("agente")) return "agente";
  if (h.startsWith("naviera")) return "naviera";
  const contenedor = campoContenedor(h);
  if (contenedor) return contenedor;
  if (h.startsWith("inicio")) return "desde";
  if (h.startsWith("termino") || h.startsWith("fin")) return "hasta";
  if (h.startsWith("dias")) return "dias";
  if (h.startsWith("observ")) return "obs";
  return null;
}

function tipoPara(tipos: CatalogosImport["tipos"], tam: "20" | "40"): string | null {
  const pref = tam === "20" ? ["20GP", "20DV"] : ["40HC", "40GP", "40DV"];
  const exacto = pref.map((c) => tipos.find((t) => t.code.toUpperCase() === c)).find(Boolean);
  return (exacto ?? tipos.find((t) => t.code.startsWith(tam)))?.id ?? null;
}

function indexarPuertos(puertos: CatalogosImport["puertos"]) {
  type Puerto = CatalogosImport["puertos"][number];
  const codigos = new Map<string, Puerto>();
  const nombres = new Map<string, Puerto>();
  for (const puerto of puertos) {
    const codigo = norm(puerto.code);
    const nombre = norm(puerto.name);
    // Igual que find: gana la primera coincidencia y el código precede al nombre.
    if (!codigos.has(codigo)) codigos.set(codigo, puerto);
    if (!nombres.has(nombre)) nombres.set(nombre, puerto);
  }
  return (valor: unknown) => {
    const clave = norm(valor);
    return codigos.get(clave) ?? nombres.get(clave);
  };
}
function indice<T>(items: readonly T[], claves: (t: T) => unknown[]) {
  const mapa = new Map<string, T>();
  for (const item of items) for (const valor of claves(item)) {
    const clave = norm(valor);
    if (clave && !mapa.has(clave)) mapa.set(clave, item);
  }
  return (v: unknown) => mapa.get(norm(v));
}
const navieras = (c: Pick<CatalogosImport, "navieras">) => indice(c.navieras, n => [n.name, n.code]);

function normalizarFila(raw: Record<string, unknown>): Record<string, unknown> {
  const r: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) { const f = campo(k); if (f && r[f] === undefined) r[f] = v; }
  return r;
}

interface ReferenciasFila {
  o: CatalogosImport["puertos"][number] | undefined;
  d: CatalogosImport["puertos"][number] | undefined;
  ag: CatalogosImport["agentes"][number] | undefined;
  nav: CatalogosImport["navieras"][number] | undefined;
}

function validarReferencias(
  r: Record<string, unknown>, { o, d, ag, nav }: ReferenciasFila, fallas: string[],
  navExistente: ReturnType<typeof navieras>,
  buscarExistente: ReturnType<typeof indexarPuertos>,
): void {
  for (const [campo, puerto] of [["origen", o], ["destino", d]] as const) {
    if (puerto) continue;
    const valor = String(r[campo] ?? "");
    const motivo = buscarExistente(valor) ? "está inactivo o no visible en esta organización" : "no existe en puertos";
    fallas.push(`${campo} «${valor}» ${motivo}`);
  }
  if (o && d && o.id === d.id) fallas.push("origen y destino son el mismo puerto");
  if (!ag) fallas.push(`agente «${String(r.agente ?? "")}» no existe`);
  if (!nav) {
    const valor = String(r.naviera ?? "");
    const motivo = navExistente(valor) ? "está inactiva o no visible en esta organización" : "no existe";
    fallas.push(`naviera «${valor}» ${motivo}`);
  }
}

function validarVigencia(desde: string | null, hasta: string | null, dias: number | null, fallas: string[]): void {
  if (!desde || !hasta) fallas.push("fechas de vigencia inválidas (usa DD/MM/AAAA)");
  else if (hasta < desde) fallas.push("el término de vigencia es anterior al inicio");
  if (dias === null || Number.isNaN(dias) || dias < 0) fallas.push("días libres inválidos");
}

function validarMontos(m20: number | null, m40: number | null, fallas: string[]): void {
  if (Number.isNaN(m20) || Number.isNaN(m40) || (m20 ?? 0) < 0 || (m40 ?? 0) < 0) fallas.push("tarifa inválida");
  if (!(m20 && m20 > 0) && !(m40 && m40 > 0)) fallas.push('falta la tarifa 20" o 40"');
}

function agregarTarifas(
  ubicacion: Omit<TarifaImport, "input">,
  base: Omit<TarifaInput, "tipo_contenedor_id" | "flete_base">,
  opciones: ReadonlyArray<readonly [number | null, string | null, "20" | "40"]>,
  resultado: ResultadoImport,
): void {
  const { fila, origenId, destinoId } = ubicacion;
  for (const [monto, tipo, tam] of opciones) {
    if (!monto || monto <= 0) continue;
    if (!tipo) { resultado.errores.push(`Fila ${fila}: no hay tipo de contenedor de ${tam}" en el catálogo`); continue; }
    resultado.tarifas.push({ fila, origenId, destinoId, input: { ...base, tipo_contenedor_id: tipo, flete_base: monto } });
  }
}

/** Convierte los renglones crudos del archivo en tarifas válidas + errores. */
export function prepararImportacion(
  filas: ReadonlyArray<Record<string, unknown>>, c: CatalogosImport,
  existencia: Pick<CatalogosImport, "puertos" | "navieras"> = c,
): ResultadoImport {
  const tarifas: TarifaImport[] = [];
  const errores: string[] = [];
  const buscarRuta = indiceRutas(c.rutas);
  const tipos = new Map(c.tipos.map(t => [norm(t.code), t.id]));
  const resolver = (tam: "20" | "40", valor: unknown) => {
    const codigo = norm(valor);
    if (!codigo) return tipoPara(c.tipos, tam);
    return codigo.startsWith(tam) ? tipos.get(codigo) ?? null : null;
  };
  const buscarPuerto = indexarPuertos(c.puertos);
  const buscarExistente = existencia.puertos === c.puertos ? buscarPuerto : indexarPuertos(existencia.puertos);
  const agente = indice(c.agentes, a => [a.nombre]);
  const naviera = navieras(c);
  const navExistente = existencia.navieras === c.navieras ? naviera : navieras(existencia);
  filas.forEach((raw, i) => {
    const fila = i + 2;
    const r = normalizarFila(raw);
    if (Object.values(r).every((v) => String(v ?? "").trim() === "")) return;
    const fallas: string[] = [];
    const o = buscarPuerto(r.origen);
    const d = buscarPuerto(r.destino);
    const ag = agente(r.agente);
    const nav = naviera(r.naviera);
    const desde = fechaIso(r.desde);
    const hasta = fechaIso(r.hasta);
    const dias = numero(r.dias);
    const m20 = numero(r.t20);
    const m40 = numero(r.t40);
    validarReferencias(r, { o, d, ag, nav }, fallas, navExistente, buscarExistente);
    validarVigencia(desde, hasta, dias, fallas);
    validarMontos(m20, m40, fallas);
    if ([r.moneda, r.moneda20, r.moneda40].some(v => norm(v) && norm(v) !== "usd")) {
      fallas.push("la tarifa marítima debe estar expresada en USD");
    }
    if (fallas.length || !o || !d || !ag || !nav || !desde || !hasta) {
      errores.push(`Fila ${fila}: ${fallas.join("; ")}`);
      return;
    }
    const base = {
      agente_id: ag.id, naviera_id: nav.id, ruta_id: buscarRuta(o.id, d.id) ?? "", dias_libres_demoras: Number(dias),
      vigente_desde: desde, vigente_hasta: hasta, notas: String(r.obs ?? "").trim() || null, recargos: [],
    };
    const t20 = resolver("20", r.contenedor20);
    const t40 = resolver("40", r.contenedor40);
    agregarTarifas({ fila, origenId: o.id, destinoId: d.id }, base, [[m20, t20, "20"], [m40, t40, "40"]], { tarifas, errores });
  });
  return { tarifas, errores };
}
