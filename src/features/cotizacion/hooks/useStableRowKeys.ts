import { useEffect, useRef } from "react";

const fallbackKeys = new WeakMap<object, string>();

/**
 * Devuelve una clave React estable por objeto de fila sin `id`, usando un
 * `WeakMap` interno para evitar index-keys cuando se eliminan o reordenan filas.
 */
function getObjectRowKey(row: object & { id?: string }): string {
  if (row.id) return row.id;
  let key = fallbackKeys.get(row);
  if (!key) {
    key = crypto.randomUUID();
    fallbackKeys.set(row, key);
  }
  return key;
}

/**
 * Propaga la clave React asignada a una fila hacia su nuevo clon inmutable
 * cuando una actualización reemplaza el objeto en el estado.
 */
export function transferObjectRowKey(from: object | undefined, to: object): void {
  if (!from) return;
  const key = fallbackKeys.get(from) ?? getObjectRowKey(from);
  fallbackKeys.set(to, key);
}

/**
 * Mantiene estable la `key` de React cuando un padre actualiza inmutablemente
 * un elemento de `rows` vía `onUpdate(index, ...)`, evitando que la fila se
 * desmonte tras cada pulsación (pérdida de foco y cierre de estado local como
 * el cuadro de notas).
 */
export function useStableRowKeys<
  T extends object & { id?: string },
  A extends unknown[],
>(rows: T[], onUpdate: (index: number, ...args: A) => void) {
  const pendingRef = useRef<Map<number, string>>(new Map());
  const prevLenRef = useRef(rows.length);

  if (rows.length === prevLenRef.current && pendingRef.current.size > 0) {
    for (const [idx, key] of pendingRef.current) {
      const row = rows[idx];
      if (row && !row.id && !fallbackKeys.has(row)) {
        fallbackKeys.set(row, key);
      }
    }
  }

  useEffect(() => {
    prevLenRef.current = rows.length;
    pendingRef.current.clear();
  });

  const handleUpdate = (index: number, ...args: A) => {
    const row = rows[index];
    if (row) {
      pendingRef.current.set(index, getObjectRowKey(row));
    }
    onUpdate(index, ...args);
  };

  return { getKey: getObjectRowKey, handleUpdate };
}
