import type { EstadoPdf } from "../services/estadoPdf";

// Una marca efímera por original. Nunca se persisten importes, nombres, lecturas ni bytes del PDF.
const key = (id: string) => "lc:pdf:lectura:" + id;
const activas = new Map<string, string>();

export function comenzarLectura(id: string) {
  const marca = String(Date.now());
  activas.set(id, marca);
  try { localStorage.setItem(key(id), marca); } catch { /* Sigue disponible el reintento manual. */ }
  return (guardada: boolean) => {
    function limpiar() {
      if (activas.get(id) !== marca) return;
      activas.delete(id);
      try {
        if (localStorage.getItem(key(id)) === marca) localStorage.removeItem(key(id));
      } catch { /* Navegador sin almacenamiento persistente. */ }
    }
    // Al recargar, Chrome puede rechazar fetch durante la descarga del documento.
    // La tarea sólo corre si la página sobrevive. Mientras tanto, evita duplicar el intento.
    if (guardada) limpiar();
    else window.setTimeout(limpiar, 0);
  };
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
