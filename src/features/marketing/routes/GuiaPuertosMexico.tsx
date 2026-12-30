/**
 * Guía "Principales puertos marítimos de México" — página de contenido SEO
 * orientada a México. Captura búsqueda orgánica sobre puertos de México,
 * UN/LOCODE, rutas Asia–MX y servicios troncales.
 */
import { Seo } from "@/components/shared/Seo";
import { Anchor } from "lucide-react";
import { CierreGuia, GuiaLayout } from "../components/GuiaLayout";
import {
  URL,
  SECCIONES,
  FAQ_JSONLD,
  ARTICLE_JSONLD,
  BREADCRUMB_JSONLD,
} from "./guiaPuertosMexico.data";
import { GuiaPuertosMexicoArticle } from "./GuiaPuertosMexicoArticle";

export default function GuiaPuertosMexico() {
  return (
    <>
      <Seo
        title="Principales puertos de México 2026: guía marítima"
        description="Guía 2026 de los 5 puertos más importantes de México: Manzanillo, Veracruz, Lázaro Cárdenas, Altamira y Ensenada. Códigos UN/LOCODE, rutas, navieras y tipo de carga."
        canonical={URL}
        ogTitle="Principales puertos marítimos de México: guía 2026"
        ogDescription="Los 5 puertos top de México con UN/LOCODE, rutas troncales, navieras presentes y tipo de carga."
        ogUrl={URL}
        ogType="article"
        ogImage="https://librecarga.com/og-image.jpg"
        jsonLd={[FAQ_JSONLD, ARTICLE_JSONLD, BREADCRUMB_JSONLD]}
      />
      <GuiaLayout
        nombre="Puertos de México"
        categoria={<><Anchor className="h-4 w-4" /> Guía marítima · México</>}
        titulo="Principales puertos marítimos de México: guía 2026"
        introduccion={
          <>
            Todo lo que un agente de carga, importador o exportador mexicano
            necesita saber sobre los <strong>5 puertos más importantes</strong>{" "}
            del país: Manzanillo, Veracruz, Lázaro Cárdenas, Altamira y
            Ensenada. UN/LOCODE, rutas troncales, navieras presentes y
            vocación de carga.
          </>
        }
        lectura="Actualizado: 18 de junio de 2026 · Lectura: 7 min"
        secciones={SECCIONES}
      >
        <GuiaPuertosMexicoArticle />

        <CierreGuia titulo="Opera tus embarques marítimos desde un solo lugar">
          Libre Carga incluye en su catálogo UN/LOCODE los principales
          puertos mexicanos y mundiales. Crea rutas, contenedores, BL Master
          y documentación operativa sin recapturar datos.
        </CierreGuia>
      </GuiaLayout>
    </>
  );
}
