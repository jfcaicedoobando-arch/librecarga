import { Building } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/shared/FormField";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";

interface Props {
  nombre: string; setNombre: (v: string) => void;
  subtitulo: string; setSubtitulo: (v: string) => void;
  rfc: string; setRfc: (v: string) => void;
  direccion: string; setDireccion: (v: string) => void;
  email: string; setEmail: (v: string) => void;
  telefono: string; setTelefono: (v: string) => void;
  onVerPerfilFiscal?: () => void;
}

export default function TabEmpresa({ nombre, setNombre, subtitulo, setSubtitulo, rfc, setRfc, direccion, setDireccion, email, setEmail, telefono, setTelefono, onVerPerfilFiscal }: Props) {
  return (
    <Card>
      <CardHeader>
        {/* VB-22: mismo patrón de encabezado que "Organización" (icono + título). */}
        <CardTitle className="flex items-center gap-2">
          <Building className="h-5 w-5" /> Datos de la Empresa
        </CardTitle>
        <CardDescription>Información que aparece en el sistema y futuros documentos PDF</CardDescription>
      </CardHeader>
      <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <FormField label="Nombre comercial">
          <Input name="nombre" autoComplete="organization" value={nombre} onChange={(e) => setNombre(e.target.value)} />
        </FormField>
        <FormField label="Subtítulo / Giro">
          <Input name="subtitulo" value={subtitulo} onChange={(e) => setSubtitulo(e.target.value)} />
        </FormField>
        <div className="space-y-1">
          <FormField label="RFC para encabezados de PDF">
            <Input name="rfc" spellCheck={false} autoComplete="off" value={rfc} onChange={(e) => setRfc(e.target.value)} placeholder="XAXX010101000" />
          </FormField>
          {onVerPerfilFiscal && (
            <Button type="button" variant="link" className="h-auto p-0 text-body-sm" onClick={onVerPerfilFiscal}>
              Ver datos fiscales del emisor en Facturación
            </Button>
          )}
        </div>
        <FormField label="Email de contacto">
          <Input type="email" name="email" autoComplete="email" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} />
        </FormField>
        <FormField label="Teléfono">
          <Input type="tel" inputMode="tel" name="telefono" autoComplete="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} />
        </FormField>
        <FormField label="Dirección fiscal" className="md:col-span-2">
          <Textarea name="direccion" autoComplete="street-address" value={direccion} onChange={(e) => setDireccion(e.target.value)} rows={2} />
        </FormField>
      </CardContent>
    </Card>
  );
}
