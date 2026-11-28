import type { Metadata } from "next";
import { CustomerShell } from "@/components/customer/CustomerShell";
import { TrackForm } from "@/components/customer/TrackForm";
import { t } from "@/lib/i18n";
import { getLang } from "@/lib/lang-server";
import { turnstileSiteKey } from "@/lib/turnstile";
import { TICKET_NO_RE } from "@/lib/validation";

export const metadata: Metadata = { title: "Track" };

export default async function TrackPage({ searchParams }: { searchParams: Promise<{ ticket?: string }> }) {
  const lang = await getLang();
  const d = t(lang);
  const { ticket } = await searchParams;
  const initial = ticket && TICKET_NO_RE.test(ticket) ? ticket : "";
  return (
    <CustomerShell lang={lang} active="track">
      <section className="mx-auto max-w-3xl px-4 py-10 sm:px-6 lg:py-20">
        <p className="eyebrow">{d.navTrack}</p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">{d.trackTitle}</h1>
        <p className="mt-4 mb-8 text-ch-300">{d.trackLead}</p>
        <TrackForm lang={lang} initialTicket={initial} turnstileSiteKey={turnstileSiteKey()} />
      </section>
    </CustomerShell>
  );
}
