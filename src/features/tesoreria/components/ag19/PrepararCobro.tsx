import { useId, useState } from "react";
import { Link } from "react-router";
import { useDocumentosDelCliente } from "@/features/cliente";
import { useClientesForSelect } from "@/features/cliente/hooks";
import SearchInput from "@/components/shared/SearchInput";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { SolicitudAg19 } from "@/services/ag19";
import type { Apunte, Linea } from "../../domain/evidencia";

type Cliente = { id: string; nombre: string };
type Campos = { cliente?: Cliente; documentos: string[]; tc: string; motivo: string };
type Props = {
  cuenta: string;
  linea: Linea;
  apunte?: Apunte;
  preparar: (datos: SolicitudAg19) => Promise<void>;
  editar: (sucia: boolean) => void;
};

function BuscarCliente({ elegir }: { elegir: (c: Cliente) => void }) {
  const consulta = useClientesForSelect();
  const [texto, buscar] = useState("");
  const valor = texto.trim().toLocaleLowerCase("es-MX");
  const lista = (consulta.data ?? []).filter(c => c.nombre.toLocaleLowerCase("es-MX").includes(valor));
  if (consulta.isError) return <p role="alert">No pudimos cargar los clientes. <Button type="button"
    variant="link" onClick={() => void consulta.refetch()}>Reintentar</Button></p>;
  return <div className="space-y-1">
    <SearchInput aria-label="Buscar cliente del depósito" value={texto} onChange={buscar}
      placeholder="Buscar cliente del depósito" />
    {consulta.isLoading && <p role="status">Cargando clientes…</p>}
    {consulta.isSuccess && valor && !lista.length && <p role="status">Sin coincidencias. Revisa el nombre.</p>}
    {valor && lista.slice(0, 8).map(c => <Button key={c.id} type="button" variant="outline"
      className="h-auto min-h-11 w-full justify-start whitespace-normal text-left" onClick={() => elegir(c)}>
      {c.nombre}
    </Button>)}
    {valor && lista.length > 8 && <p>Escribe más letras para acotar la búsqueda.</p>}
  </div>;
}

function XmlCliente({ cliente, seleccion, cambiar }: {
  cliente: Cliente; seleccion: string[]; cambiar: (ids: string[]) => void;
}) {
  const id = useId();
  const consulta = useDocumentosDelCliente(cliente.id);
  const archivos = (consulta.data ?? []).filter(d => d.cliente_id === cliente.id && /\.xml$/i.test(d.nombre));
  return <div className="space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p>Originales XML · {seleccion.length} de 10 seleccionados</p>
      <Link to={"/clientes/" + cliente.id + "?tab=documentos"} target="_blank" rel="noopener noreferrer"
        className="text-primary underline">Abrir expediente en otra pestaña</Link>
    </div>
    {consulta.isError && <p role="alert">No pudimos abrir el expediente del cliente.</p>}
    {consulta.isLoading && <p role="status">Buscando XML…</p>}
    {consulta.isSuccess && !archivos.length && <p>Guarda los XML originales en el expediente del cliente y actualiza la lista.</p>}
    {archivos.map(d => {
      const marcado = seleccion.includes(d.id);
      const excede = (d.tamano_bytes ?? 0) > 1048576;
      return <div key={d.id} className="flex min-w-0 items-start gap-2">
        <Checkbox id={id + d.id} checked={marcado} disabled={excede || (!marcado && seleccion.length >= 10)}
          onCheckedChange={v => cambiar(v === true ? [...seleccion, d.id] : seleccion.filter(x => x !== d.id))} />
        <Label htmlFor={id + d.id} className="min-w-0 font-normal leading-snug [overflow-wrap:anywhere]">
          {d.nombre}{excede && " · Excede 1 MB"}
        </Label>
      </div>;
    })}
    <Button type="button" variant="link" disabled={consulta.isFetching} onClick={() => {
      cambiar([]);
      void consulta.refetch();
    }}>Actualizar lista de XML</Button>
  </div>;
}

function validar(campos: Campos, ignorado: boolean) {
  if (!ignorado) {
    if (!campos.cliente) return "Selecciona el cliente que aparece en el aviso.";
    if (!campos.documentos.length) return "Selecciona las facturas del reparto.";
    if (!/^\d{1,3}(\.\d{1,6})?$/.test(campos.tc) || Number(campos.tc) <= 1) return "Indica los pesos por dólar al recibir el cobro.";
  }
  if (campos.motivo.trim().length < 10) return "Describe el motivo con al menos 10 caracteres.";
}

export function PrepararCobro({ cuenta, linea: l, apunte, preparar, editar }: Props) {
  const id = useId();
  const [clave, renovar] = useState(() => crypto.randomUUID());
  const [campos, fijar] = useState<Campos>({ documentos: [], tc: "", motivo: "" });
  const ignorado = apunte?.estadoConciliacion === "Ignorado";
  const { cliente, documentos, tc, motivo } = campos;
  function cambiar(valores: Partial<Campos>) {
    renovar(crypto.randomUUID());
    editar(true);
    fijar({ ...campos, ...valores });
  }
  const falta = validar(campos, ignorado);
  const enviar = () => {
    if (falta || !l.statementId || !l.version) return;
    void preparar({ cuenta, linea: l.id, statementId: l.statementId, version: l.version,
      clave, motivo: motivo.trim(), ...(apunte && { movimiento: apunte.id }),
      ...(!ignorado && { cliente: cliente?.id, documentos, tipoCambio: Number(tc) }) });
  };
  return <>
    {apunte && <div className="space-y-1 rounded-md bg-muted p-3">
      <p>Ya incluido en el saldo · {apunte.concepto}</p>
      <p>Banco · {l.referencia || "Sin referencia"} · Auxiliar · {apunte.referencia || "Sin referencia"}</p>
      {apunte.motivoIgnorar && <p>Motivo anterior · {apunte.motivoIgnorar}</p>}
    </div>}
    {!ignorado && <>
      {cliente ? <>
        <div className="flex flex-wrap items-center justify-between gap-1">
          <strong>{cliente.nombre}</strong>
          <Button type="button" variant="link" onClick={() => cambiar({ cliente: undefined, documentos: [] })}>Cambiar cliente</Button>
        </div>
        <XmlCliente cliente={cliente} seleccion={documentos} cambiar={ids => cambiar({ documentos: ids })} />
      </> : <BuscarCliente elegir={c => cambiar({ cliente: c, documentos: [] })} />}
      <div>
        <Label htmlFor={id + "tc"}>Tipo de cambio del cobro</Label>
        <Input id={id + "tc"} inputMode="decimal" placeholder="MXN por USD" maxLength={10}
          value={tc} onChange={e => cambiar({ tc: e.target.value })} />
      </div>
    </>}
    <div>
      <Label htmlFor={id + "motivo"}>Motivo y referencia del soporte</Label>
      <Textarea id={id + "motivo"} rows={2} maxLength={400} value={motivo}
        onChange={e => cambiar({ motivo: e.target.value })} />
    </div>
    <p role="status">{falta ?? "En el siguiente paso podrás revisar el efecto y adjuntar el aviso en PDF."}</p>
    <Button type="button" disabled={!!falta} onClick={enviar}>Preparar propuesta</Button>
  </>;
}
