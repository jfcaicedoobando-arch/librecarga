import { z } from "zod";
import { administrarLecturas, type SesionAccesoMcp } from "./mcp";

const id = z.uuid();
const permisoLectura = z.object({ lecturas: z.array(z.string()), revisionLecturas: id.nullable() });
const opcionesLectura = permisoLectura.extend({
  id, nombre: z.string(), rol: z.string(), modo: z.enum(["clave", "oauth"]), vence: z.string(),
  disponibles: z.array(z.string()),
});
export type OpcionesLectura = z.infer<typeof opcionesLectura>;

export async function consultarLectores(s: SesionAccesoMcp) {
  const respuesta = await administrarLecturas(s, "lectores_autorizables");
  return z.object({ accesos: z.array(opcionesLectura) }).parse(respuesta).accesos;
}

export async function cambiarLecturas(s: SesionAccesoMcp, actual: OpcionesLectura, lecturas: string[]) {
  if (lecturas.some(nombre => !actual.disponibles.includes(nombre))) throw new Error("Consulta no disponible.");
  const respuesta = await administrarLecturas(s, "configurar_lecturas", { id: actual.id, revision: actual.revisionLecturas, lecturas });
  const permisos = permisoLectura.parse(respuesta);
  if (!permisos.revisionLecturas || permisos.lecturas.length !== lecturas.length ||
      !lecturas.every(nombre => permisos.lecturas.includes(nombre))) throw new Error("Permisos sin confirmar.");
  return { ...actual, ...permisos };
}
