import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Tabs, TabsTrigger } from "@/components/ui/tabs";
import { ScrollableTabsList } from "../ScrollableTabsList";
import { Select, SelectTrigger, SelectValue } from "@/components/ui/select";

describe("ScrollableTabsList y SelectTrigger (Ola 5)", () => {
  it("ScrollableTabsList oculta overflow vertical para evitar artefactos de borde en Catálogos", () => {
    render(
      <Tabs value="puertos">
        <ScrollableTabsList activeValue="puertos" aria-label="Catálogos">
          <TabsTrigger value="puertos">Puertos</TabsTrigger>
        </ScrollableTabsList>
      </Tabs>,
    );
    const list = screen.getByRole("tablist", { name: "Catálogos" });
    expect(list).toHaveClass("h-auto", "overflow-x-auto", "overflow-y-hidden");
  });

  it("SelectTrigger alinea el texto a la izquierda sin relleno izquierdo extra", () => {
    render(
      <Select value="c1">
        <SelectTrigger aria-label="Cliente *">
          <SelectValue placeholder="Seleccionar cliente" />
        </SelectTrigger>
      </Select>,
    );
    const trigger = screen.getByRole("combobox", { name: "Cliente *" });
    expect(trigger).toHaveClass("text-left", "gap-2");
  });
});
