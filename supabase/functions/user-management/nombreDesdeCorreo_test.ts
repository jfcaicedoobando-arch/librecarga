import { assertEquals } from "jsr:@std/assert@1";
import { nombreDesdeCorreo } from "./listNombresHandler.ts";
Deno.test("nombreDesdeCorreo arma nombre legible sin dominio", () => {
  assertEquals(nombreDesdeCorreo("valeria.zamora@elogistixshipping.com"), "Valeria Zamora");
  assertEquals(nombreDesdeCorreo(""), null);
});
