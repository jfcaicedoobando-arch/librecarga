/**
 * Carta encomienda (ONE, CMA CGM, Wan Hai y COSCO) sobre la hoja membretada
 * de la organización, con la firma del representante legal. Una cuartilla
 * tamaño carta. Los textos legales son los oficiales de cada naviera: no
 * modificarlos sin instrucción expresa.
 */
import type { ReactNode } from "react";
import { Document, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { NavieraCarta, VariablesCarta } from "@/features/embarques/domain/cartaEncomienda";
import { FONTS } from "../theme/tokens";
import { registerPdfFonts } from "../theme/fonts";

registerPdfFonts();

export interface CartaEncomiendaProps {
  naviera: NavieraCarta;
  variables: VariablesCarta;
  /** Imágenes como data URL (se leen del almacenamiento privado). */
  hojaMembretada: string;
  firma: string;
}

const s = StyleSheet.create({
  page: {
    paddingTop: 128, paddingBottom: 84, paddingHorizontal: 64,
    fontFamily: FONTS.regular, fontSize: 10, lineHeight: 1.4, color: "#111827",
  },
  fondo: { position: "absolute", top: 0, left: 0, width: 612, height: 792 },
  p: { marginBottom: 9, textAlign: "justify" },
  pegado: { marginBottom: 0 },
  linea: { marginBottom: 1 },
  b: { fontFamily: FONTS.bold },
  titulo: { fontFamily: FONTS.bold, fontSize: 12, textAlign: "center", marginVertical: 12 },
  derecha: { textAlign: "right", marginBottom: 6 },
  centro: { textAlign: "center" },
  bloque: { marginBottom: 10 },
  firma: { width: 118, height: 97, objectFit: "contain" },
  firmaCentro: { alignItems: "center", marginTop: 6 },
});

/** Sin cortes de palabra: nombres, BL y contenedores deben leerse completos. */
const sinGuion = (palabra: string) => [palabra];
const B = ({ children }: { children: ReactNode }) => <Text style={s.b}>{children}</Text>;
const P = ({ children, pegado }: { children: ReactNode; pegado?: boolean }) => (
  <Text style={pegado ? [s.p, s.pegado] : s.p} hyphenationCallback={sinGuion}>{children}</Text>
);
const L = ({ children }: { children: ReactNode }) => (
  <Text style={s.linea} hyphenationCallback={sinGuion}>{children}</Text>
);

type Cuerpo = (p: { v: VariablesCarta; firma: string }) => ReactNode;

const One: Cuerpo = ({ v, firma }) => (
  <>
    <Text style={s.derecha}>Ciudad de México, México a {v.fechaEmision}.</Text>
    <Text style={s.titulo}>CARTA ENCOMIENDA</Text>
    <P>
      Por medio de la presente se extiende amplio poder conforme a derecho corresponda para que, bajo nuestra
      responsabilidad, se sirvan a liberar a favor del agente aduanal <B>{v.agenteAduanal}</B> con número de
      patente <B>{v.patente}</B>, la carga correspondiente a los siguientes datos:
    </P>
    <View style={s.bloque}>
      <L><B>BUQUE:</B> {v.buque} {v.viaje}</L>
      <L><B>B/L:</B> {v.blMaster}</L>
      <L><B>CNTR:</B> {v.contenedores}</L>
      <L><B>PTO. CARGA:</B> {v.puertoCarga}</L>
      <L><B>PTO DESTINO:</B> {v.puertoDestino}</L>
      <L><B>ETA:</B> {v.eta}.</L>
    </View>
    <P>
      La presente Carta Encomienda y/o sesión de derechos no solo cubre a ONE OCEAN NETWORK EXPRESS SHIPPING
      MEXICO, S.A DE C.V. Por lo que se refiere al valor de la carga, sino por cualquier reclamación y/o
      consecuencia que pudiera presentarse posterior a la entrega de la carta, entendiendo que la misma libera de
      responsabilidad a. ONE OCEAN NETWORK EXPRESS SHIPPING MEXICO, S.A DE C.V., su agente de carga o sus
      empresas representadas respecto de cualquier responsabilidad o cualquier otra reclamación, daño o pérdida
      que surja de dichas operaciones obligándonos a asumirla en su totalidad sin excepción alguna.
    </P>
    <P>
      Agradeciendo su valiosa colaboración nos es grato quedar de usted como sus atentos y seguros servidores.
    </P>
    <View style={s.firmaCentro}>
      <Text>Atentamente</Text>
      <Text style={s.b}>Alejandro Moreno Pérez</Text>
      <Text>FIRMA DEL REPRESENTANTE LEGAL</Text>
      <Image src={firma} style={s.firma} />
    </View>
  </>
);

const CmaCgm: Cuerpo = ({ v, firma }) => (
  <>
    <View style={s.bloque}>
      <L><B>CMA CGM MEXICO, S. A .de C.V.</B></L>
      <L>Av. Insurgentes Sur No. 1079, Piso 24.</L>
      <L>Col. Noche Buena, Alcaldía Benito Juárez, CDMX México, CP 03720.</L>
    </View>
    <Text style={[s.b, s.bloque]}>ATN. COBRANZA</Text>
    <P>
      En representación de ELOGISTIX SHIPPING S DE R.L DE C. V. con RFC ESH2311092R7, con domicilio fiscal para
      oír y recibir notificaciones en Av. Vasconcelos No.310, Col. Privada Sierra Madre, CP 66250; en conformidad
      con el Artículo 26,29,39, de la LGT y OC. Cedemos los derechos del conocimiento de embarque abajo
      mencionado, encomendando al agente aduanal <B>{v.agenteAduanal}</B> Patente: <B>{v.patente}</B> el despacho
      de las mercancías ante la aduana de <B>{v.puertoDestino}</B>, con el siguiente número de
      BL <B>{v.blMaster}</B> CNTR: <B>{v.contenedores}</B> Buque: <B>{v.buque}</B> Viaje: <B>({v.viaje})</B>.
    </P>
    <P>
      Así mismo manifiesto, bajo protesta de decir verdad, que la razón social de la empresa, domicilio fiscal y
      RFC de la misma no han sido modificados ante la autoridad fiscal, así como también la representación legal
      conferida al suscrito no ha sido revocada ni modificada, total o parcialmente a la fecha de expedición de la
      presente carta de encomienda.
    </P>
    <P>
      Lo anterior en el entendido que de conformidad con el Artículo 54 de la Ley Aduanera, Fracción I, mi
      representada se hace responsable de la veracidad de los datos suministrados al agente aduanal para el
      despacho de las mercancías.
    </P>
    <Text>Atentamente,</Text>
    <Image src={firma} style={s.firma} />
    <Text style={s.b}>ALEJANDRO MORENO PEREZ</Text>
  </>
);

const WanHai: Cuerpo = ({ v, firma }) => (
  <>
    <Text style={[s.b, s.bloque]}>WAN HAI LINES MÉXICO, S.A. DE C.V.</Text>
    <L><B>DEPARTAMENTO DE IMPORTACIÓN.</B></L>
    <Text style={s.derecha}>Asunto: Notificación de Carta Encomienda</Text>
    <View style={s.bloque}>
      <L><B>FECHA:</B> {v.fechaEmision}.</L>
      <L><B>NÚMERO DE BL:</B> {v.blMaster}</L>
      <L><B>BUQUE:</B> {v.buque} {v.viaje}</L>
      <L><B>PUERTO DE CARGA:</B> {v.puertoCarga}.</L>
      <L><B>PUERTO DE DESCARGA:</B> {v.puertoDestino}.</L>
      <L><B>CONTENEDOR (ES):</B> {v.contenedores}</L>
    </View>
    <P pegado>
      Por medio de la presente, eLogistix Shipping S de R.L. de C.V. con domicilio fiscal en Av. Vasconcelos No.
      310, Col. Privada Sierra Madre, CP. 66250 y RFC ESH2311092R7, le notifico que en mi calidad de consignatario
      del conocimiento de embarque o BL de cita al rubro, le hemos conferido encargo al agente
      aduanal <B>{v.agenteAduanal}</B> patente <B>{v.patente}</B>, por lo que, como nuestro mandatario está
      legitimado para que en nombre, representación y a costa de mi representada, realice todos los trámites para
      la liberación de las mercancías y su posterior importación, por lo que solicitamos atentamente se sirvan
      proceder, previa presentación del conocimiento de embarque original, en su caso, y el cumplimiento de
      cualquier otro requerimiento derivado del contrato de transporte, a la liberación de las mercancías
      amparadas por el conocimiento de embarque de referencia de la línea naviera (WAN HAI LINES MEXICO, S.A. DE
      C.V.) al agente aduanal arriba designado.
    </P>
    <P>
      De conformidad con lo establecido en los artículos 59 fracción III párrafo segundo y 162 fracción VII de la
      Ley Aduanera y la normatividad de la materia, manifiesto bajo protesta de decir verdad, que el Servicio de
      Administración Tributaria tiene registrado el encargo conferido, y cuenta con el acuse de recibo
      electrónico {v.correoEjecutivo}, que se adjunta.
    </P>
    <P>
      Nos hacemos responsables del pago del flete, cargos y demás costos que deriven del contrato de transporte y
      de la devolución del contenedor o los contenedores, en las condiciones en que fueron recibidos, hasta su
      retorno a la Naviera, aún después del retiro de las mercancías.
    </P>
    <Text style={s.b}>ATENTAMENTE</Text>
    <Text style={s.b}>ALEJANDRO MORENO PEREZ / REPRESENTANTE LEGAL</Text>
    <View style={s.firmaCentro}>
      <Image src={firma} style={s.firma} />
      <Text style={s.b}>AA {v.agenteAduanal} {v.patente}</Text>
    </View>
  </>
);

const Cosco: Cuerpo = ({ v, firma }) => (
  <>
    <Text style={[s.titulo, { marginTop: 0 }]}>CARTA ENCOMIENDA</Text>
    <L><B>FECHA:</B> {v.fechaEmision}</L>
    <L>
      <B>PARA:</B> COSCO SHIPPING LINES MEXICO, S. DE R.L. DE C.V., en su carácter de Agente Naviero de Cosco
      Shipping Lines Co. Ltd. (en adelante, COSCO)
    </L>
    <Text style={s.bloque}>Departamento de Importación</Text>
    <P>
      Por medio de la presente, bajo protesta de decir verdad y bajo mi exclusiva responsabilidad, quien suscribe,
      en su carácter de CONSIGNATARIO de la mercancía amparada en el conocimiento de embarque que se indica más
      adelante, manifiesta y declara lo siguiente:
    </P>
    <L><B>I. ENCOMIENDA Y ALCANCE</B></L>
    <P>
      Que encomienda y autoriza exclusivamente al Agente Aduanal <B>{v.agenteAduanal}</B>, con patente
      número <B>{v.patente}</B>, para que, única y exclusivamente, realice los trámites inherentes al despacho
      aduanal de la mercancía descrita en el Conocimiento de Embarque número <B>{v.blMaster}</B>, correspondiente
      al/los contenedor(es) número(s) <B>{v.contenedores}</B>.
    </P>
    <L><B>II. IDENTIFICACIÓN DEL EMBARQUE</B></L>
    <P>
      Mercancía procedente del puerto de <B>{v.puertoCarga}</B>, que arriba al puerto
      de <B>{v.puertoDestino}</B> a bordo del buque <B>{v.buque}</B> viaje número <B>{v.viaje}</B> con fecha de
      arribo <B>{v.eta}</B>.
    </P>
    <L><B>III. DECLARACIÓN DE VERACIDAD Y FACULTADES</B></L>
    <P pegado>
      El consignatario declara que la información contenida en la presente carta es veraz, válida, exacta y
      completa, que cuenta con las facultades suficientes para emitir la presente encomienda en su carácter de
      consignatario, y que dicha información coincide plenamente con la documentación oficial y contractual
      aplicable.
    </P>
    <P>
      Asimismo, el consignatario reconoce y acepta expresamente que la presente encomienda se encuentra sujeta a
      los Términos y Condiciones del Conocimiento de Embarque, obligándose a cumplir con todas las
      responsabilidades asumidas en dicho carácter.
    </P>
    <Text>Atentamente,</Text>
    <L><B>Nombre del Consignatario:</B> Elogistix Shipping S de R.L. de C.V</L>
    <L><B>Nombre del Representante Legal / Responsable:</B> Alejandro Moreno Pérez</L>
    <Text style={s.b}>Firma:</Text>
    <Image src={firma} style={s.firma} />
  </>
);

const CUERPOS: Record<NavieraCarta, Cuerpo> = { ONE: One, CMA_CGM: CmaCgm, WAN_HAI: WanHai, COSCO: Cosco };

export function CartaEncomiendaDocument({ naviera, variables, hojaMembretada, firma }: CartaEncomiendaProps) {
  const Cuerpo = CUERPOS[naviera];
  return (
    <Document title={`Carta encomienda ${variables.blMaster}`}>
      <Page size="LETTER" style={s.page}>
        <Image src={hojaMembretada} style={s.fondo} fixed />
        <Cuerpo v={variables} firma={firma} />
      </Page>
    </Document>
  );
}
