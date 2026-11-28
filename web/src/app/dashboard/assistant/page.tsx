import type { Metadata } from "next";
import { AssistantChat } from "@/components/staff/AssistantChat";
import { requireStaff } from "@/lib/staff";

export const metadata: Metadata = { title: "Assistant" };

export default async function AssistantPage() {
  await requireStaff("manager");
  return (
    <main className="mx-auto max-w-3xl px-4 py-6 sm:px-6 sm:py-8">
      <p className="eyebrow">Manager only</p>
      <h1 className="mt-1 text-2xl font-bold sm:text-3xl">Support assistant</h1>
      <p className="mt-2 mb-6 text-sm text-ch-300">
        Ask about tickets and orders in plain language. The assistant queries the database read-only and remembers the last few messages.
      </p>
      <AssistantChat />
    </main>
  );
}
