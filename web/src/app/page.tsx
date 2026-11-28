import { CustomerShell } from "@/components/customer/CustomerShell";
import { SupportForm } from "@/components/customer/SupportForm";
import { t } from "@/lib/i18n";
import { getLang } from "@/lib/lang-server";
import { turnstileSiteKey } from "@/lib/turnstile";

export default async function SupportPage() {
  const lang = await getLang();
  const d = t(lang);
  return (
    <CustomerShell lang={lang} active="support">
      <section className="mx-auto grid max-w-6xl gap-10 px-4 py-10 sm:px-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16 lg:py-20">
        <div className="lg:pt-8">
          <p className="eyebrow">{d.heroEyebrow}</p>
          <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-5xl">{d.heroTitle}</h1>
          <p className="mt-5 max-w-md text-[16px] text-ch-300">{d.heroLead}</p>
        </div>
        <div className="xl:px-10 xl:py-8">
          <SupportForm lang={lang} turnstileSiteKey={turnstileSiteKey()} />
        </div>
      </section>
    </CustomerShell>
  );
}
