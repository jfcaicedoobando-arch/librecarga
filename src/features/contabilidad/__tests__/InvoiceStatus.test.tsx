import {cleanup,render,screen,fireEvent} from "@testing-library/react";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {MemoryRouter} from "react-router";
import {afterEach,expect,it,vi} from "vitest";
import { InvoiceStatus } from "../InvoiceStatus";
import { diagnosis } from "../diagnosis";

const mock=vi.hoisted(()=>({invoke:vi.fn(),role:"contador",loading:false,org:"org-A"}));
vi.mock("@/lib/contexts/AuthContext",()=>({useAuth:()=>({role:mock.role,effectiveRole:"contador",orgRole:"contador",user:{id:"u1"}})}));
vi.mock("@/lib/contexts/OrganizationContext",()=>({useOrganization:()=>({organizationId:mock.org,loading:mock.loading})}));
vi.mock("@/lib/auth/authOperationScope",()=>({captureAuthOperationScope:()=>({organizationId:mock.org,assertCurrent:vi.fn()})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{functions:{invoke:mock.invoke}}}));
const id="02787a47-5719-4cef-a2b0-4f29df48ceac";
const item={id,source:id,kind:"sale",reference:"F1",date:"2026-07-01",amount:100,currency:"USD",rate:null};
function setup(){
 const client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}});
 const component=()=> <MemoryRouter><QueryClientProvider client={client}><InvoiceStatus id={id} kind="sale"/></QueryClientProvider></MemoryRouter>;
 const {rerender}=render(component());
 return ()=>rerender(component());
}
afterEach(()=>{cleanup();mock.invoke.mockReset();mock.role="contador";mock.loading=false;mock.org="org-A"});
it("no consulta durante el cambio de empresa ni para plataforma",()=>{
 mock.loading=true;
 const update=setup();
 mock.loading=false;mock.role="super_admin";update();
 expect(mock.invoke).not.toHaveBeenCalled();
});
it("enseña el acuse por documento y separa el pago del REP",async()=>{
 mock.invoke.mockResolvedValue({data:{linked:true,events:[
  {...item,status:"linked",polizaId:"AS-1"},
  {...item,kind:"rep",state:"pending",currency:"MXN"},
 ]}});
 setup();
 expect(await screen.findByText("Póliza del acuse · AS-1")).toBeVisible();
 expect(mock.invoke).toHaveBeenCalledWith("librepaq-sync",{body:{id,org:"org-A",action:"sale"},signal:expect.any(AbortSignal)});
 expect(screen.getByText("Ver venta")).toHaveAttribute("href","/contabilidad/librepaq?evento="+id);
 fireEvent.click(screen.getByText("Pagos y complementos (1)"));
 expect(screen.getByText("Ver complemento (REP)")).toBeVisible();
 expect(screen.getByText(/sin repetir el movimiento bancario/)).toBeVisible();
});
it("no conserva datos del cliente al pasar a una empresa independiente",async()=>{
 mock.invoke.mockResolvedValueOnce({data:{linked:true,events:[],draftIssue:"Falta la paridad."}})
  .mockResolvedValueOnce({data:{linked:false,events:[]}});
 const update=setup();
 expect(await screen.findByText(/Falta la paridad/)).toBeVisible();
 mock.org="org-B";update();
 expect(screen.queryByText(/Falta la paridad/)).toBeNull();
});
it("prioriza la fecha de baja y no interpreta un vínculo como propuesta aprobada",()=>{
 expect(diagnosis({...item,state:"cancelled"})).toMatch(/fecha de baja/);
 expect(diagnosis({...item,status:"linked",polizaId:null})).toMatch(/Confirma la póliza/);
 expect(diagnosis({...item,status:"approved",polizaId:"X"})).toBeNull();
 expect(diagnosis(item)).toMatch(/tipo de cambio/);
});
