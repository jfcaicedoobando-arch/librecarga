export function mensajeVacioDocumentos(
  filtrarFaltantes: boolean,
  totalDocs: number,
  faltantesCount: number,
  canEdit: boolean,
  sinVerificar = false,
): string {
  if (filtrarFaltantes) {
    if (sinVerificar) return "Requisitos documentales sin verificar.";
    if (totalDocs > 0) return "Sin documentos pendientes.";
    return faltantesCount > 0 ? 'Usa "Agregar documento" para cargar los documentos requeridos.' : "Aún no hay documentos registrados.";
  }
  if (faltantesCount > 0) {
    return canEdit
      ? 'Aún no se han cargado archivos. Usa "Agregar documento" para subir los pendientes.'
      : "Aún no se han cargado archivos para los documentos requeridos.";
  }
  return canEdit ? 'Sin documentos registrados. Usa "Agregar documento" para crear el primero.' : "Sin documentos registrados";
}
