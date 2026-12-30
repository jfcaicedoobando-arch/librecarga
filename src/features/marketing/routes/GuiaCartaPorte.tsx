/**
 * Guía Carta Porte 3.0 — página de contenido SEO orientada a México.
 * Captura búsqueda orgánica sobre el complemento Carta Porte del SAT.
 */
import { Seo } from "@/components/shared/Seo";
import { FileText } from "lucide-react";
import { CierreGuia, GuiaLayout } from "../components/GuiaLayout";
import {
  URL,
  SECCIONES,
  FAQ_JSONLD,
  ARTICLE_JSONLD,
  BREADCRUMB_JSONLD,
} from "./guiaCartaPorte.data";
import { GuiaCartaPorteArticle } from "./GuiaCartaPorteArticle";

export default function GuiaCartaPorte() {
  return (
    <>
      <Seo
        title="Guía Carta Porte 3.0 México (2026): CFDI, obligados y multas"
        description="Guía práctica del complemento Carta Porte 3.0 del SAT: quién está obligado, tipos de CFDI, campos clave, multas y checklist para forwarders mexicanos."
        canonical={URL}
        ogTitle="Guía Carta Porte 3.0 México (2026): todo lo que debes saber"
        ogDescription="Complemento CFDI Carta Porte 3.0: obligados, modos de transporte, campos del SAT, multas y checklist."
        ogUrl={URL}
        ogType="article"
        ogImage="https://librecarga.com/og-image.jpg"
        jsonLd={[FAQ_JSONLD, ARTICLE_JSONLD, BREADCRUMB_JSONLD]}
      />
      <GuiaLayout
        nombre="Guía Carta Porte 3.0"
        categoria={<><FileText className="h-4 w-4" /> Guía SAT · México</>}
        titulo="Guía Carta Porte 3.0: complemento CFDI 2026 para México"
        introduccion={
          <>
            Todo lo que un agente de carga, transportista o exportador mexicano
            necesita saber sobre el complemento <strong>Carta Porte 3.0</strong>{" "}
            del SAT: quién está obligado, qué CFDI emitir, qué campos son críticos,
            qué multas aplican y cómo evitar rechazos del PAC.
          </>
        }
        lectura="Actualizado: 10 de junio de 2026 · Lectura: 8 min"
        secciones={SECCIONES}
      >
        <GuiaCartaPorteArticle />

        <CierreGuia titulo="Centraliza tus embarques y olvídate de recapturar datos">
          Libre Carga concentra rutas, contenedores, bultos y clientes para que tu
          PAC timbre el complemento Carta Porte 3.0 sin errores.
        </CierreGuia>
      </GuiaLayout>
    </>
  );
}
