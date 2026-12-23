import type { EstadoPdf } from "../services/estadoPdf";

// Una marca efímera por original. Nunca se persisten importes, nombres, lecturas ni bytes del PDF.
const key = (id: string) => "lc:pdf:lectura:" + id;
const activas = new Set<string>();

export function comenzarLectura(id: string) {
  activas.add(id);
  try { localStorage.setItem(key(id), String(Date.now())); } catch { /* Sigue disponible el reintento manual. */ }
}
export function finalizarLectura(id: string) {
  activas.delete(id);
  try { localStorage.removeItem(key(id)); } catch { /* Navegador sin almacenamiento persistente. */ }
}
export function reanudarLectura(doc: EstadoPdf) {
  if (activas.has(doc.id)) return false;
  try {
    const marca = localStorage.getItem(key(doc.id));
    if (!marca) return false;
    localStorage.removeItem(key(doc.id));
    const edad = Date.now() - Number(marca);
    return doc.status === "received" && !doc.lectura && doc.version === 1 && edad >= 0 && edad < 86400000;
  } catch { return false; }
}
