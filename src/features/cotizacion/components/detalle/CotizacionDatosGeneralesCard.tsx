import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Hint } from "@/components/shared/Hint";
import { formatDate, formatCurrency, nombreDesdeEmail } from "@/lib/formatters";
import { pluralizar } from "@/lib/format/pluralizar";

interface Cotizacion {
  modo: string;
  tipo: string;
  incoterm: string;
  origen?: string | null;
  destino?: string | null;
  vigencia_dias: number;
  fecha_vigencia?: string | null;
  operador?: string | null;
  vendedor_email?: string | null;
  tiempo_transito_dias?: number | null;
  tipo_embarque?: string | null;
  dias_libres_destino: number;
  dias_almacenaje: number;
  carta_garantia?: boolean | null;
  frecuencia?: string | null;
  ruta_texto?: string | null;
  validez_propuesta?: string | null;
  tipo_movimiento?: string | null;
  seguro?: boolean | null;
  valor_seguro_usd?: number | string | null;
  almacenaje_tarifa_id?: string | null;
  almacenaje_fecha_ingreso?: string | null;
  almacenaje_fecha_salida?: string | null;
  almacenaje_cantidad?: number | null;
}

interface Row {
  label: string;
  value: string;
  title?: string;
  colSpan2?: boolean;
}

function esCampoRuta(label: string) {
  return label === "Origen" || label === "Destino";
}

function baseRows(c: Cotizacion): Row[] {
  return [
    { label: "Modo", value: c.modo, title: c.modo },
    { label: "Tipo", value: c.tipo, title: c.tipo },
    { label: "Incoterm", value: c.incoterm, title: c.incoterm },
    { label: "Origen", value: c.origen || "-", title: c.origen || "" },
    { label: "Destino", value: c.destino || "-", title: c.destino || "" },
    // UIA-14: sin fecha no se imprime el paréntesis vacío ("7 días (-)" lucía roto).
    {
      label: "Vigencia",
      value: c.fecha_vigencia
        ? `${pluralizar(c.vigencia_dias, "día")} (hasta ${formatDate(c.fecha_vigencia)})`
        : pluralizar(c.vigencia_dias, "día"),
    },

    { label: "Operador", value: c.operador ? nombreDesdeEmail(c.operador) : "-", title: c.operador || "" },
    { label: "Comercial", value: c.vendedor_email ? nombreDesdeEmail(c.vendedor_email) : "-", title: c.vendedor_email || "" },
  ];
}

function maritimeRows(c: Cotizacion): Row[] {
  if (c.modo !== "Marítimo") return [];
  const rows: Row[] = [];
  const isFCL = c.tipo_embarque === "FCL";
  const isLCL = c.tipo_embarque === "LCL";
  if (isFCL && c.dias_libres_destino > 0) rows.push({ label: "Días libres en destino", value: pluralizar(c.dias_libres_destino, "día") });
  if (isFCL) rows.push({ label: "Carta garantía", value: c.carta_garantia ? "Sí" : "No" });
  if (isLCL && c.dias_almacenaje > 0) rows.push({ label: "Días libres de almacenaje", value: pluralizar(c.dias_almacenaje, "día") });
  return rows;
}

function optionalRows(c: Cotizacion): Row[] {
  const rows: Row[] = [];
  if (c.tiempo_transito_dias != null) rows.push({ label: "Tiempo de tránsito", value: pluralizar(c.tiempo_transito_dias, "día") });
  if (c.frecuencia) rows.push({ label: "Frecuencia", value: c.frecuencia });
  if (c.ruta_texto) rows.push({ label: "Ruta", value: c.ruta_texto, title: c.ruta_texto, colSpan2: true });
  // Ola 18: la validez propuesta ES la vigencia. Sólo se muestra aparte si por
  // datos históricos difiere, para no imprimir dos fechas contradictorias.
  if (c.validez_propuesta && c.validez_propuesta !== c.fecha_vigencia)
    rows.push({ label: "Validez propuesta", value: formatDate(c.validez_propuesta) });

  if (c.tipo_movimiento) rows.push({ label: "Tipo de movimiento", value: c.tipo_movimiento });
  return rows;
}

function seguroRow(c: Cotizacion): Row {
  return { label: "Seguro", value: c.seguro ? `Sí — ${formatCurrency(Number(c.valor_seguro_usd || 0), "USD")}` : "No" };
}

function almacenajeRows(c: Cotizacion): Row[] {
  if (!c.almacenaje_tarifa_id) return [];
  return [
    { label: "Ingreso al almacén", value: c.almacenaje_fecha_ingreso ? formatDate(c.almacenaje_fecha_ingreso) : "-" },
    { label: "Salida estimada del almacén", value: c.almacenaje_fecha_salida ? formatDate(c.almacenaje_fecha_salida) : "-" },
    { label: "Unidades en almacenaje", value: String(c.almacenaje_cantidad ?? "-") },
  ];
}

function buildRows(c: Cotizacion): Row[] {
  return [...baseRows(c), ...optionalRows(c), ...maritimeRows(c), ...almacenajeRows(c), seguroRow(c)];
}

interface Props {
  cotizacion: Cotizacion;
}

export function CotizacionDatosGeneralesCard({ cotizacion }: Props) {
  const rows = buildRows(cotizacion);
  return (
    <Card>
      <CardHeader><CardTitle>Datos Generales</CardTitle></CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-body [&>div]:min-w-0">
          {rows.map((r) => (
            <div key={r.label} className={r.colSpan2 ? "col-span-2" : undefined}>
              <span className="text-muted-foreground">{r.label}</span>
              <Hint label={r.title}>
                <p className={esCampoRuta(r.label) ? "font-medium line-clamp-2 break-words" : "font-medium truncate"}>
                  {r.value}
                </p>
              </Hint>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
