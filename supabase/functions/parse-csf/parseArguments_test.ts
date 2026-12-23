// @ts-nocheck — Deno runtime.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { MAX_CSF_ARGUMENTS_CHARS, parseCsfArguments } from "./parseArguments.ts";

Deno.test("parseCsfArguments normaliza campos válidos y elimina llaves extra", () => {
  const raw = JSON.stringify({
    nombre: "  ACME   LOGISTICA \n S.A. DE C.V.  ",
    rfc: " acl-010101-aa1 ",
    cp: "C.P. 06600",
    direccion: " Av. Paseo de la Reforma   222 ",
    ciudad: "  Cuauhtémoc ",
    estado: " Ciudad de México ",
    regimen_fiscal: "601 - General de Ley Personas Morales",
    extra_no_permitido: "descartar",
  });

  assertEquals(parseCsfArguments(raw), {
    nombre: "ACME LOGISTICA S.A. DE C.V.",
    rfc: "ACL010101AA1",
    cp: "06600",
    direccion: "Av. Paseo de la Reforma 222",
    ciudad: "Cuauhtémoc",
    estado: "Ciudad de México",
    regimen_fiscal: "601",
  });
});

Deno.test("parseCsfArguments acepta campos nulos individuales y recorta longitudes", () => {
  const raw = JSON.stringify({
    nombre: "A".repeat(400),
    rfc: "XAXX010101000",
    cp: "",
    direccion: "D".repeat(600),
    ciudad: "C".repeat(200),
    estado: null,
    regimen_fiscal: "sin clave",
  });

  const parsed = parseCsfArguments(raw);
  assertEquals(parsed?.nombre.length, 300);
  assertEquals(parsed?.rfc.length, 13);
  assertEquals(parsed?.cp, "");
  assertEquals(parsed?.direccion.length, 500);
  assertEquals(parsed?.ciudad.length, 150);
  assertEquals(parsed?.estado, "");
  assertEquals(parsed?.regimen_fiscal, "");
});

Deno.test("parseCsfArguments rechaza RFC y CP truncados o mal formados", () => {
  for (const datos of [{ rfc: "XAXX010101000X" }, { rfc: "123456789012" }, { cp: "066001" }, { cp: "6600" }, { cp: "abc06600" }]) {
    assertEquals(parseCsfArguments(JSON.stringify(datos)), null);
  }
});

Deno.test("parseCsfArguments rechaza entradas vacías, sobredimensionadas o JSON inválido", () => {
  assertEquals(parseCsfArguments(null), null);
  assertEquals(parseCsfArguments(undefined), null);
  assertEquals(parseCsfArguments(""), null);
  assertEquals(parseCsfArguments(123), null);
  assertEquals(parseCsfArguments("{bad json"), null);
  assertEquals(parseCsfArguments("[]"), null);
  assertEquals(parseCsfArguments("null"), null);
  assertEquals(parseCsfArguments('"texto"'), null);
  assertEquals(parseCsfArguments(JSON.stringify({ otro: "valor" })), null);
  assertEquals(
    parseCsfArguments(JSON.stringify({ nombre: "A".repeat(MAX_CSF_ARGUMENTS_CHARS) })),
    null,
  );
});

Deno.test("parseCsfArguments rechaza valores no-string en campos del esquema", () => {
  assertEquals(parseCsfArguments(JSON.stringify({ nombre: 123, rfc: "AAA010101AAA" })), null);
  assertEquals(parseCsfArguments(JSON.stringify({ nombre: { nested: true }, rfc: "AAA010101AAA" })), null);
  assertEquals(parseCsfArguments(JSON.stringify({ nombre: "ACME", cp: ["06600"] })), null);
});
