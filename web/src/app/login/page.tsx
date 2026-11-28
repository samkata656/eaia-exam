import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BuiltBy, HomeTechMark } from "@/components/brand/Brand";
import { LoginForm } from "@/components/staff/LoginForm";
import { currentStaff, isLoggedInButNotStaff } from "@/lib/staff";

export const metadata: Metadata = { title: "Staff login" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await currentStaff()) redirect("/dashboard");
  const notStaff = await isLoggedInButNotStaff();
  const { next } = await searchParams;
  const safeNext = next && next.startsWith("/dashboard") ? next : "/dashboard";
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-2.5">
          <HomeTechMark />
          <span className="font-semibold">HomeTech Support Desk</span>
        </div>
        <p className="eyebrow">Staff only</p>
        <h1 className="mt-2 mb-6 text-2xl font-bold">Sign in to the dashboard</h1>
        <LoginForm next={safeNext} notStaff={notStaff} />
      </div>
      <div className="mt-16">
        <BuiltBy />
      </div>
    </main>
  );
}
