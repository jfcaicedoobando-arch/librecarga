import { useState } from "react";
import { useLocation, useNavigationType } from "react-router";
import { useDirtyGuard } from "@/hooks/shared/useDirtyGuard";
import { registerSessionCache } from "@/lib/auth/sessionCacheRegistry";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";

type Filtros = { busqueda: string; filtro: string };
const memoria = new Map<string, Filtros>();
registerSessionCache(() => memoria.clear());

// Solo filtros en memoria para volver desde una factura. No se copian a la URL,
// al historial del navegador ni al almacenamiento persistente.
export function useNavegacionBancaria(cuenta: string, mes: string, linea: string | undefined,
  cambiarLinea?: (id: string) => void) {
  const { key } = useLocation();
  const tipo = useNavigationType();
  const sesion = captureAuthDataScope();
  const clave = JSON.stringify([key, cuenta, mes, linea, sesion.organizationId, sesion.userId, sesion.generation]);
  const [borrador, guardarBorrador] = useState("");
  const [enTraspaso, revisarTraspaso] = useState(false);
  const sucia = borrador === clave;
  const editar = (valor: boolean) => guardarBorrador(valor ? clave : "");
  const { guardDialog, confirmarSalida } = useDirtyGuard(sucia, true);
  const salir = (accion: () => void) => confirmarSalida(() => { editar(false); accion(); });
  const guardar = (filtros: Filtros) => {
    if (!sesion.isCurrent()) return;
    if (memoria.size >= 20) memoria.delete(memoria.keys().next().value!);
    memoria.set(clave, filtros);
  };
  return { editar, salir, guardDialog, cambiarLinea, guardar, enTraspaso, revisarTraspaso,
    inicial: tipo === "POP" ? memoria.get(clave) : undefined };
}

export type NavegacionBancaria = ReturnType<typeof useNavegacionBancaria>;
