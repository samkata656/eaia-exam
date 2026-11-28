"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { LANG_COOKIE, type Lang } from "@/lib/i18n";

function saveLang(l: Lang) {
  document.cookie = `${LANG_COOKIE}=${l}; path=/; max-age=31536000; samesite=lax`;
}

export function LangToggle({ lang }: { lang: Lang }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const set = (l: Lang) => {
    saveLang(l);
    start(() => router.refresh());
  };
  return (
    <div role="group" aria-label="Language" className="ml-1 flex rounded-md border border-ch-700 p-0.5 font-mono text-xs" aria-busy={pending}>
      {(["bg", "en"] as const).map((l) => (
        <button
          key={l}
          type="button"
          onClick={() => set(l)}
          aria-pressed={lang === l}
          className={`min-h-9 min-w-10 rounded px-2 uppercase transition-colors ${lang === l ? "bg-ch-800 text-paper" : "text-ch-300 hover:text-paper"}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
