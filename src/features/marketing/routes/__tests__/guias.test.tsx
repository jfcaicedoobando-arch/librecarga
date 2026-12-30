import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it } from "vitest";
import GuiaCartaPorte from "../GuiaCartaPorte";
import GuiaPuertosMexico from "../GuiaPuertosMexico";
import GuiaIncoterms2020 from "../GuiaIncoterms2020";

it.each([
  ["guia-carta-porte-3", GuiaCartaPorte, "Guía Carta Porte 3.0", "Ver la plataforma", "/"],
  ["guia-puertos-mexico", GuiaPuertosMexico, "Principales puertos", "Ver la plataforma", "/"],
  ["guia-incoterms-2020", GuiaIncoterms2020, "Guía Incoterms 2020", "Ver Guía Carta Porte 3.0", "/recursos/guia-carta-porte-3"],
] as const)("%s conserva metadatos, índice y enlace final", (slug, Guia, titulo, accion, destino) => {
  render(<MemoryRouter><Guia /></MemoryRouter>);
  const url = "https://librecarga.com/recursos/" + slug;
  expect(document.title).toContain(titulo);
  expect(document.head.querySelector('link[rel="canonical"]')).toHaveAttribute("href", url);
  expect(document.head.querySelector('meta[property="og:url"]')).toHaveAttribute("content", url);
  expect(document.head.querySelector('meta[property="og:type"]')).toHaveAttribute("content", "article");
  const json = document.head.querySelector("script[data-seo-jsonld]")?.textContent;
  expect(JSON.parse(json ?? "[]")).toMatchObject([
    { "@type": "FAQPage" }, { "@type": "Article" }, { "@type": "BreadcrumbList" },
  ]);
  const indice = document.querySelectorAll<HTMLAnchorElement>('section[aria-labelledby="indice"] a');
  expect(indice.length > 0).toBe(Guia !== GuiaIncoterms2020);
  for (const enlace of indice) expect(document.getElementById(enlace.hash.slice(1))).toBeInTheDocument();
  expect(screen.getByRole("link", { name: accion })).toHaveAttribute("href", destino);
});
