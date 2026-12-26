/**
 * Captura de un valor de propiedad según su tipo. Guarda al salir del campo
 * (texto/número/fecha) o al elegir (listas).
 */
import { useRef, useState, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { idVigente, type PropiedadCrm } from "@/features/crm/services/propiedadesCrm";
import type { ValorCrm, ValorEntrada } from "@/features/crm/services/valoresCrm";

const NINGUNA = "ninguna";

interface Props {
  prop: PropiedadCrm;
  valor?: ValorCrm & { updated_at?: string };
  disabled: boolean;
  conflicto?: boolean;
  consultando?: boolean;
  onGuardar: (v: ValorEntrada, version: string | null) => void | Promise<boolean>;
  /** Alta local sin escritura remota por pulsación. */
  capturaLocal?: string;
  onEditar?: (tieneCambios: boolean) => void;
  descripcionId?: string;
  renderEstado?: (valorVisible: ValorEntrada) => ReactNode;
}

function inicialTexto(prop: PropiedadCrm, v?: ValorCrm): string {
  if (!v) return "";
  if (prop.tipo === "numero") return v.valor_numero?.toString() ?? "";
  if (prop.tipo === "fecha") return v.valor_fecha ?? "";
  return v.valor_texto ?? "";
}

export function CampoPropiedad(props: Props) {
  const { prop, valor, disabled, onGuardar, descripcionId, renderEstado } = props;
  const version = valor?.updated_at ?? null;
  const seleccionados = (valor?.opcion_ids ?? []).map((id) => idVigente(prop.opciones, id));
  const activas = prop.opciones.filter((o) => !o.archivada || seleccionados.includes(o.id));
  const id = `prop-${prop.id}`;

  if (prop.tipo === "seleccion") {
    return (
      <>
      <Select value={seleccionados[0] ?? NINGUNA} disabled={disabled}
        onValueChange={(v) => { void onGuardar(v === NINGUNA ? null : v, version); }}>
        <SelectTrigger id={id} aria-label={prop.etiqueta} aria-describedby={descripcionId}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={NINGUNA}>Sin definir</SelectItem>
          {activas.map((o) => <SelectItem key={o.id} value={o.id}>{o.etiqueta}</SelectItem>)}
        </SelectContent>
      </Select>
      {renderEstado?.(seleccionados[0] ?? null)}
      </>
    );
  }

  if (prop.tipo === "multiseleccion") {
    const alternar = (opId: string, on: boolean) =>
      onGuardar(on ? [...seleccionados, opId] : seleccionados.filter((s) => s !== opId), version);
    return (
      <>
      <div className="flex flex-wrap gap-3" role="group" aria-label={prop.etiqueta} aria-describedby={descripcionId}>
        {activas.map((o) => (
          <Label key={o.id} size="sm" className="flex min-h-11 items-center gap-2 font-normal md:min-h-0">
            <Checkbox checked={seleccionados.includes(o.id)} disabled={disabled}
              onCheckedChange={(c) => alternar(o.id, c === true)} />
            {o.etiqueta}
          </Label>
        ))}
      </div>
      {renderEstado?.(seleccionados)}
      </>
    );
  }

  return <CampoCaptura {...props} />;
}

function CampoCaptura({ prop, valor, disabled, conflicto, consultando, onGuardar, capturaLocal, onEditar, descripcionId, renderEstado }: Props) {
  const [borrador, setBorrador] = useState<{ texto: string; version: string | null } | null>(null);
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const borradorRef = useRef<{ texto: string; version: string | null } | null>(null);
  const fechaInvalidaRef = useRef(false);
  const actual = inicialTexto(prop, valor);
  const version = valor?.updated_at ?? null;
  const texto = capturaLocal ?? borrador?.texto ?? actual;
  const hayConflicto = borrador !== null && (borrador.version !== version || conflicto);

  function manejarFechaInvalida(invalida: boolean) {
    fechaInvalidaRef.current = invalida;
    setFechaInvalida(invalida);
  }

  function editar(textoNuevo: string) {
    if (capturaLocal !== undefined) {
      void onGuardar(textoNuevo || null, version);
      return;
    }
    const tieneCambios = textoNuevo !== actual;
    const next = tieneCambios ? { texto: textoNuevo, version: borradorRef.current ? borradorRef.current.version : version } : null;
    borradorRef.current = next;
    setBorrador(next);
    onEditar?.(tieneCambios);
  }

  async function guardar(versionObservada: string | null) {
    const draft = borradorRef.current ?? borrador;
    if (!draft || disabled || (prop.tipo === "fecha" && fechaInvalidaRef.current)) return;
    const confirmado = await onGuardar(draft.texto || null, versionObservada);
    if (confirmado !== false) {
      if (borradorRef.current === draft) borradorRef.current = null;
      setBorrador((previo) => previo === draft ? null : previo);
    }
  }

  const tipoInput = prop.tipo === "numero" ? "number" : "text";
  return (
    <>
    {prop.tipo === "fecha" ? (
      <div
        onBlur={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
          if (fechaInvalidaRef.current) return;
          const draft = borradorRef.current;
          // `onInvalidChange` se dispara en efecto; en el mismo tick de blur
          // un texto no vacío purgado a "" indica captura inválida, no borrado.
          const textoCapturado = e.target instanceof HTMLInputElement ? e.target.value.trim() : "";
          if (draft && draft.texto === "" && textoCapturado !== "") return;
          if (draft && !hayConflicto) void guardar(draft.version);
        }}
      >
        <DatePickerMx
          id={`prop-${prop.id}`}
          value={texto}
          disabled={disabled}
          aria-label={prop.etiqueta}
          calendarLabel={`Abrir calendario de ${prop.etiqueta}`}
          aria-describedby={descripcionId}
          onChange={editar}
          onInvalidChange={manejarFechaInvalida}
          className="w-full"
        />
      </div>
    ) : (
      <Input
        id={`prop-${prop.id}`} type={tipoInput} value={texto} disabled={disabled} aria-label={prop.etiqueta}
        onChange={(e) => editar(e.target.value)}
        onBlur={() => { if (borrador && !hayConflicto) void guardar(borrador.version); }}
        aria-describedby={descripcionId}
        maxLength={prop.tipo === "texto" ? 500 : undefined}
      />
    )}
    {hayConflicto && (
      <div className="space-y-2 text-body-sm">
        <p role="status">Valor actual: {actual || "Sin definir"}</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => editar(actual)}>
            Usar valor actual
          </Button>
          <Button type="button" size="sm" disabled={disabled || consultando || fechaInvalida} onClick={() => { void guardar(version); }}>
            Guardar mi cambio
          </Button>
        </div>
      </div>
    )}
    {renderEstado?.(texto)}
    </>
  );
}
