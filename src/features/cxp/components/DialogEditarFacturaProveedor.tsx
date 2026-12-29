/**
 * Editor de factura de proveedor existente.
 * v13.303.98 · Design language "Card grid estructurada":
 *   - Chip-folio inline en el título.
 *   - KPI grid superior (Total emph, Subtotal, IVA, Ret) reemplaza headerAside.
 *   - Banners de pagos/re-aprobación unificados con banda de contexto.
 */
import { AlertTriangle, ShieldAlert, FileSpreadsheet } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { formatCurrency } from "@/lib/formatters";
import { usePresupuestoCategorias } from "@/features/presupuesto/hooks";
import { useEditarFacturaProveedorForm } from "@/features/cxp/hooks";
import type { FacturaCxP } from "@/features/cxp/services";
import { FacturaProveedorFormFields } from "./FacturaProveedorFormFields";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";

interface Props {
  factura: FacturaCxP | null;
  liquidadaPorAjuste?: boolean;
  onOpenChange: (o: boolean) => void;
}

function BannerContexto({
  tone, icon: Icon, children,
}: {
  tone: "warn" | "primary";
  icon: typeof AlertTriangle;
  children: React.ReactNode;
}) {
  return (
    <Alert variant={tone === "warn" ? "warning" : "info"} role="status" className="py-2.5">
      <Icon className="size-4" aria-hidden />
      <AlertDescription className="text-body-sm">{children}</AlertDescription>
    </Alert>
  );
}

interface EditorBodyProps {
  factura: FacturaCxP;
  liquidadaPorAjuste?: boolean;
  ctl: ReturnType<typeof useEditarFacturaProveedorForm>;
  categorias: { id: string; nombre: string }[];
}

function EditorBody({ factura, ctl, categorias, liquidadaPorAjuste }: EditorBodyProps) {
  const v = ctl.values;
  if (!v) return null;
  const aviso = factura.estado_aprobacion === "aprobada" && ctl.hayCambios;
  const moneda = v.moneda ?? factura.moneda;
  const sub = Number(v.subtotal) || 0;
  const iva = Number(v.iva) || 0;
  const ret = Number(v.retenciones) || 0;
  return (
    <>
      <div className="flex items-center gap-3 flex-wrap -mt-1">
        <span className="px-2 py-0.5 rounded bg-muted text-muted-foreground text-overline font-mono font-semibold border">
          {factura.folio_interno}
        </span>
        <span className="text-body-sm text-muted-foreground truncate">
          Folio prov. <span className="font-mono">{factura.folio_proveedor}</span> · {factura.proveedor_nombre}
        </span>
      </div>

      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 border-b pb-3">
        <div>
          <dt className="text-overline text-muted-foreground">Subtotal</dt>
          <dd className="text-body font-semibold tabular-nums">{formatCurrency(sub, moneda)}</dd>
        </div>
        <div>
          <dt className="text-overline text-muted-foreground">IVA</dt>
          <dd className="text-body font-semibold tabular-nums">{formatCurrency(iva, moneda)}</dd>
        </div>
        <div>
          <dt className="text-overline text-muted-foreground">Retenciones</dt>
          <dd className="text-body font-semibold tabular-nums">{formatCurrency(ret, moneda)}</dd>
        </div>
        <div>
          <dt className="text-overline text-muted-foreground">Total</dt>
          <dd className="text-body font-semibold tabular-nums text-primary">{formatCurrency(ctl.total, moneda)}</dd>
        </div>
      </dl>

      {factura.pagado > 0 && (
        <BannerContexto tone="warn" icon={AlertTriangle}>
          {liquidadaPorAjuste ? "Ajuste histórico sin salida bancaria" : "Importe aplicado"}
          {" "}<strong>{formatCurrency(factura.pagado, factura.moneda)}</strong>.
          El nuevo total debe cubrir este importe. La moneda no puede cambiar mientras existan aplicaciones vigentes.
        </BannerContexto>
      )}
      {aviso && (
        <BannerContexto tone="primary" icon={ShieldAlert}>
          Si cambias folio, fecha de emisión, moneda, tipo de cambio o algún importe, la factura volverá a estado <strong>Por aprobar</strong>.
        </BannerContexto>
      )}

      <FacturaProveedorFormFields
        values={v}
        onChange={ctl.handleChange}
        onProveedor={ctl.handleProveedor}
        categorias={categorias}
        total={ctl.total}
        errors={ctl.errors}
        proveedorReadOnly
        proveedorNombre={factura.proveedor_nombre}
        tcOrigen={ctl.tcOrigen}
        tcFechaAplicada={ctl.tcFechaAplicada}
        onObtenerDof={ctl.obtenerDofManual}
        dofLoading={ctl.dofLoading}
      />
    </>
  );
}

export function DialogEditarFacturaProveedor({ factura, onOpenChange, liquidadaPorAjuste }: Props) {
  const open = !!factura;
  const cats = usePresupuestoCategorias(true);
  const ctl = useEditarFacturaProveedorForm({
    factura,
    onDone: () => onOpenChange(false),
  });

  const footer = (
    <>
      {/* v13.821.7 — Cancelar pasa por el cierre guardado del shell: con
          cambios sin guardar pide confirmación en vez de descartar directo. */}
      <FormDialogCancelarBoton onCancelar={() => onOpenChange(false)} disabled={ctl.isPending} />
      <Button onClick={ctl.submit} disabled={!ctl.hayCambios || !ctl.values} loading={ctl.isPending}>
        {ctl.isPending ? "Guardando…" : "Guardar cambios"}
      </Button>
    </>
  );

  return (
    <FormDialogShell
      open={open}
      onOpenChange={(o) => { if (!o) onOpenChange(false); }}
      icon={FileSpreadsheet}
      title="Editar factura de proveedor"
      description="Corrige folio, fechas o importes. El proveedor y el CFDI fiscal no se pueden cambiar."
      size="xl"
      footer={footer}
      // YG-04: con cambios sin guardar, cerrar pide confirmación.
      isDirty={ctl.hayCambios}
      busy={ctl.isPending}
    >
      {ctl.isLoadingRow && (
        <div className="flex items-center justify-center py-12 text-body text-muted-foreground">
          <EmptyStateInline loading message="Cargando factura…" />
        </div>
      )}

      {ctl.isErrorRow && (
        <Alert variant="destructive" className="py-2.5">
          <AlertTriangle className="size-4" aria-hidden />
          <AlertDescription>No se pudo cargar la factura. Cierra y vuelve a abrir el diálogo.</AlertDescription>
        </Alert>
      )}

      {!ctl.isLoadingRow && factura && (
        <EditorBody factura={factura} ctl={ctl} categorias={cats.data ?? []} liquidadaPorAjuste={liquidadaPorAjuste} />
      )}
    </FormDialogShell>
  );
}
