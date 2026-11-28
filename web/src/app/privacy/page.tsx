import type { Metadata } from "next";
import { CustomerShell } from "@/components/customer/CustomerShell";
import { getLang } from "@/lib/lang-server";

export const metadata: Metadata = { title: "Privacy" };

const ADDENDUM = "https://www.cloudflare.com/turnstile-privacy-policy/";

const A = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="text-signal-blue hover:underline">
    {children}
  </a>
);

export default async function PrivacyPage() {
  const lang = await getLang();
  return (
    <CustomerShell lang={lang} active="none">
      <article className="mx-auto max-w-3xl space-y-6 px-4 py-10 text-[15px] leading-relaxed sm:px-6 lg:py-16">
        {lang === "bg" ? (
          <>
            <p className="eyebrow">Поверителност</p>
            <h1 className="text-3xl font-bold tracking-tight">Политика за поверителност</h1>
            <p className="text-ch-300">HomeTech Support Desk е демонстрационен проект (Proof of Concept). Тази страница описва какви данни обработва формата за поддръжка.</p>
            <h2 className="pt-2 text-lg font-semibold">Какви данни събираме</h2>
            <p>Име, имейл, номер на поръчка, текста на запитването и снимка, ако прикачите такава. Използваме ги само за да отговорим на запитването ви. Данните се пазят на наш сървър в ЕС.</p>
            <h2 className="pt-2 text-lg font-semibold">Обработка с AI</h2>
            <p>Текстът на запитването (и описание на снимката) се изпраща към OpenAI, за да се класифицира и да се подготви чернова на отговор. Решенията за връщане на пари и гаранция се вземат по фиксирани правила, а не от AI.</p>
            <h2 className="pt-2 text-lg font-semibold">Защита от ботове – Cloudflare Turnstile</h2>
            <p>
              Формите са защитени с Cloudflare Turnstile, който проверява дали заявката идва от човек. При тази проверка Cloudflare обработва
              технически данни за браузъра и устройството ви. Повече информация: <A href={ADDENDUM}>Cloudflare Turnstile Privacy Addendum</A>.
            </p>
            <h2 className="pt-2 text-lg font-semibold">Контакт</h2>
            <p>За въпроси или изтриване на данни: support@hometech.example.</p>
          </>
        ) : (
          <>
            <p className="eyebrow">Privacy</p>
            <h1 className="text-3xl font-bold tracking-tight">Privacy Policy</h1>
            <p className="text-ch-300">HomeTech Support Desk is a demonstration project (proof of concept). This page explains what data the support form processes.</p>
            <h2 className="pt-2 text-lg font-semibold">What we collect</h2>
            <p>Your name, email, order number, the text of your request and a photo if you attach one. We use them only to answer your request. The data is stored on our own server in the EU.</p>
            <h2 className="pt-2 text-lg font-semibold">AI processing</h2>
            <p>The request text (and a description of the photo) is sent to OpenAI to classify it and draft a reply. Refund and warranty decisions are made by fixed rules, not by the AI.</p>
            <h2 className="pt-2 text-lg font-semibold">Bot protection – Cloudflare Turnstile</h2>
            <p>
              Our forms are protected by Cloudflare Turnstile, which checks that a request comes from a person. During this check Cloudflare
              processes technical information about your browser and device. Learn more in the <A href={ADDENDUM}>Cloudflare Turnstile Privacy Addendum</A>.
            </p>
            <h2 className="pt-2 text-lg font-semibold">Contact</h2>
            <p>Questions or data deletion: support@hometech.example.</p>
          </>
        )}
      </article>
    </CustomerShell>
  );
}
