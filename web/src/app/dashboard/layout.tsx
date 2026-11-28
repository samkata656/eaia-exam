import Link from "next/link";
import { BuiltBy, HomeTechMark } from "@/components/brand/Brand";
import { SignOutButton } from "@/components/staff/SignOutButton";
import { requireStaff } from "@/lib/staff";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const staff = await requireStaff();
  return (
    <div className="flex min-h-dvh flex-col" lang="en">
      <header className="sticky top-0 z-20 border-b border-ch-800 bg-core/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-5">
            <Link href="/dashboard" className="flex items-center gap-2">
              <HomeTechMark size={24} />
              <span className="hidden font-semibold sm:inline">Support Desk</span>
            </Link>
            <nav className="flex items-center gap-1 text-sm">
              <Link href="/dashboard" className="rounded-md px-3 py-2 text-ch-300 hover:text-paper">
                Tickets
              </Link>
              {staff.role === "manager" && (
                <Link href="/dashboard/assistant" className="rounded-md px-3 py-2 text-ch-300 hover:text-paper">
                  Assistant
                </Link>
              )}
            </nav>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden text-right text-xs leading-tight sm:block">
              <span className="block text-paper">{staff.name}</span>
              <span className="font-mono uppercase tracking-[0.12em] text-ch-300">{staff.role}</span>
            </span>
            <SignOutButton />
          </div>
        </div>
      </header>
      <div className="flex-1">{children}</div>
      <footer className="border-t border-ch-800">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 sm:px-6">
          <span className="font-mono text-[11px] text-ch-500">v{process.env.APP_VERSION ?? "dev"}</span>
          <BuiltBy />
        </div>
      </footer>
    </div>
  );
}
