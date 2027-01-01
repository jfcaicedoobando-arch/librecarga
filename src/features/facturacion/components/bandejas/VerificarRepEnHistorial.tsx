import { Link } from "react-router";
import { Button } from "@/components/ui/button";

export function VerificarRepEnHistorial({ href }: { href: string }) {
  return (
    <Button variant="outline" size="sm" asChild>
      <Link to={href}>Verificar y recuperar</Link>
    </Button>
  );
}
