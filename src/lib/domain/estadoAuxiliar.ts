/** La marca técnica Conciliado también la reciben apuntes automáticos sin estado de cuenta. */
export function estadoAuxiliar(m: { estado_conciliacion?: string | null; origen?: string | null; hash_dedupe?: string | null }) {
  if (m.estado_conciliacion !== "Conciliado") return m.estado_conciliacion ?? "Pendiente";
  const importado = m.origen === "estado_cuenta" && /^(bbva-v2-)?[a-f0-9]{40}$/.test(m.hash_dedupe ?? "");
  return importado ? "Vinculado al banco" : "Registrado";
}
