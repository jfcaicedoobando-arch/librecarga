export class RevisionEmbarqueRequerida extends Error {
  readonly expected = true;
  constructor() {
    super("Hay un guardado sin confirmar. Revisa el detalle del embarque y recarga antes de guardar cambios distintos.");
    this.name = "RevisionEmbarqueRequerida";
  }
}
