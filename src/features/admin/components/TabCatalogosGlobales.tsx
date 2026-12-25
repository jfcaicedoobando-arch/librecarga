import { useState } from "react";
import { Tabs, TabsContent, TabsTrigger } from "@/components/ui/tabs";
import { ScrollableTabsList } from "@/components/shared/ScrollableTabsList";
import { Anchor, Ship, Package, Coins } from "lucide-react";
import { TabPuertos, TabNavieras, TabTiposContenedor, TabTipoCambioDof } from "@/features/configuracion";

export default function TabCatalogosGlobales() {
  const [tab, setTab] = useState("puertos");
  return (
    <div className="space-y-4">
      <Tabs value={tab} onValueChange={setTab}>
        <ScrollableTabsList activeValue={tab} variant="seccion" className="flex-nowrap">
          <TabsTrigger variant="seccion" value="puertos" className="gap-1">
            <Anchor className="h-3.5 w-3.5" /> Puertos
          </TabsTrigger>
          <TabsTrigger variant="seccion" value="navieras" className="gap-1">
            <Ship className="h-3.5 w-3.5" /> Navieras
          </TabsTrigger>
          <TabsTrigger variant="seccion" value="contenedores" className="gap-1">
            <Package className="h-3.5 w-3.5" /> Tipos de Contenedor
          </TabsTrigger>
          <TabsTrigger variant="seccion" value="tc-dof" className="gap-1">
            <Coins className="h-3.5 w-3.5" /> Tipo de Cambio DOF
          </TabsTrigger>
        </ScrollableTabsList>

        <TabsContent value="puertos">
          <TabPuertos />
        </TabsContent>

        <TabsContent value="navieras">
          <TabNavieras />
        </TabsContent>

        <TabsContent value="contenedores">
          <TabTiposContenedor />
        </TabsContent>

        <TabsContent value="tc-dof">
          <TabTipoCambioDof />
        </TabsContent>
      </Tabs>
    </div>
  );
}
