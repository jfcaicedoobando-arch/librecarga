import { useNavigate } from "react-router";
import { useDestinoEdicionEmbarque } from "../../hooks/useNavegacionEdicionEmbarque";
import { PackageOpen, Pencil } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { useContenedoresEmbarque } from "@/features/embarques/hooks";
import { useTiposContenedor } from "@/features/catalogos/hooks";
import { resolveTipoContenedorNombre } from "@/lib/domain/tipoContenedor";
import { formatNumber } from "@/lib/formatters";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { DataTable, defineColumns } from "@/components/shared/DataTable";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import {
  esMarcadorContenedor,
  mostrarColumnaCarga,
  mostrarResumenUniforme,
  valorCargaCapturada,
  valoresUniformes,
} from "./contenedorReadonlyPresentacion";

interface Props {
  embarqueId: string;
}
interface Contenedor {
  id: string;
  numero_contenedor?: string | null;
  tipo_contenedor?: string | null;
  bl_house?: string | null;
  peso_kg?: number | string | null;
  volumen_m3?: number | string | null;
  piezas?: number | null;
}
/** v13.823.341 — avisa cuántos renglones aún no tienen número de contenedor. */
function BadgePendientes({ pendientes }: { pendientes: number }) {
  if (pendientes <= 0) return null;
  return (
    <Badge variant="outline" className="border-warning text-warning font-normal">
      {pendientes === 1
        ? "Contenedor pendiente de captura"
        : `${pendientes} contenedores pendientes de captura`}
    </Badge>
  );
}

interface CargaCellProps {
  contenedor: Contenedor;
  campo: "peso_kg" | "volumen_m3" | "piezas";
  vacio: string;
  decimals?: number;
}

function CargaCell({ contenedor, campo, vacio, decimals }: CargaCellProps) {
  const valor = valorCargaCapturada(contenedor, campo);
  return (
    <span className="tabular-nums">
      {valor === null
        ? <span className="text-muted-foreground">{vacio}</span>
        : formatNumber(valor, decimals === undefined ? undefined : { decimals })}
    </span>
  );
}

export function SeccionContenedoresReadonly({ embarqueId }: Props) {
  const navigate = useNavigate();
  const { data: contenedores = [], isLoading, isError, isFetching, refetch } =
    useContenedoresEmbarque(embarqueId);
  const { data: tiposContenedor = [] } = useTiposContenedor();

  const edicion = useDestinoEdicionEmbarque(embarqueId, 2);
  const irAEditar = () => navigate(edicion.to, { state: edicion.state });

  const lista = contenedores;
  // v13.823.341 — un renglón sin número no es un contenedor operativo: el
  // borrador lo crea como marcador. Antes el título decía "Contenedores (1)"
  // con número vacío y peso/piezas en cero.
  const capturados = lista.filter((c) => (c.numero_contenedor ?? "").trim().length > 0).length;
  const pendientes = lista.length - capturados;
  const mostrarBLHouse = lista.some((c) => (c.bl_house ?? "").trim().length > 0);
  const operativos = lista.filter((c) => !esMarcadorContenedor(c));
  const pesos = operativos.map((c) => Number(c.peso_kg) || 0);
  const volumenes = operativos.map((c) => Number(c.volumen_m3) || 0);
  const piezas = operativos.map((c) => c.piezas ?? 0);
  const pesoUniforme = valoresUniformes(pesos);
  const volumenUniforme = valoresUniformes(volumenes);
  const piezasUniformes = valoresUniformes(piezas);
  const mostrarPeso = mostrarColumnaCarga(pesoUniforme, pendientes);
  const mostrarVolumen = mostrarColumnaCarga(volumenUniforme, pendientes);
  const mostrarPiezas = mostrarColumnaCarga(piezasUniformes, pendientes);
  const hayResumenUniforme = mostrarResumenUniforme(
    pendientes,
    [pesoUniforme, volumenUniforme, piezasUniformes],
  );

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3 pb-3">
        <div>
          <CardTitle className="flex flex-wrap items-center gap-2">
            <span>Contenedores ({capturados})</span>
            <BadgePendientes pendientes={pendientes} />
          </CardTitle>
          <p className="text-body-sm text-muted-foreground mt-1">
            Para agregar, editar o eliminar contenedores usa el botón
            <span className="font-medium"> Editar contenedores</span>.
          </p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={irAEditar}>
          <Pencil className="h-4 w-4 mr-1" />
          Editar contenedores
        </Button>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="flex items-center justify-center py-6 text-body text-muted-foreground">
            <EmptyStateInline loading message="Cargando contenedores…" />
          </div>
        ) : isError ? (
          <ErrorStateInline
            title="No se pudieron consultar los contenedores"
            message="Reintenta para recuperar los contenedores de este embarque."
            onRetry={() => void refetch()}
            retrying={isFetching}
          />
        ) : lista.length === 0 ? (
          <div className="rounded-md border border-dashed border-border">
            <EmptyStateInline
              icon={PackageOpen}
              message="Aún no hay contenedores capturados para este embarque."
              className="py-6"
            />
          </div>
        ) : (
          <div className="space-y-3">
            {hayResumenUniforme && (
              <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/30 px-3 py-2 text-body-sm">
                <span className="font-medium text-muted-foreground">Todos los contenedores:</span>
                {pesoUniforme && (
                  <Badge variant="outline" className="font-normal">
                    {formatNumber(pesos[0])} kg
                  </Badge>
                )}
                {volumenUniforme && (
                  <Badge variant="outline" className="font-normal">
                    {formatNumber(volumenes[0], { decimals: 2 })} m³
                  </Badge>
                )}
                {piezasUniformes && (
                  <Badge variant="outline" className="font-normal">
                    {formatNumber(piezas[0])} piezas
                  </Badge>
                )}
              </div>
            )}
            <DataTable
              data={lista}
              rowKey={(c) => c.id}
              density={TABLE_DENSITY.embebida}
              tableClassName="min-w-max w-full max-w-3xl text-body"
              columns={defineColumns<Contenedor>([
                { id: "numero", header: "Número", cell: ({ row }) => row.original.numero_contenedor || <span className="text-body-sm text-warning">Pendiente de captura</span> },
                { id: "tipo", header: "Tipo", cell: ({ row }) => row.original.tipo_contenedor
                  ? <Badge variant="secondary">{resolveTipoContenedorNombre(row.original.tipo_contenedor, tiposContenedor)}</Badge>
                  : <span className="text-muted-foreground">—</span> },
                ...(mostrarBLHouse ? [{ id: "bl", header: "BL House", accessorFn: (c: Contenedor) => c.bl_house || "—" }] : []),
                ...(mostrarPeso ? [{ id: "peso", header: "Peso (kg)", cell: ({ row }: { row: { original: Contenedor } }) => <CargaCell contenedor={row.original} campo="peso_kg" vacio="Sin capturar" />, meta: { className: "text-right", headerClassName: "text-right" } }] : []),
                ...(mostrarVolumen ? [{ id: "volumen", header: "Volumen (m³)", cell: ({ row }: { row: { original: Contenedor } }) => <CargaCell contenedor={row.original} campo="volumen_m3" vacio="—" decimals={2} />, meta: { className: "text-right", headerClassName: "text-right" } }] : []),
                ...(mostrarPiezas ? [{ id: "piezas", header: "Piezas", cell: ({ row }: { row: { original: Contenedor } }) => <CargaCell contenedor={row.original} campo="piezas" vacio="—" />, meta: { className: "text-right", headerClassName: "text-right" } }] : []),
              ])}
            />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
