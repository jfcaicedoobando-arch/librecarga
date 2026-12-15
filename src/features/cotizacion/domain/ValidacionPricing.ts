/** Solo rechazos de negocio comprobados. Los errores de consulta se propagan intactos. */
export class ValidacionPricing extends Error {
  readonly expected = true;
}
