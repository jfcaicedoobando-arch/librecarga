// Distingue la consulta del listado de una lectura del detalle y de la consulta inicial sin filtro.
export function matchesDirectoryQuery(key, body, term) {
  if (!term || !body) return false;
  if (key === "lc") return body.action === "adminList" && body.search === term;
  return key === "lp" && !body.p_company && body.p_query === term;
}
