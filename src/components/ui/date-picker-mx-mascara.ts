/** Aplica máscara DD/MM/YYYY a un string de sólo dígitos. */
export function applyMask(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 8);
  const dd = digits.slice(0, 2);
  const mm = digits.slice(2, 4);
  const yyyy = digits.slice(4, 8);
  if (digits.length <= 2) return dd;
  if (digits.length <= 4) return `${dd}/${mm}`;
  return `${dd}/${mm}/${yyyy}`;
}

/**
 * Máscara tolerante para captura con teclado: respeta los separadores que el
 * usuario teclea (`/`, `-`, `.`) y completa día/mes con cero a la izquierda en
 * cuanto el segmento se cierra con un separador.
 *
 *  - `1/3/2026`  → `01/03/2026`
 *  - `1/`        → `01/`
 *  - `01/1`      → `01/1` (aún puede volverse `01/12`)
 *  - `01032026`  → `01/03/2026` (captura corrida, delega en `applyMask`)
 *  - `13/032`    → `13/03/2` (el dígito excedente pasa al siguiente segmento)
 *
 * `pad = false` desactiva el cero a la izquierda: se usa cuando el cursor está
 * a media captura y agregar dígitos desplazaría el caret (v13.823.290).
 */
export function applyMaskTyping(raw: string, pad = true): string {
  const limpio = raw.replace(/[^\d/.-]/g, "");
  if (!/[/.-]/.test(limpio)) return applyMask(limpio);
  const trailing = /[/.-]$/.test(limpio);
  const partes = limpio.split(/[/.-]+/).slice(0, 3);
  while (partes.length > 1 && partes[partes.length - 1] === "") partes.pop();

  // Los dígitos que ya no caben en un segmento pasan al siguiente: así se
  // puede teclear corrido aunque la máscara ya haya insertado el separador.
  const capacidad = [2, 2, 4];
  const crudos: string[] = [];
  let excedente = "";
  for (let i = 0; i < 3; i += 1) {
    const seg = partes[i] ?? "";
    if (!seg && !excedente) break;
    const bruto = seg || excedente;
    excedente = seg ? bruto.slice(capacidad[i]) : "";
    crudos.push(bruto.slice(0, capacidad[i]));
  }

  const cerradas = Math.max(
    trailing ? partes.length : partes.length - 1,
    crudos.length - 1,
  );
  const out = crudos.map((v, i) => (
    pad && i < 2 && i < cerradas ? v.padStart(2, "0") : v
  ));
  const res = out.join("/") + (trailing && out.length < 3 ? "/" : "");
  return res.slice(0, 10);
}

/**
 * Posición del caret dentro del texto enmascarado para conservar el mismo
 * número de dígitos a la izquierda del cursor.
 */
export function caretTrasMascara(masked: string, digitosAntes: number): number {
  if (digitosAntes <= 0) return 0;
  let vistos = 0;
  for (let i = 0; i < masked.length; i += 1) {
    if (masked[i] >= "0" && masked[i] <= "9") {
      vistos += 1;
      if (vistos === digitosAntes) return i + 1;
    }
  }
  return masked.length;
}
