/**
 * Hook con la lógica de estado y validación del diálogo de duplicar embarque.
 * Extraído de `DialogDuplicarEmbarque` en 12.1.0 (Power of 10).
 */
import { useEffect, useRef, useState, useCallback } from "react";
import { useNavigate } from "react-router";
import { esNumeroContenedorValido, normalizarNumeroContenedor } from "../domain/contenedorIso6346";
import { ERROR_CODES } from "@/lib/domain/errorCatalog";
import { useDuplicarEmbarque } from "@/features/embarques/hooks";
import { scopeDePayload, usePayloadRequestId } from "@/lib/idempotency";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import type { EmbarqueRow } from "@/features/embarques/hooks";
import { type CopiaContenedor, MAX_COPIAS } from "@/features/embarques/components/duplicarEmbarque/types";

function defaultCopia(origen: EmbarqueRow): CopiaContenedor {
  return {
    num_contenedor: "",
    tipo_contenedor: origen.tipo_contenedor ?? "",
    peso_kg: Number(origen.peso_kg ?? 0),
    volumen_m3: Number(origen.volumen_m3 ?? 0),
    piezas: Number(origen.piezas ?? 0),
  };
}

function validate(copias: CopiaContenedor[]): string | null {
  if (copias.some((c) => c.num_contenedor.length === 0)) {
    return "Captura el número de contenedor para cada copia.";
  }
  if (copias.some((c) => !esNumeroContenedorValido(c.num_contenedor))) {
    return "Usa cuatro letras y siete dígitos en el número de cada contenedor.";
  }
  if (new Set(copias.map((c) => c.num_contenedor)).size !== copias.length) {
    return "Captura un número de contenedor distinto para cada copia.";
  }
  if (copias.some((c) => c.tipo_contenedor.length === 0)) {
    return "Selecciona el tipo de contenedor para cada copia.";
  }
  if (copias.some((c) => c.peso_kg < 0 || c.volumen_m3 < 0 || c.piezas < 0)) {
    return "Peso, volumen y piezas no pueden ser negativos.";
  }
  return null;
}

interface Args {
  embarque: EmbarqueRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function useDuplicarEmbarqueDialog({ embarque, open, onOpenChange }: Args) {
  const navigate = useNavigate();
  const duplicar = useDuplicarEmbarque();
  const reqId = usePayloadRequestId();
  const [copias, setCopias] = useState<CopiaContenedor[]>([]);
  const [isDirty, setIsDirty] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const origenAbierto = useRef<string | null>(null);
  useEffect(() => {
    if (!open) origenAbierto.current = null;
    if (open && origenAbierto.current !== embarque.id) {
      origenAbierto.current = embarque.id;
      setCopias([defaultCopia(embarque)]);
      setIsDirty(false);
      setValidationError(null);
    }
  }, [open, embarque]);

  const handleAgregar = useCallback(() => {
    setCopias((prev) =>
      prev.length >= MAX_COPIAS ? prev : [...prev, defaultCopia(embarque)],
    );
    setIsDirty(true);
    setValidationError(null);
  }, [embarque]);

  const handleQuitar = useCallback((idx: number) => {
    setCopias((prev) => prev.filter((_, i) => i !== idx));
    setIsDirty(true);
    setValidationError(null);
  }, []);

  const updateCampo = useCallback(
    <K extends keyof CopiaContenedor>(idx: number, campo: K, value: CopiaContenedor[K]) => {
      setCopias((prev) => prev.map((c, i) => (i === idx ? { ...c, [campo]: value } : c)));
      setIsDirty(true);
      setValidationError(null);
    },
    [],
  );

  const handleConfirmar = useCallback(async () => {
    const limpias = copias.map((c) => ({
      ...c,
      num_contenedor: normalizarNumeroContenedor(c.num_contenedor),
      tipo_contenedor: c.tipo_contenedor.trim(),
    }));
    const err = validate(limpias);
    if (err) {
      setValidationError(err);
      notifyError(undefined, {
        title: "Datos inválidos",
        description: err,
        method: "HANDLE_CONFIRMAR",
        errorCode: ERROR_CODES.VALIDATION_FAILED,
      });
      return;
    }

    setValidationError(null);
    try {
      const scope = scopeDePayload([
        embarque.id,
        ...limpias.flatMap((c) => [c.num_contenedor, c.tipo_contenedor, c.peso_kg, c.volumen_m3, c.piezas]),
      ]);
      const nuevos = await duplicar.mutateAsync({
        embarqueOrigen: embarque,
        copias: limpias,
        requestId: reqId.get(scope),
      });
      reqId.reset();
      notifySuccess(undefined, {
        title: nuevos.length === 1 ? "Embarque duplicado" : `${nuevos.length} embarques creados`,
        description: nuevos.map((n) => n.expediente).join(", "),
      });
      setIsDirty(false);
      onOpenChange(false);
      if (nuevos.length > 0) navigate(`/embarques/${nuevos[0].id}`);
    } catch (error) {
      notifyError(undefined, {
        title: "No se pudo duplicar el embarque",
        phase: "duplicación de embarque",
        error,
        context: { embarqueOrigenId: embarque.id, copias: limpias.length },
        method: "HANDLE_CONFIRMAR",
      });
    }
  }, [copias, embarque, duplicar, reqId, onOpenChange, navigate]);

  return {
    copias,
    isDirty,
    validationError,
    isPending: duplicar.isPending,
    handleAgregar,
    handleQuitar,
    updateCampo,
    handleConfirmar,
  };
}
