import Link from "next/link";
import { BuiltBy, HomeTechMark } from "@/components/brand/Brand";
import { t, type Lang } from "@/lib/i18n";
import { LangToggle } from "./LangToggle";

export function CustomerShell({ lang, active, children }: { lang: Lang; active: "support" | "track" | "none"; children: React.ReactNode }) {
  const d = t(lang);
  const link = (href: string, label: string, on: boolean) => (
    <Link
      href={href}
      aria-current={on ? "page" : undefined}
      className={`rounded-md px-3 py-2 text-sm font-normal transition-colors ${on ? "text-paper" : "text-ch-300 hover:text-paper"}`}
    >
      {label}
    </Link>
  );
  return (
    <div className="flex min-h-dvh flex-col" lang={lang}>
      <header className="border-b border-ch-800">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link href="/" className="flex min-w-0 items-center gap-2.5">
            <HomeTechMark />
            <span className="truncate font-semibold tracking-tight">{d.brand}</span>
          </Link>
          <nav className="flex items-center gap-1">
            <span className="hidden sm:flex">
              {link("/", d.navSupport, active === "support")}
              {link("/track", d.navTrack, active === "track")}
            </span>
            <LangToggle lang={lang} />
          </nav>
        </div>
        <div className="flex border-t border-ch-800 px-2 sm:hidden">
          {link("/", d.navSupport, active === "support")}
          {link("/track", d.navTrack, active === "track")}
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t border-ch-800">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-4 py-6 sm:flex-row sm:items-center sm:px-6">
          <p className="font-mono text-xs text-ch-300">
            support@hometech.example · {d.footerHours} ·{" "}
            <Link href="/privacy" className="underline-offset-2 hover:text-paper hover:underline">
              {d.privacy}
            </Link>{" "}
            ·{" "}
            <Link href="/login" className="underline-offset-2 hover:text-paper hover:underline">
              {d.staffLogin}
            </Link>
          </p>
          <BuiltBy />
        </div>
      </footer>
    </div>
  );
}
