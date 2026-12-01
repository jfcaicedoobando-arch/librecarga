import FacturapiCredencialesCard from "@/features/configuracion/components/FacturapiCredencialesCard";
import DatosFiscalesEmisorCard from "@/features/configuracion/components/DatosFiscalesEmisorCard";
import { CatalogoClavesSATCard } from "@/features/configuracion/components/CatalogoClavesSATCard";
import CierrePeriodoCard from "@/features/configuracion/components/CierrePeriodoCard";
import { CertificacionCxcCard } from "@/features/reportes";
import IvaFronteraCard from "@/features/configuracion/components/IvaFronteraCard";
import { SectionHeading } from "@/components/shared/SectionHeading";

/**
 * Tab de Facturación en Configuración.
 *
 * El IVA global (`facturacion.tasa_iva`) se retiró en 13.170.0: cada producto
 * del catálogo define su propio tipo de IVA (16% / 0% / Exento) y la tasa
 * general de México (16%) queda hardcodeada en `TASA_IVA`.
 */
export default function TabFacturacion() {
  return (
    <div className="space-y-6">
      <section className="space-y-4">
        <SectionHeading as="h3">Emisor y PAC</SectionHeading>
        <FacturapiCredencialesCard />
        <DatosFiscalesEmisorCard />
      </section>

      <section className="space-y-4">
        <SectionHeading as="h3">Reglas SAT</SectionHeading>
        <IvaFronteraCard />
        <CatalogoClavesSATCard />
      </section>

      <section className="space-y-4">
        <SectionHeading as="h3">Cierres</SectionHeading>
        <CierrePeriodoCard />
        <CertificacionCxcCard />
      </section>
    </div>
  );
}
