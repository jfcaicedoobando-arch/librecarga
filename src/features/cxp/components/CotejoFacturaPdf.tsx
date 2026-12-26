import { SectionHeading } from "@/components/shared/SectionHeading";
import type { PendingCfdi } from "../hooks/useNuevaFacturaProveedorForm.helpers";
import type { FacturaFormValues } from "../types";
import { roundMoney } from "@/lib/financial/financialUtils";

interface Props {
  pending: PendingCfdi;
  values: FacturaFormValues;
  total: number;
}

const normalizar = (nombre: string) => nombre.trim().replace(/\s+/g, " ").toUpperCase();

/** La lectura es orientativa. Ni un alias ni una sugerencia de moneda acreditan el dato. */
export function CotejoFacturaPdf({ pending, values, total }: Props) {
  const doc = pending.lecturaPdf;
  if (pending.origen !== "pdf_ia" || !doc) return null;
  const proveedor = pending.nombreEmisorDetectado?.trim() || "";
  const mismoProveedor = doc.proveedorId === values.provId &&
    normalizar(proveedor) === normalizar(values.provNombre);
  const campos = [
    { campo: "Proveedor", dato: proveedor, coincide: mismoProveedor,
      aviso: !pending.rfcEmisor.trim() ? "Sin identificación fiscal en el PDF." :
        !doc.proveedorId ? "La identificación fiscal no coincidió con el catálogo." : "" },
    { campo: "Folio", dato: doc.folio, coincide: doc.folio === values.folio.trim() },
    { campo: "Fecha", dato: doc.fecha, coincide: doc.fecha === values.emision },
    { campo: "Moneda", dato: doc.moneda, coincide: doc.moneda === values.moneda },
    { campo: "Total", dato: doc.total === null ? "" : roundMoney(doc.total).toFixed(2), coincide: doc.total !== null &&
      roundMoney(doc.total) === roundMoney(total) },
  ];
  const revisar = campos.filter(item => !item.dato || !item.coincide || item.aviso);
  return (
    <section className="space-y-2 rounded-md border p-4 text-body-sm" role="status">
      <SectionHeading as="h3" variant="subsection">
        {revisar.length ? "Revisa las diferencias con el PDF" : "Lectura del PDF"}
      </SectionHeading>
      {revisar.length > 0 && (
        <ul className="list-disc space-y-1 pl-5">
          {revisar.map(({ campo, dato, coincide, aviso }) => (
            <li key={campo} className="break-words">
              <strong>{campo}.</strong>{" "}
              {!dato ? "Sin lectura fiable." : !coincide ? <>El lector sugirió «{dato}».</> : null}{" "}
              {aviso}
            </li>
          ))}
        </ul>
      )}
      <p>Compara el proveedor, el folio, la fecha, la moneda y el total con el original antes de guardar.</p>
    </section>
  );
}
