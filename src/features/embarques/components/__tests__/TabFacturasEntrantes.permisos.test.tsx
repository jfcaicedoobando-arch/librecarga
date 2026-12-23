import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TabFacturasEntrantes } from "@/features/embarques/components/TabFacturasEntrantes";
import type { FacturaEntranteRow } from "@/features/cxp/services";
import type { AppRole } from "@/types/appRole";
import { resolveEffectiveRole } from "@/lib/auth/effectiveRole";

/**
 * v13.489.0 — Segregación de funciones en el buzón del embarque: operaciones
 * entrega los PDF/XML del agente; contabilidad sólo consulta y captura después
 * la factura en CxP. Espejo de la política RLS de INSERT en
 * `embarque_facturas_entrantes`.
 */
const sesion: { role: AppRole; orgRole: AppRole | null } = { role: "admin", orgRole: "contador" };
const organizacion = { organizationId: "org-1", orgListo: true };
const retirar = vi.fn();
const reactivar = vi.fn();
const consultaBuzon = {
  data: [] as FacturaEntranteRow[] | undefined,
  isLoading: false,
  isError: false,
  isFetching: false,
  refetch: vi.fn(),
};

vi.mock("@/hooks/shared/useOrgFilter", () => ({
  useOrgFilter: () => organizacion,
}));
vi.mock("@/lib/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u1" }, ...sesion, effectiveRole: resolveEffectiveRole(sesion.role, sesion.orgRole) }),
}));
vi.mock("@/features/cxp/hooks/useFacturasEntrantes", () => ({
  useFacturasEntrantes: () => consultaBuzon,
  useEliminarFacturaEntrante: () => ({ mutateAsync: retirar, isPending: false }),
  useAdjuntarXmlFacturaEntrante: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSubirFacturaEntrante: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useReactivarFacturaEntrante: () => ({ mutateAsync: reactivar, isPending: false }),
}));

function documento(patch: Partial<FacturaEntranteRow> = {}): FacturaEntranteRow {
  return {
    id: "doc", embarque_id: "e1", organization_id: "org-1", subido_por: "u1", estado: "por_capturar",
    nombre_archivo: "doc.pdf", archivo_path: "org-1/doc.pdf", archivo_hash: "hash", xml_path: null,
    xml_nombre: null, uuid_fiscal: null, rfc_emisor: null, folio_serie: null, fecha_emision: null, nota: null,
    proveedor_id: null, proveedor_factura_id: null, folio_detectado: null, total_detectado: null,
    subtotal_detectado: null, moneda_detectada: null, monto_declarado: null, moneda_declarada: null,
    sin_costo_capturado: null, rechazo_motivo: null, capturado_por: null, created_at: "2026-12-23T01:00:00Z",
    ...patch,
  };
}

// El diálogo de subida consulta costos del proveedor vía react-query.
const renderTab = (cerrado = false) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tab = () => (
    <QueryClientProvider client={qc}>
      <MemoryRouter><TabFacturasEntrantes embarqueId="e1" canEdit cerrado={cerrado} /></MemoryRouter>
    </QueryClientProvider>
  );
  const vista = render(tab());
  return () => vista.rerender(tab());
};

beforeEach(() => {
  sesion.role = "admin";
  sesion.orgRole = "contador";
  organizacion.orgListo = true;
  retirar.mockReset().mockResolvedValue(undefined);
  reactivar.mockReset().mockResolvedValue(undefined);
  consultaBuzon.data = [];
  consultaBuzon.isError = false;
  consultaBuzon.refetch.mockClear();
});

describe("<TabFacturasEntrantes /> permisos de subida", () => {
  it("operaciones ve el botón de subir factura", () => {
    sesion.orgRole = "operador";
    renderTab();
    expect(screen.getByRole("button", { name: /subir factura/i })).toBeInTheDocument();
  });

  it("un rol contable no ve el botón y recibe la explicación", () => {
    renderTab();
    expect(screen.queryByRole("button", { name: /subir factura/i })).not.toBeInTheDocument();
    expect(screen.getByText(/la entrega de archivos la hace operaciones/i)).toBeInTheDocument();
  });

  it("embarque cerrado: operaciones no ve el botón y se le pide reabrir", () => {
    sesion.orgRole = "operador";
    renderTab(true);
    expect(screen.queryByRole("button", { name: /subir factura/i })).not.toBeInTheDocument();
    expect(screen.getByText(/embarque cerrado\. pide a un administrador/i)).toBeInTheDocument();
  });
});

const boton = (name: string) => screen.queryByRole("button", { name });
function sinGestion() {
  expect(boton("Corregir datos")).not.toBeInTheDocument();
  expect(boton("Retirar del buzón")).not.toBeInTheDocument();
  expect(boton("Devolver a por capturar")).not.toBeInTheDocument();
}

