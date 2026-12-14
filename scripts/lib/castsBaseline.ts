/**
 * Deuda congelada de casts heredados (`HIGH`/`CRITICAL` sin `// SAFE-CAST:` y
 * conteo de marcadores `// SAFE-CAST:`). Solo puede ENCOGER: cualquier cast
 * nuevo fuera de esta tabla falla CI inmediatamente, y al limpiar un archivo
 * hay que reducir su conteo o borrarlo aquí.
 */
export const FROZEN_SAFE_CAST_MARKERS = 192;

export const FROZEN_CAST_DEBT: Readonly<Record<string, number>> = {};
