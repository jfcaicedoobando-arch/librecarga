/**
 * Lista de leads capturados desde el diálogo "Probar demo" en la landing.
 * Sólo accesible a super_admin (RLS filtra a nivel BD).
 */
import { Users2, Copy, Inbox } from "lucide-react";
import { demoLeadsToCsv } from "@/features/admin/services/demoLeadsCsv";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatPhoneMx } from "@/lib/formatters/phone";
import { formatFechaHora } from "@/lib/formatters";

import { useDocumentTitle } from "@/hooks/shared";
import { useIsMobile } from "@/hooks/shared/useIsMobile";
import { useDemoLeads } from "@/features/admin/hooks";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { useState } from "react";
import { todayLocalISO } from "@/lib/date/today";
import { descargarBlob } from "@/lib/downloadBlob";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorState } from "@/components/shared/states/ErrorState";
import { Hint } from "@/components/shared/Hint";


import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { DetailTableHead } from "@/components/shared/DetailTable";
export default function AdminDemoLeads() {
  useDocumentTitle('Leads de la demo');
  const { data, isLoading, isError, refetch } = useDemoLeads();
  const rows = data ?? [];
  const [visibles, setVisibles] = useState(50);
  const isMobile = useIsMobile();

  const handleExport = () => {
    const csv = demoLeadsToCsv(rows);
    const bomCsv = csv.startsWith("\uFEFF") ? csv : `\uFEFF${csv}`;
    const blob = new Blob([bomCsv], { type: "text/csv;charset=utf-8" });
    descargarBlob(blob, `demo-leads-${todayLocalISO()}.csv`);
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notifySuccess(undefined, { title: "Copiado", description: text });
    } catch (error) {
      notifyError(undefined, {
        title: "No se pudo copiar", description: "Permite el acceso al portapapeles o copia el dato manualmente.",
        error, method: "ADMIN_DEMO_LEADS_COPIAR",
      });
    }
  };

  return (
    <PageContainer>
      <PageHeader
        icon={<Users2 className="h-6 w-6 text-accent" />}
        title="Leads de la demo"
        description={`${rows.length} contactos capturados desde la landing.`}
        actions={
          <Button variant="outline" onClick={handleExport} disabled={rows.length === 0}>
            Exportar CSV
          </Button>
        }
      />

      {isError ? (
        <ErrorState onRetry={() => void refetch()} />
      ) : isLoading ? (
        <EmptyStateInline loading message="Cargando…" />
      ) : rows.length === 0 ? (
        <Card>
          <CardContent className="py-4">
            <EmptyStateInline
              icon={Inbox}
              message="Aún no hay leads."
              hint="Cuando alguien pruebe la demo desde la landing aparecerá aquí."
            />
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {isMobile ? (
            <div className="space-y-2">
              {rows.slice(0, visibles).map((r) => (
                <Card key={r.id}>
                  <CardContent className="space-y-1 p-3 text-body-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{r.nombre}</span>
                      <span className="text-label text-muted-foreground tabular-nums">
                        {formatFechaHora(r.created_at, { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </div>
                    <p className="text-muted-foreground">{r.empresa}</p>
                    <p className="break-all">{r.email} · {formatPhoneMx(r.telefono_e164)}</p>
                    {r.utm_source ? <p className="text-label text-muted-foreground">{r.utm_source} · {r.utm_medium ?? "—"} · {r.utm_campaign ?? "—"}</p>
                      : r.referrer ? <p className="break-all text-label text-muted-foreground">ref: {r.referrer}</p> : <p className="text-label text-muted-foreground">directo</p>}
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : (
          <div className="rounded-md border overflow-x-auto">
            <Table className="w-full text-body">
              <TableHeader className="bg-muted/50 text-overline text-muted-foreground">
                <TableRow>
                  <DetailTableHead>Fecha</DetailTableHead>
                  <DetailTableHead>Nombre</DetailTableHead>
                  <DetailTableHead>Empresa</DetailTableHead>
                  <DetailTableHead>Contacto</DetailTableHead>
                  <DetailTableHead>Atribución</DetailTableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.slice(0, visibles).map((r) => (
                  <TableRow key={r.id} className="border-t hover:bg-muted/30">
                    <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">
                      {formatFechaHora(r.created_at, {
                        day: "2-digit",
                        month: "2-digit",
                        year: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </TableCell>
                    <TableCell className="font-medium">{r.nombre}</TableCell>
                    <TableCell>{r.empresa}</TableCell>
                    <TableCell>
                      <div className="flex flex-col gap-0.5 text-body-sm">
                        <Button
                          type="button"
                          variant="ghost"
                          aria-label={`Copiar email ${r.email}`}
                          className="h-auto justify-start gap-1 p-0 text-left font-normal hover:bg-transparent hover:text-accent"
                          onClick={() => copy(r.email)}
                        >
                          <Copy className="size-3" />
                          {r.email}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          aria-label={`Copiar teléfono ${formatPhoneMx(r.telefono_e164)}`}
                          className="h-auto justify-start gap-1 p-0 text-left font-normal hover:bg-transparent hover:text-accent"
                          onClick={() => copy(r.telefono_e164)}
                        >
                          <Copy className="size-3" />
                          {formatPhoneMx(r.telefono_e164)}
                        </Button>
                      </div>
                    </TableCell>
                    <TableCell className="text-body-sm text-muted-foreground">
                      {r.utm_source ? (
                        <span>
                          {r.utm_source} · {r.utm_medium ?? "—"} · {r.utm_campaign ?? "—"}
                        </span>
                      ) : r.referrer ? (
                        <Hint label={r.referrer}>
                          <span className="cursor-help">ref: {r.referrer.slice(0, 40)}</span>
                        </Hint>
                      ) : (
                        <span>directo</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          )}
          {visibles < rows.length && (
            <div className="flex justify-center">
              <Button variant="outline" onClick={() => setVisibles(n => n + 50)}>
                Cargar más contactos ({visibles} de {rows.length})
              </Button>
            </div>
          )}
        </div>
      )}
    </PageContainer>
  );
}
