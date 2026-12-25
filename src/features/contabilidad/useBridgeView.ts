import { createContext, useContext, useState } from "react";
import { useLocation } from "react-router";
import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { bridgeKeys } from "./queryKeys";

type Fields = Record<string, unknown>;
type Scope = { fields: Fields; update: (field: string, value: unknown) => void };
export const BridgeView = createContext<Scope | null>(null);

// Alcance de la empresa visible. No guardar el piloto en los filtros recuperables.
export const PilotBankStart = createContext<string | undefined>(undefined);
export const usePilotBankStart = () => useContext(PilotBankStart);

// Los filtros viven sólo en la memoria de esta navegación. Nunca conservamos el código de enlace,
// datos devueltos por el servidor, confirmaciones o credenciales. Al volver se consulta la empresa activa.
export function useBridgeScope(org: string) {
  const key = bridgeKeys.view(org, useLocation().key);
  const cache = useQueryClient();
  const { data: fields } = useQuery<Fields>({
    queryKey: key,
    queryFn: skipToken,
    initialData: {},
    gcTime: 15 * 60_000,
  });
  function update(field: string, value: unknown) {
    cache.setQueryData<Fields>(key, (prev) => ({ ...prev, [field]: value }));
  }
  return { fields: fields ?? {}, update };
}

export function useBridgeField<T>(field: string, initial: T): [T, (value: T) => void] {
  const scope = useContext(BridgeView);
  const [value, setValue] = useState<T>(() => (scope?.fields[field] as T | undefined) ?? initial);
  function update(next: T) {
    setValue(next);
    scope?.update(field, next);
  }
  return [value, update];
}
