import { CTA_FINAL } from "../../routes/landingCopy";
import { ProbarDemoButton } from "@/features/marketing/components/ProbarDemoButton";
import { MarketingPrimaryCta } from "@/features/marketing/components/MarketingPrimaryCta";



export function LandingCtaFinal() {
  return (
    <section className="relative overflow-hidden bg-primary py-20 text-primary-foreground sm:py-24">
      <div className="relative mx-auto max-w-3xl px-4 text-center sm:px-6">
        <h2 className="text-balance text-3xl font-bold tracking-tight sm:text-4xl lg:text-5xl">
          {CTA_FINAL.title}
        </h2>
        <p className="mx-auto mt-5 max-w-xl text-section font-normal text-primary-foreground/80">
          {CTA_FINAL.desc}
        </p>
        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <MarketingPrimaryCta
            size="lg"
            className="bg-accent text-accent-foreground hover:bg-accent/90"
          />
          <ProbarDemoButton
            size="lg"
            variant="outline"
            className="border-primary-foreground/30 bg-transparent text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground"
          />
        </div>
      </div>
    </section>
  );
}
