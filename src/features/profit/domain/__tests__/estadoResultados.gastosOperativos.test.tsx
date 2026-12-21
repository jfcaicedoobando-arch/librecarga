import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { buildEstadoResultados } from "../estadoResultados";
import { costosDeProveedorFacturas, type CostosBucket } from "../../services/estadoResultadosBuckets";
import { EstadoResultadosTable } from "../../components/EstadoResultadosTable";
import { mapProveedorFacturaRows } from "@/lib/mappers/estadoResultadosRows";

describe("EERR Gastos Operativos separation", () => {
  it("separates Administración / GastoOperativo out of TOTAL COSTOS into Gastos Operativos", () => {
    const pfacts = mapProveedorFacturaRows([
      {
        id: "pf-log",
        embarque_id: "e1",
        subtotal: 400,
        moneda: "MXN",
        fecha_emision: "2026-10-05",
        tipo_cambio_usd: null,
        proveedores: { categoria: "Logistico" },
        presupuesto_categorias: { nombre: "Flete marítimo", tipo_contable: "COGS" },
      },
      {
        id: "pf-adm",
        embarque_id: null,
        subtotal: 150,
        moneda: "MXN",
        fecha_emision: "2026-10-06",
        tipo_cambio_usd: null,
        proveedores: { categoria: "GastoOperativo" },
        presupuesto_categorias: { nombre: "Administración", tipo_contable: "Administracion" },
      },
    ]);

    const costos: CostosBucket = { embarques: [], costos: [], gastosOperativos: [] };
    const embarque = { id: "e1", modo: "Marítimo", tipo_cambio_usd: null, tipo_cambio_eur: null };
    costosDeProveedorFacturas(pfacts, new Map([[embarque.id, embarque]]), costos, () => ({ usd: 20, eur: 22 }));

    const res = buildEstadoResultados(
      [{ id: "v1", modo: "Marítimo", tipo_cambio_usd: null, tipo_cambio_eur: null }, ...costos.embarques],
      [{ embarque_id: "v1", descripcion: "Facturación", total: 1000, moneda: "MXN" }],
      costos.costos,
      costos.gastosOperativos,
    );

    expect(res.totalIngresos.total).toBe(1000);
    expect(res.totalCostos.total).toBe(400);
    expect(res.utilidad.total).toBe(600);
    expect(res.totalGastosOperativos?.total).toBe(150);
    expect(res.utilidadOperativa?.total).toBe(450);

    render(<EstadoResultadosTable data={res} />);
    expect(screen.getAllByText("UTILIDAD BRUTA").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("TOTAL GASTOS OPERATIVOS")).toHaveLength(2);
    expect(screen.getAllByText("UTILIDAD OPERATIVA")).toHaveLength(2);
  });
});
