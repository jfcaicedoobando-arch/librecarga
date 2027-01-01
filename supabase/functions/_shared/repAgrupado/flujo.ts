import { type Cliente, ErrorAgrupado, type Expediente, exigir, type Paso, type Resumen, type Solicitud, type Vista } from "./contrato.ts";
import { originales, repartir } from "./documentos.ts";
import { comprobarPago, horaSinSoporte, pagoAgrupado, type Timbre } from "./pago.ts";

type Consulta = { original: string; total: number; emisor: string; receptor: string };
export interface Servicios {
  guardar(paso: Paso, datos?: Record<string, unknown>): Promise<Expediente>;
  archivos(ids: string[]): Promise<{ xmls: string[]; cliente: string }>;
  cliente(perfil: Omit<Cliente, "id">): Promise<Cliente>;
  proveedor(emisor: string): Promise<{
    identidad: string;
    comprobarPrevios(resumen: Resumen): Promise<void>;
    crear(carga: ReturnType<typeof pagoAgrupado>, clave: string): Promise<string | null>;
    localizar(clave: string): Promise<string | null>;
    descargar(proveedor: string, clave: string, datos: Resumen): Promise<Timbre>;
  }>;
  vigente(c: Consulta): Promise<string>;
}

export async function huella(valor: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(valor));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("");
}

function exponer(e: Expediente) {
  const { movimiento, fecha, importe, estado, resumen, rep, folio, verificado } = e;
  exigir(estado === "disponible" || resumen?.movimiento === movimiento && resumen.importe === importe
    && resumen.fecha === fecha && resumen.emisor === e.emisor, "PENDIENTE");
  exigir(estado !== "aplicado" || rep && folio && verificado, "PENDIENTE");
  return { movimiento, fecha, importe, estado, ...(resumen && { resumen }),
    ...(estado === "aplicado" && { rep, folio, verificado }) };
}

async function validar(io: Servicios, s: Exclude<Solicitud, { paso: "consultar" }>, banco: Expediente) {
  const archivos = s.documentos ? await io.archivos(s.documentos) : null;
  const xmls = archivos?.xmls ?? s.xmls;
  exigir(xmls && xmls.length >= 2, "DATOS");
  const docs = originales(xmls, banco, "live");
  const cliente = await io.cliente(docs[0].perfil);
  exigir(!archivos || archivos.cliente === cliente.id, "CLIENTE");
  const vista = repartir(docs, banco, cliente);
  const { resumen, documentos } = vista;
  const datos = { resumen, xmls: documentos.map(d => d.xml), version: banco.version };
  await io.guardar("validar", datos);
  const pac = await io.proveedor(banco.emisor);
  const revision = await huella([banco.cuenta, banco.version, pac.identidad, vista, s.horaPago]);
  if (s.paso === "timbrar") exigir(s.revision === revision, "REVISION");
  await pac.comprobarPrevios(resumen);
  await verificarOriginales(io, vista);
  return { pac, vista, revision, datos };
}

async function verificarOriginales(io: Servicios, { resumen, documentos }: Vista) {
  const { emisor, receptor } = resumen;
  for (let i = 0; i < documentos.length; i += 3) {
    await Promise.all(documentos.slice(i, i + 3).map(d => io.vigente({ original: d.uuid, total: d.total, emisor, receptor })));
  }
}

type Pac = Awaited<ReturnType<Servicios["proveedor"]>>;

// La vista previa vincula los XML completos. Para recuperar tras una interrupción, la
// reserva vincula la hora autorizada a los datos que devuelve el RPC, sin pedirla de nuevo.
function revisionReserva(e: Expediente, pac: Pac, resumen: Resumen, hora: string) {
  return huella([e.cuenta, e.version, pac.identidad, resumen, hora]);
}

// Consultar y reintentar una reserva nunca vuelven a llamar a create. Una respuesta perdida
// deja la reserva intacta y sólo la búsqueda por la misma clave externa puede resolverla.
async function recuperar(io: Servicios, e: Expediente, pac: Pac, nueva?: Vista, hora?: string) {
  const { revision, resumen } = e;
  exigir(revision && resumen, "PENDIENTE");
  const clave = "AGRP:" + e.movimiento;
  const proveedor = e.proveedor ?? (nueva ? await pac.crear(pagoAgrupado(nueva, hora), clave) : await pac.localizar(clave));
  if (!proveedor) return exponer(e);
  if (!e.proveedor) {
    const registrado = await io.guardar("registrar", { revision, proveedor });
    if (registrado.estado === "aplicado") return exponer(registrado);
    exigir(registrado.proveedor === proveedor && registrado.revision === revision, "PENDIENTE");
    e = registrado;
  }
  const t = await pac.descargar(proveedor, clave, resumen);
  exigir(t.proveedor === proveedor, "PENDIENTE");
  const horaXml = comprobarPago(t, resumen);
  exigir(revision === await revisionReserva(e, pac, resumen, horaXml), "PENDIENTE");
  const verificado = await io.vigente({ original: t.rep, total: 0, emisor: resumen.emisor, receptor: resumen.receptor });
  const fin = await io.guardar("finalizar", { revision, ...t, verificado });
  exigir(fin.estado === "aplicado" && fin.rep === t.rep && fin.revision === revision, "PENDIENTE");
  return exponer(fin);
}

export async function procesarAgrupado(io: Servicios, s: Solicitud) {
  const e = await io.guardar("contexto");
  exigir(e.movimiento === s.movimiento, "CAMBIO");
  if (e.estado === "aplicado" || (s.paso === "consultar" && e.estado === "disponible")) return exponer(e);
  if (e.estado !== "disponible") {
    if (s.paso !== "consultar") return exponer(e);
    try {
      return await recuperar(io, e, await io.proveedor(e.emisor));
    } catch { throw new ErrorAgrupado("PENDIENTE"); }
  }
  exigir(s.paso !== "consultar", "DATOS");
  const { pac, vista, revision, datos } = await validar(io, s, e);
  if (s.paso === "previsualizar") {
    return { ...exponer(e), estado: "previsualizado", resumen: vista.resumen, revision,
      ...(s.horaPago && { horaPago: s.horaPago }) };
  }
  const hora = s.horaPago ?? horaSinSoporte;
  const autorizada = await revisionReserva(e, pac, vista.resumen, hora);
  const reserva = await io.guardar("reservar", { ...datos, revision: autorizada });
  if (!reserva.nuevo) return exponer(reserva);
  exigir(reserva.movimiento === e.movimiento && reserva.revision === autorizada && reserva.estado === "reservado"
    && !reserva.proveedor && reserva.resumen, "PENDIENTE");
  exigir(await revisionReserva(reserva, pac, reserva.resumen, hora) === autorizada, "PENDIENTE");
  try {
    return await recuperar(io, reserva, pac, vista, hora);
  } catch { throw new ErrorAgrupado("PENDIENTE"); }
}
