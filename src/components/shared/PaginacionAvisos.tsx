import { Button } from "@/components/ui/button";

interface Props {
  pagina: number;
  setPagina: (pagina: number) => void;
  noLeidas: number;
}

export function PaginacionAvisos({ pagina, setPagina, noLeidas }: Props) {
  if (!noLeidas) return null;
  return (
    <nav aria-label="Páginas de notificaciones" className="flex flex-wrap items-center gap-1 px-2 py-1">
      <Button size="sm" variant="ghost" onClick={() => setPagina(pagina < 0 ? 0 : -1)}>
        {pagina < 0 ? "Ver pendientes" : "Ver recientes"}
      </Button>
      {pagina >= 0 && (
        <>
          <Button size="sm" variant="outline" disabled={pagina === 0} onClick={() => setPagina(pagina - 1)}>Anterior</Button>
          <span role="status" className="text-label">{pagina + 1} / {Math.ceil(noLeidas / 50)}</span>
          <Button size="sm" variant="outline" disabled={(pagina + 1) * 50 >= noLeidas} onClick={() => setPagina(pagina + 1)}>Siguiente</Button>
        </>
      )}
    </nav>
  );
}
