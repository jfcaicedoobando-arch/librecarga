import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DataTable } from "@/components/shared/DataTable";
import type { useEditarProveedorController } from "@/features/proveedor/hooks";
import type { ContactoProveedor } from "@/features/proveedor/domain/contactosProveedor";
import EditarProveedorContactoFields from "../EditarProveedorContactoFields";
import { ContactoFields, type Controller as NuevoController } from "../NuevoProveedorStep1Fields";
import { proveedorContactosColumns } from "../proveedorContactosColumns";

describe("Ronda 7 — Proveedor cobertura UI", () => {
  it("EditarProveedorContactoFields configura contacto y teléfono y propaga cambios", () => {
    const setField = vi.fn();
    const markTouched = vi.fn();
    const c = {
      form: { contacto: "", email: "", telefono: "", moneda_preferida: "MXN", dias_credito: 0 },
      setField,
      fieldErrorMessage: () => null,
      markTouched,
    } as unknown as ReturnType<typeof useEditarProveedorController>;

    render(<EditarProveedorContactoFields c={c} />);
    const contacto = screen.getByLabelText("Contacto");
    const telefono = screen.getByLabelText("Teléfono");
    expect(contacto).toHaveAttribute("name", "contacto");
    expect(contacto).toHaveAttribute("autocomplete", "off");
    expect(telefono).toHaveAttribute("name", "telefono");
    expect(telefono).toHaveAttribute("autocomplete", "tel");
    fireEvent.change(contacto, { target: { value: "Ana" } });
    fireEvent.change(telefono, { target: { value: "5512345678" } });
    expect(setField).toHaveBeenCalledWith("contacto", "Ana");
    expect(setField).toHaveBeenCalledWith("telefono", "5512345678");
  });

  it("NuevoProveedorStep1Fields ContactoFields configura contacto, email y teléfono", () => {
    const setField = vi.fn();
    const c = {
      form: { contacto: "", email: "", telefono: "", moneda_preferida: "MXN", dias_credito: 0 },
      isGasto: false,
      setField,
    } as unknown as NuevoController;

    render(<ContactoFields c={c} />);
    const contacto = screen.getByLabelText("Contacto");
    const email = screen.getByLabelText("Email");
    const telefono = screen.getByLabelText("Teléfono");
    expect(contacto).toHaveAttribute("name", "contacto");
    expect(email).toHaveAttribute("autocomplete", "email");
    expect(email).toHaveAttribute("spellcheck", "false");
    expect(telefono).toHaveAttribute("autocomplete", "tel");
    fireEvent.change(contacto, { target: { value: "Luis" } });
    fireEvent.change(email, { target: { value: "luis@prov.mx" } });
    fireEvent.change(telefono, { target: { value: "5598765432" } });
    expect(setField).toHaveBeenCalledWith("contacto", "Luis");
    expect(setField).toHaveBeenCalledWith("email", "luis@prov.mx");
    expect(setField).toHaveBeenCalledWith("telefono", "5598765432");
  });

  it("proveedorContactosColumns aplica font-mono solo cuando hay correo", () => {
    const rows: ContactoProveedor[] = [
      {
        id: "c1", proveedor_id: "p1", nombre: "Con Correo", puesto: "Ops", area: "Comercial",
        email: "ops@prov.mx", telefono: "5500001111", extension: "", es_principal: false,
        notas: null, created_at: "2026-12-01T00:00:00Z",
      },
      {
        id: "c2", proveedor_id: "p1", nombre: "Sin Correo", puesto: "", area: "",
        email: "", telefono: "", extension: "", es_principal: false,
        notas: null, created_at: "2026-12-01T00:00:00Z",
      },
    ];
    render(<DataTable columns={proveedorContactosColumns({})} data={rows} rowKey={(r) => r.id} />);
    expect(screen.getByText("ops@prov.mx")).toHaveClass("font-mono");
  });
});
