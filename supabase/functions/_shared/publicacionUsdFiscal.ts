/** La clave de la fila es el día de aplicación en México. No implica que el DOF haya publicado ese día. */
export type FilaUsd = {
  fecha: string;
  fecha_publicacion_usd?: string | null;
  usd_mxn: number;
  origen?: string | null;
  fuente?: string | null;
};

export function publicacionUsdFiscal(fila: FilaUsd | null, dia: string): string | null {
  if (!fila || fila.fecha !== dia || fila.origen !== "cron" || fila.fuente !== "sidof_158") return null;
  const publicacion = fila.fecha_publicacion_usd;
  if (!publicacion || !(fila.usd_mxn >= 5 && fila.usd_mxn <= 40)) return null;
  const dias = (Date.parse(dia) - Date.parse(publicacion)) / 86_400_000;
  return dias >= 1 && dias <= 7 && Number.isInteger(dias) ? publicacion : null;
}