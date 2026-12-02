import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { Seo } from "../Seo";

describe("Seo", () => {
  afterEach(() => {
    cleanup();
    document.title = "";
  });

  it("actualiza document.title y lo restaura al desmontar si nadie lo sobrescribió", () => {
    document.title = "Libre Carga";
    const { unmount } = render(<Seo title="Iniciar sesión · Libre Carga" />);
    expect(document.title).toBe("Iniciar sesión · Libre Carga");
    unmount();
    expect(document.title).toBe("Libre Carga");
  });

  it("no sobrescribe el título de la ruta entrante al desmontar tarde", () => {
    document.title = "Libre Carga";
    const { unmount } = render(<Seo title="Iniciar sesión · Libre Carga" />);
    document.title = "Inicio · Libre Carga";
    unmount();
    expect(document.title).toBe("Inicio · Libre Carga");
  });
});
