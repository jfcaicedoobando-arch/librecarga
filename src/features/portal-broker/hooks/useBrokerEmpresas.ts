import { misEmpresas } from "../services/brokerPortal";
import { broker } from "../queryKeys";
import { usePaginaBroker } from "./usePaginaBroker";

export function useBrokerEmpresas() {
  return usePaginaBroker(broker.empresas, misEmpresas);
}