describe("AC · gestión del buzón según membresía, estado y vínculo", () => {
  it.each(["coordinador_logistico", "gerente_operaciones"] as const)(
    "%s conserva carga, lectura y adjuntar XML aunque no puede gestionar ni sus propios documentos", (rol) => {
      sesion.orgRole = rol;
      consultaBuzon.data = [documento(), documento({ id: "otro", estado: "rechazada", xml_path: "org-1/doc.xml" })];
      renderTab();
      expect(boton("Subir factura")).toBeInTheDocument();
      expect(boton("Adjuntar XML")).toBeInTheDocument();
      expect(boton("XML")).toBeInTheDocument();
      expect(screen.getAllByRole("button", { name: "Ver PDF" })).toHaveLength(2);
      sinGestion();
    },
  );

  it.each(["operador", "contador", "auxiliar_contable"] as const)(
    "%s solo retira pendientes propios y puede devolver o retirar rechazados ajenos", async (rol) => {
      sesion.orgRole = rol;
      consultaBuzon.data = [documento({ subido_por: "otro" })];
      const refrescar = renderTab();
      expect(boton("Retirar del buzón")).not.toBeInTheDocument();
      expect(Boolean(boton("Corregir datos"))).toBe(rol === "operador");
      expect(Boolean(boton("Subir factura"))).toBe(rol === "operador");
      expect(boton("Adjuntar XML")).toBeInTheDocument();
      consultaBuzon.data = [documento()];
      refrescar();
      expect(boton("Retirar del buzón")).toBeInTheDocument();
      consultaBuzon.data = [documento({ subido_por: "otro", estado: "rechazada" })];
      refrescar();
      expect(boton("Retirar del buzón")).toBeInTheDocument();
      expect(boton("Corregir datos")).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Devolver a por capturar" }));
      fireEvent.click(screen.getByRole("button", { name: "Devolver" }));
      await waitFor(() => expect(boton("Devolver")).not.toBeInTheDocument());
      expect(reactivar).toHaveBeenCalledWith({ id: "doc", nombre: "doc.pdf" });
    },
  );

  it.each(["admin_org", "admin", "super_admin"] as const)("%s puede corregir y retirar pendientes ajenos", async (rol) => {
    sesion.role = rol === "super_admin" ? rol : "viewer";
    sesion.orgRole = rol === "super_admin" ? null : rol;
    consultaBuzon.data = [documento({ subido_por: "otro" })];
    renderTab();
    expect(boton("Corregir datos")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retirar del buzón" }));
    fireEvent.click(screen.getByRole("button", { name: "Retirar" }));
    await waitFor(() => expect(boton("Retirar")).not.toBeInTheDocument());
    expect(retirar).toHaveBeenCalledWith({ id: "doc", organization_id: "org-1", archivo_path: "org-1/doc.pdf", xml_path: null });
  });

  it("permite cancelar la corrección y cierra el diálogo si se pierde el permiso", async () => {
    sesion.orgRole = "operador";
    consultaBuzon.data = [documento()];
    const refrescar = renderTab();
    const abrir = () => fireEvent.click(screen.getByRole("button", { name: "Corregir datos" }));
    abrir();
    expect(screen.getByRole("dialog")).toHaveTextContent("doc.pdf");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    abrir();
    expect(boton("Guardar cambios")).toBeInTheDocument();
    sesion.orgRole = "coordinador_logistico";
    refrescar();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    sinGestion();
    expect(boton("Subir factura")).toBeInTheDocument();
  });

  it("descarta la confirmación si la factura queda vinculada y respeta capturadas y rechazadas", () => {
    sesion.orgRole = "admin";
    consultaBuzon.data = [documento()];
    const refrescar = renderTab();
    fireEvent.click(screen.getByRole("button", { name: "Retirar del buzón" }));
    expect(boton("Retirar")).toBeInTheDocument();
    consultaBuzon.data = [documento({ proveedor_factura_id: "f1" })];
    refrescar();
    expect(boton("Retirar")).not.toBeInTheDocument();
    expect(boton("Retirar del buzón")).not.toBeInTheDocument();
    expect(retirar).not.toHaveBeenCalled();
    consultaBuzon.data = [documento({ estado: "capturada" }), documento({ id: "otro", estado: "rechazada", proveedor_factura_id: "f1" })];
    refrescar();
    sinGestion();
  });

  it.each([null, "tesorero", "vendedor", "ejecutivo_pricing"] as const)("no hereda admin global con membresía %s", (rol) => {
    sesion.orgRole = rol;
    consultaBuzon.data = [documento(), documento({ id: "otro", estado: "rechazada" })];
    renderTab();
    sinGestion();
  });

  it("bloquea la gestión durante la carga de la organización o con documentos de otro contexto", () => {
    sesion.orgRole = "admin";
    organizacion.orgListo = false;
    consultaBuzon.data = [documento()];
    const refrescar = renderTab();
    sinGestion();
    organizacion.orgListo = true;
    consultaBuzon.data = [documento({ organization_id: "org-2" }), documento({ id: "otro", embarque_id: "e2" })];
    refrescar();
    sinGestion();
    consultaBuzon.data = [documento()];
    refrescar();
    expect(boton("Corregir datos")).toBeInTheDocument();
    expect(boton("Retirar del buzón")).toBeInTheDocument();
  });

  it("un embarque cerrado conserva la consulta de archivos", () => {
    sesion.orgRole = "admin";
    consultaBuzon.data = [documento(), documento({ id: "otro", estado: "rechazada" })];
    renderTab(true);
    sinGestion();
    expect(boton("Adjuntar XML")).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Ver PDF" })).toHaveLength(2);
  });
});

describe("<TabFacturasEntrantes /> consulta del buzón", () => {
  it("el error permite reintentar y omite el vacío y los contadores desconocidos", () => {
    consultaBuzon.data = undefined;
    consultaBuzon.isError = true;
    renderTab();
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudo cargar el buzón de facturas");
    expect(screen.queryByText(/Aún no hay facturas de proveedor/)).not.toBeInTheDocument();
    expect(screen.queryByText("0 por capturar")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(consultaBuzon.refetch).toHaveBeenCalledOnce();
  });

  it("una consulta vacía muestra el buzón vacío y sus contadores", () => {
    renderTab();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText(/Aún no hay facturas de proveedor/)).toBeInTheDocument();
    expect(screen.getByText("0 por capturar")).toBeInTheDocument();
  });
});
