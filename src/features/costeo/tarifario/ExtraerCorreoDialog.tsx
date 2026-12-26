/**
 * «Extraer de correo»: lee el buzón de Pricing (Gmail) vía la función
 * extraer-tarifas-correo, convierte los correos de los 4 agentes en filas y
 * reutiliza la validación y el guardado en borrador de la importación
 * CSV/Excel. Nada se guarda sin que el usuario confirme.
 */
import { useState } from "react";
import { Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { getErrorMessage } from "@/lib/errors";
import { useOrganization } from "@/lib/contexts/OrganizationContext";
import { fetchCatalogosImportacionCorreo, fetchTarifasConflictosImportacion } from "@/features/costeo/services/importacionTarifasCorreo";
import { detectarConflictos, seleccionInicial, type Conflicto } from "./duplicadosTarifas";
import { ConflictosTarifasLista } from "./ConflictosTarifasLista";
import { TarifasPorProveedor } from "./TarifasPorProveedor";
import { mapearAgentes } from "./agruparProveedor";
import { hoyMx } from "@/lib/date/mx";
import { prepararImportacion, erroresVisibles, type ResultadoImport } from "./importarTarifas";
import { guardarSeleccionadas } from "./guardarSeleccionadas";
import { leerCorreos } from "./correo/leerCorreos";
import type { FilaCorreo } from "./correo/comun";
import { ErroresLista } from "./ErroresLista";
import { faltantesDeCatalogo, type Faltantes } from "./correo/faltantesCatalogo";
import { PendientesAltaSeccion } from "./AltaFaltantesPanel";

interface Props { open: boolean; onOpenChange: (v: boolean) => void; onDone: () => void }

interface Estado {
  organizationId: string;
  prep: ResultadoImport;
  resumen: { proveedor: string; filas: number }[];
  conflictos: Conflicto[];
  proveedorDe: Map<string, string>;
  nombreAgenteDe: Map<string, string>;
  puertos: Map<string, string>;
  navieras: Map<string, string>;
}

function deOrganizacion<T extends { organizationId: string }>(valor: T | null, organizationId: string | null): T | null {
  return valor?.organizationId === organizationId ? valor : null;
}

interface AccionesProps {
  tarifasPreparadas: number | undefined;
  importado: boolean;
  cargando: boolean;
  importando: boolean;
  seleccionadas: number;
  onCerrar: () => void;
  onBuscar: () => void;
  onImportar: () => void;
}

function ExtraerCorreoAcciones({ tarifasPreparadas, importado, cargando, importando, seleccionadas, onCerrar, onBuscar, onImportar }: AccionesProps) {
  return (
    <>
      <FormDialogCancelarBoton onCancelar={onCerrar} disabled={importando}>Cerrar</FormDialogCancelarBoton>
      {!importado && !tarifasPreparadas && (
        <Button onClick={onBuscar} disabled={cargando || importando}>
          {cargando ? "Leyendo correos…" : tarifasPreparadas === 0 ? "Volver a buscar" : "Buscar tarifas en el correo"}
        </Button>
      )}
      {!!tarifasPreparadas && (
        <Button onClick={onImportar} disabled={cargando || importando || seleccionadas === 0}>
          {importando ? "Cargando borradores…" : `Cargar ${seleccionadas} tarifa(s) en borrador`}
        </Button>
      )}
    </>
  );
}

export function ExtraerCorreoDialog({ open, onOpenChange, onDone }: Props) {
  const { organizationId } = useOrganization();
  const [extraccion, setEstado] = useState<Estado | null>(null);
  const estado = deOrganizacion(extraccion, organizationId);
  const [cargando, setCargando] = useState(false);
  const [importando, setImportando] = useState(false);
  const [seleccion, setSeleccion] = useState<Set<number>>(new Set());
  const [resultadoImport, setResultado] = useState<{ organizationId: string; creadas: number; errores: string[] } | null>(null);
  const resultado = deOrganizacion(resultadoImport, organizationId);
  const [pendientes, setFaltantes] = useState<(Faltantes & { organizationId: string }) | null>(null);
  const faltantes = deOrganizacion(pendientes, organizationId);
  const [altasHechas, setAltasHechas] = useState(0);

  /** Valida filas contra catálogos frescos y detecta duplicados y faltantes. */
  const preparar = async (filas: FilaCorreo[], erroresBase: string[], resumen: Estado["resumen"]) => {
    if (!organizationId) return;
    const [catalogos, existentes] = await Promise.all([
      fetchCatalogosImportacionCorreo(organizationId), fetchTarifasConflictosImportacion(organizationId),
    ]);
    const { puertos, agentes, navieras, tipos, rutas } = catalogos.validacion;
    const prep = prepararImportacion(filas.map((f) => ({ ...f })), { puertos, agentes, navieras, tipos, rutas }, catalogos.existencia);
    const conflictos = detectarConflictos(prep.tarifas, existentes, rutas, hoyMx(), catalogos.tiposComparacion);
    const f = faltantesDeCatalogo(filas, catalogos.existencia);
    setFaltantes(f.pendientes.length ? { ...f, organizationId } : null); setAltasHechas(0);
    setSeleccion(seleccionInicial(prep.tarifas.length, conflictos));
    const { proveedorDe, nombreAgenteDe } = mapearAgentes(agentes);
    setEstado({
      organizationId,
      prep: { tarifas: prep.tarifas, errores: [...erroresBase, ...prep.errores] }, resumen, conflictos,
      proveedorDe, nombreAgenteDe,
      puertos: new Map(puertos.map((p): [string, string] => [p.id, p.name])),
      navieras: new Map(navieras.map((n): [string, string] => [n.id, n.name])),
    });
  };

  const prepararPendientes = async () => {
    if (!faltantes) return;
    setCargando(true); setResultado(null); setEstado(null); setFaltantes(null);
    try { await preparar(faltantes.pendientes, [], [{ proveedor: "Tarifas pendientes de alta", filas: faltantes.pendientes.length }]); }
    catch (e) { mostrarError(e); }
    finally { setCargando(false); }
  };

  const mostrarError = (e: unknown) => {
    if (!organizationId) return;
    setFaltantes(null); setSeleccion(new Set());
    setEstado({ organizationId, prep: { tarifas: [], errores: [`No se pudieron preparar las tarifas: ${getErrorMessage(e)}`] }, resumen: [], conflictos: [], proveedorDe: new Map(), nombreAgenteDe: new Map(), puertos: new Map(), navieras: new Map() });
  };

  const extraer = async () => {
    if (!organizationId) return;
    setCargando(true); setResultado(null); setEstado(null); setFaltantes(null);
    try {
      const lectura = await leerCorreos(organizationId);
      await preparar(lectura.filas, lectura.errores, lectura.resumen);
    } catch (e) {
      setEstado({ organizationId, prep: { tarifas: [], errores: [`No se pudieron leer los correos: ${getErrorMessage(e)}`] }, resumen: [], conflictos: [], proveedorDe: new Map(), nombreAgenteDe: new Map(), puertos: new Map(), navieras: new Map() });
    } finally { setCargando(false); }
  };

  const importar = async () => {
    if (!estado || !organizationId || importando) return;
    setImportando(true);
    try {
      const res = await guardarSeleccionadas(organizationId, seleccion, estado.prep.tarifas);
      setResultado({ ...res, organizationId }); setEstado(null);
      if (res.creadas > 0) onDone();
    } finally { setImportando(false); }
  };

  const cerrar = (v: boolean) => {
    if (!v && importando) return;
    if (!v) { setEstado(null); setResultado(null); setFaltantes(null); }
    onOpenChange(v);
  };
  const tarifasPreparadas = estado?.prep.tarifas.length;
  const sinTarifas = tarifasPreparadas === 0;
  const mostrarAltas = Boolean(resultado) || sinTarifas;
  const errores = erroresVisibles(resultado, estado);
  const footer = (
    <ExtraerCorreoAcciones
      tarifasPreparadas={tarifasPreparadas}
      importado={Boolean(resultado)}
      cargando={cargando}
      importando={importando}
      seleccionadas={seleccion.size}
      onCerrar={() => cerrar(false)}
      onBuscar={() => void extraer()}
      onImportar={() => void importar()}
    />
  );

  return (
    <FormDialogShell open={open} onOpenChange={cerrar} isDirty={Boolean(estado && !resultado)} busy={importando} icon={Mail} title="Extraer de correo"
      description="Lee el correo más reciente de cada agente (Longsail, Golden, Oriental y Rainbow) y prepara las tarifas. Entran en borrador hasta aprobarse, igual que al capturarlas a mano."
      size="lg" footer={footer}>
      <div className="space-y-3 text-body-sm">
        {cargando && !estado && <p>Buscando correos de los 4 agentes…</p>}
        {estado && (
          <>
            <TarifasPorProveedor tarifas={estado.prep.tarifas} proveedorDe={estado.proveedorDe} nombreAgenteDe={estado.nombreAgenteDe}
              puertos={estado.puertos} navieras={estado.navieras} />
            {sinTarifas && estado.prep.errores.length === 0 ? (
              <p role="status">No se encontraron tarifas para preparar en el correo.</p>
            ) : (
              <p>Listas para cargar: <strong>{tarifasPreparadas}</strong> tarifa(s). Renglones con error: <strong>{estado.prep.errores.length}</strong> (se omiten).</p>
            )}
            <ConflictosTarifasLista tarifas={estado.prep.tarifas} conflictos={estado.conflictos} seleccion={seleccion}
              onToggle={(i, v) => setSeleccion((s) => { const n = new Set(s); if (v) n.add(i); else n.delete(i); return n; })} />
          </>
        )}
        {resultado && <p>Se cargaron <strong>{resultado.creadas}</strong> tarifa(s) en borrador.</p>}
        {mostrarAltas && faltantes && (
          <PendientesAltaSeccion faltantes={faltantes} altasHechas={altasHechas} cargando={cargando}
            onAltas={setAltasHechas} onPreparar={() => void prepararPendientes()} />
        )}
        <ErroresLista errores={errores} />
      </div>
    </FormDialogShell>
  );
}
