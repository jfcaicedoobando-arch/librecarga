import { setAuthSnapshot } from "@/lib/auth/authSnapshot";

export function sesionDeCobro(userId = "u1", organizationId = "o1") {
  setAuthSnapshot({ userId, organizationId, organizationName: null, email: null, role: "contador", effectiveRole: "contador" });
}

export function entornoIntentoCobro() {
  localStorage.clear();
  const colas = new Map<string, Promise<unknown>>();
  const request = (clave: string, accion: () => unknown) => {
    const nuevo = (colas.get(clave) ?? Promise.resolve()).then(accion);
    colas.set(clave, nuevo.catch(() => undefined));
    return nuevo;
  };
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request } });
  sesionDeCobro();
}
