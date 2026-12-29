import { createContext } from "react";
import type { ExpedienteExterno } from "../../services/cfdiExterno";

export const ContextoExterno = createContext<ExpedienteExterno | undefined>(undefined);
