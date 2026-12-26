/**
 * Formulario de condiciones por naviera (carta garantía + días libres).
 * Vínculo obligatorio a proveedor tipo "Naviera".
 */
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  useCondicionNavieraMutations,
  useProveedoresNaviera,
} from "@/features/costeo/hooks/useNavieraCondiciones";
import type {
  CosteoNavieraCondicion,
  NavieraCondicionInput,
} from "@/features/costeo/types/navieraCondicion";
import { NavieraProveedorField } from "@/features/costeo/components/NavieraProveedorField";
import { NavieraCartaGarantiaFields } from "@/features/costeo/components/NavieraCartaGarantiaFields";

interface Props {
  navieraId: string;
  navieraNombre: string;
  existente: CosteoNavieraCondicion | null;
  onSaved: () => void;
  onStateChange?: (state: { isDirty: boolean; busy: boolean }) => void;
  organizationIdOverride?: string | null;
  proveedorFijo?: { id: string; nombre: string };
}

const empty = (navieraId: string, proveedorId = ""): NavieraCondicionInput => ({
  naviera_id: navieraId,
  proveedor_id: proveedorId,
  tiene_carta_garantia: false,
  carta_garantia_vigente_hasta: null,
  carta_garantia_folio: null,
  carta_garantia_notas: null,
  dias_libres_demoras_default: 0,
  moneda_demoras: "USD",
  notas: null,
});

function buildInicialNaviera(
  navieraId: string,
  existente: CosteoNavieraCondicion | null,
  proveedorFijoId?: string,
): NavieraCondicionInput {
  if (!existente) return empty(navieraId, proveedorFijoId ?? "");
  return {
    naviera_id: existente.naviera_id,
    proveedor_id: proveedorFijoId ?? existente.proveedor_id,
    tiene_carta_garantia: existente.tiene_carta_garantia,
    carta_garantia_vigente_hasta: existente.carta_garantia_vigente_hasta,
    carta_garantia_folio: existente.carta_garantia_folio,
    carta_garantia_notas: existente.carta_garantia_notas,
    dias_libres_demoras_default: existente.dias_libres_demoras_default,
    moneda_demoras: existente.moneda_demoras,
    notas: existente.notas,
  };
}

function esNavieraFormValido(form: NavieraCondicionInput, sinProveedor: boolean, vigenciaInvalida: boolean): boolean {
  return !sinProveedor
    && Boolean(form.proveedor_id)
    && (!form.tiene_carta_garantia || (Boolean(form.carta_garantia_vigente_hasta) && !vigenciaInvalida));
}

function getFaltantesNaviera(form: NavieraCondicionInput, sinProveedor: boolean, intentoEnvio: boolean) {
  return {
    faltaProveedor: intentoEnvio && !sinProveedor && !form.proveedor_id,
    faltaVigencia: intentoEnvio && form.tiene_carta_garantia && !form.carta_garantia_vigente_hasta,
  };
}

export function NavieraCondicionForm({
  navieraId, existente, onSaved, onStateChange, organizationIdOverride, proveedorFijo,
}: Props) {
  const { data: proveedores = [] } = useProveedoresNaviera();
  const { guardar } = useCondicionNavieraMutations(organizationIdOverride);
  const [inicial] = useState<NavieraCondicionInput>(() => buildInicialNaviera(navieraId, existente, proveedorFijo?.id));
  const [form, setForm] = useState<NavieraCondicionInput>(inicial);
  const [intentoEnvio, setIntentoEnvio] = useState(false);
  const [vigenciaInvalida, setVigenciaInvalida] = useState(false);

  const sinProveedor = !proveedorFijo && proveedores.length === 0;
  const isDirty = JSON.stringify(form) !== JSON.stringify(inicial);

  useEffect(() => {
    onStateChange?.({ isDirty, busy: guardar.isPending });
  }, [isDirty, guardar.isPending, onStateChange]);

  const { faltaProveedor, faltaVigencia } = getFaltantesNaviera(form, sinProveedor, intentoEnvio);
  const valido = esNavieraFormValido(form, sinProveedor, vigenciaInvalida);
  const bloqueoFecha = form.tiene_carta_garantia && vigenciaInvalida;
  const fieldsDisabled = sinProveedor || guardar.isPending;

  const submit = async () => {
    setIntentoEnvio(true);
    if (!valido || guardar.isPending) return;
    try {
      await guardar.mutateAsync({ input: form, id: existente?.id });
      onSaved();
    } catch {
      // onError del hook ya muestra la notificación.
    }
  };

  return (
    <form
      noValidate
      onSubmit={(e) => { e.preventDefault(); void submit(); }}
      className="space-y-4"
    >
      <NavieraProveedorField
        proveedorFijo={proveedorFijo}
        proveedores={proveedores}
        value={form.proveedor_id}
        faltaProveedor={faltaProveedor}
        onChange={(v) => setForm((actual) => ({ ...actual, proveedor_id: v }))}
      />

      <fieldset disabled={fieldsDisabled} className="space-y-4 disabled:opacity-60">
      {sinProveedor && (
        <p className="text-body-sm text-muted-foreground">
          Vincula primero un proveedor tipo &quot;Naviera&quot; para capturar carta garantía y demoras.
        </p>
      )}
      <NavieraCartaGarantiaFields form={form} setForm={setForm} disabled={fieldsDisabled} onInvalidChange={setVigenciaInvalida} />
      {faltaVigencia && (
        <p role="alert" className="text-body-sm text-destructive">
          Captura la fecha de vigencia de la carta garantía.
        </p>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <Label htmlFor="nav-dias-libres">Días libres de demoras (estándar)</Label>
          <Input
            id="nav-dias-libres"
            type="number"
            min={0}
            value={form.dias_libres_demoras_default}
            onChange={(e) =>
              setForm({ ...form, dias_libres_demoras_default: Number(e.target.value) || 0 })
            }
          />
        </div>
        <div>
          <Label htmlFor="nav-moneda">Moneda de demoras</Label>
          <Select
            value={form.moneda_demoras}
            onValueChange={(v) => setForm({ ...form, moneda_demoras: v })}
          >
            <SelectTrigger id="nav-moneda"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="USD">USD</SelectItem>
              <SelectItem value="MXN">MXN</SelectItem>
              <SelectItem value="EUR">EUR</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div>
        <Label htmlFor="nav-notas">Notas generales</Label>
        <Textarea
          id="nav-notas"
          rows={2}
          value={form.notas ?? ""}
          onChange={(e) => setForm({ ...form, notas: e.target.value || null })}
        />
      </div>

      </fieldset>

      <div className="flex justify-end">
        <Button type="submit" disabled={fieldsDisabled || !form.proveedor_id || bloqueoFecha} loading={guardar.isPending}>
          {existente ? "Actualizar" : "Crear"} condiciones
        </Button>
      </div>
    </form>
  );
}
