import { TZ_MX as TZ } from "./mxTz";

const formatoDia = new Intl.DateTimeFormat("en-CA", { timeZone: TZ });

/** YYYY-MM-DD en zona CDMX. */
export function hoyMx(base: Date = new Date()): string {
  return formatoDia.format(base);
}
