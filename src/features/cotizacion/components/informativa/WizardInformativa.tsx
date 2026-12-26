/**
 * Wizard de cotización informativa (tarifario). Un solo paso por simplicidad:
 * datos generales + tarifas + notas. Crea la cotización con tipo_documento='informativa'.
 */
import { useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { getErrorMessage } from "@/lib/errors";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { useDirtyGuard } from "@/hooks/shared/useDirtyGuard";
import { useAuth } from "@/lib/contexts/AuthContext";
import { useClientesForSelect } from "@/features/cliente/hooks";
import { useCreateCotizacionInformativa } from "@/features/cotizacion/hooks";
import SeccionTarifasInformativas from "./SeccionTarifasInformativas";
import {
  DatosGeneralesInformativaCard,
  type ErroresGeneralesInformativa,
} from "./DatosGeneralesInformativaCard";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import {
  nuevaTarifaInformativa,
  validateCotizacionInformativa,
  type TarifaInformativa,
} from "@/features/cotizacion/types";

function getErroresGeneralesInformativa({
  validar,
  clienteId,
  vigenciaDesde,
  vigenciaHasta,
  desdeInvalida,
  hastaInvalida,
}: {
  validar: boolean;
  clienteId: string;
  vigenciaDesde: string;
  vigenciaHasta: string;
  desdeInvalida: boolean;
  hastaInvalida: boolean;
}): ErroresGeneralesInformativa {
  const errorDesde = desdeInvalida ? "Fecha inválida. Usa DD/MM/AAAA." : undefined;
  const errorHasta = hastaInvalida ? "Fecha inválida. Usa DD/MM/AAAA." : undefined;
  if (!validar) return { desde: errorDesde, hasta: errorHasta };
  const rangoInvalido = vigenciaDesde && vigenciaHasta && vigenciaDesde > vigenciaHasta;
  return {
    cliente: clienteId ? undefined : "Cliente requerido.",
    desde: errorDesde ?? (vigenciaDesde ? undefined : "Vigencia desde requerida."),
    hasta: errorHasta ?? (
      !vigenciaHasta
        ? "Vigencia hasta requerida."
        : rangoInvalido
          ? "La vigencia desde no puede ser posterior a vigencia hasta."
          : undefined
    ),
  };
}

function tieneCambiosBorrador(
  campos: string[],
  tarifas: TarifaInformativa[],
  tarifaInicial: TarifaInformativa,
) {
  return campos.some(Boolean)
    || tarifas.length !== 1
    || JSON.stringify(tarifas[0]) !== JSON.stringify(tarifaInicial);
}

export default function WizardInformativa() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const {
    data: clientes = [],
    isLoading: loadingClientes = false,
    isError: errorClientes = false,
    refetch: refetchClientes,
  } = useClientesForSelect();
  const createMut = useCreateCotizacionInformativa();

  const [clienteId, setClienteId] = useState("");
  const [vigenciaDesde, setVigenciaDesde] = useState("");
  const [vigenciaHasta, setVigenciaHasta] = useState("");
  const [desdeInvalida, setDesdeInvalida] = useState(false);
  const [hastaInvalida, setHastaInvalida] = useState(false);
  const [notas, setNotas] = useState("");
  const formId = useId();
  const formRef = useRef<HTMLDivElement>(null);
  const [intentoValidacion, setIntentoValidacion] = useState(0);
  useEffect(() => {
    if (intentoValidacion) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [intentoValidacion]);
  const [tarifaInicial] = useState(nuevaTarifaInformativa);
  const [tarifas, setTarifas] = useState<TarifaInformativa[]>([tarifaInicial]);
  const hayCambios = tieneCambiosBorrador([clienteId, vigenciaDesde, vigenciaHasta, notas], tarifas, tarifaInicial);
  const { guardDialog, confirmarSalida } = useDirtyGuard(hayCambios && !createMut.isPending, true);
  const validar = intentoValidacion > 0;
  const erroresGenerales = getErroresGeneralesInformativa({
    validar, clienteId, vigenciaDesde, vigenciaHasta, desdeInvalida, hastaInvalida,
  });

  const guardar = async () => {
    if (desdeInvalida || hastaInvalida) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }
    const cliente = clientes.find((c) => c.id === clienteId);
    const input = {
      cliente_id: clienteId || null,
      cliente_nombre: cliente?.nombre ?? "",
      es_prospecto: false,
      vigencia_desde: vigenciaDesde,
      vigencia_hasta: vigenciaHasta,
      tarifas,
      notas,
      operador: user?.email ?? "",
    };
    const v = validateCotizacionInformativa(input);
    if (!v.ok) {
      setIntentoValidacion((n) => n + 1);
      notifyError(undefined, { title: "Revisa los datos", description: v.errores.join(" • "), method: "FEATURES_COTIZACION_COMPONENTS_INFORMATIVA_WIZARDINFORMATIVA_1" });
      return;
    }
    try {
      const cot = await createMut.mutateAsync(input);
      notifySuccess(undefined, { title: "Tarifario creado", description: `Folio ${cot.folio}` });
      navigate(`/cotizaciones/${cot.id}`);
    } catch (e) {
      const msg = getErrorMessage(e);
      notifyError(undefined, { title: msg, error: e, method: "FEATURES_COTIZACION_COMPONENTS_INFORMATIVA_WIZARDINFORMATIVA_2" });
    }
  };

  return (
    <div ref={formRef} className="max-w-5xl mx-auto space-y-6">
      <DatosGeneralesInformativaCard
        formId={formId}
        clientes={clientes}
        loadingClientes={loadingClientes}
        errorClientes={errorClientes}
        onRefetchClientes={refetchClientes}
        clienteId={clienteId}
        onClienteChange={setClienteId}
        vigenciaDesde={vigenciaDesde}
        onVigenciaDesdeChange={setVigenciaDesde}
        vigenciaHasta={vigenciaHasta}
        onVigenciaHastaChange={setVigenciaHasta}
        onDesdeInvalidChange={setDesdeInvalida}
        onHastaInvalidChange={setHastaInvalida}
        errores={erroresGenerales}
      />

      <Card>
        <CardHeader><CardTitle>Tarifas vigentes</CardTitle></CardHeader>
        <CardContent>
          <SeccionTarifasInformativas tarifas={tarifas} onChange={setTarifas} validar={validar} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Notas y condiciones</CardTitle></CardHeader>
        <CardContent>
          <Label htmlFor="wizard-informativa-notas" className="sr-only">Notas y condiciones</Label>
          <Textarea
            id="wizard-informativa-notas"
            value={notas}
            onChange={(e) => setNotas(e.target.value)}
            placeholder="Condiciones generales, vigencia de tipo de cambio, exclusiones, etc."
            rows={4}
          />
        </CardContent>
      </Card>

      <div className="flex justify-end gap-2">
        <Button variant="outline" disabled={createMut.isPending} onClick={() => confirmarSalida(() => navigate("/cotizaciones"))}>
          Cancelar
        </Button>
        <Button onClick={guardar} disabled={createMut.isPending}>
          {createMut.isPending ? "Guardando…" : "Guardar tarifario"}
        </Button>
      </div>
      {guardDialog}
    </div>
  );
}
