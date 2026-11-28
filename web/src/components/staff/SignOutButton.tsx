"use client";

import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";

export function SignOutButton() {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={async () => {
        await authClient.signOut();
        router.replace("/login");
        router.refresh();
      }}
      className="min-h-9 rounded-md border border-ch-700 px-3 text-xs text-ch-300 hover:border-ch-500 hover:text-paper"
    >
      Sign out
    </button>
  );
}
