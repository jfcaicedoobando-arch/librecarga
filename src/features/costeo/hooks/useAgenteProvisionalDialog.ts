import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { getErrorMessage } from "@/lib/errors";
import { crearAgenteProvisional } from "@/features/proveedor/services/altaProvisional";

const VACIO = { nombre: "", pais: "CN", contacto: "", email: "" };

export interface AgenteProvisionalControl {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function useAgenteProvisionalDialog(
  onCreado: (agenteId: string) => void,
  control?: AgenteProvisionalControl,
) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = control?.open ?? internalOpen;
  const setOpen = control?.onOpenChange ?? setInternalOpen;
  const [f, setF] = useState(VACIO);
  const qc = useQueryClient();
  const crear = useMutation({
    mutationFn: () => crearAgenteProvisional(f),
    onSuccess: (id) => {
      qc.invalidateQueries({ queryKey: queryKeys.costeo.agentes.all });
      qc.invalidateQueries({ queryKey: queryKeys.proveedores.all });
      notifySuccess(undefined, { title: "Agente provisional creado — Contabilidad debe aprobarlo." });
      onCreado(id);
      setF(VACIO);
      setOpen(false);
    },
    onError: (e: unknown) => notifyError(undefined, {
      title: "No se pudo crear el agente",
      description: getErrorMessage(e),
      error: e,
      method: "FEATURES_COSTEO_AGENTE_PROVISIONAL_1",
    }),
  });

  return { open, setOpen, f, setF, crear, puede: f.nombre.trim().length >= 2 && !crear.isPending };
}
