import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RuleBadge, StatusBadge, UrgencyBadge } from "@/components/staff/Badges";
import { TicketActions } from "@/components/staff/TicketActions";
import { requireStaff } from "@/lib/staff";
import { getTicket } from "@/lib/tickets";
import { signPhotoUrl } from "@/lib/uploads";
import { TICKET_NO_RE } from "@/lib/validation";

export async function generateMetadata({ params }: { params: Promise<{ no: string }> }): Promise<Metadata> {
  return { title: (await params).no };
}

const fmt = (d: Date | string | null | undefined) =>
  d ? new Date(d).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Sofia" }) : "—";

export default async function TicketPage({ params }: { params: Promise<{ no: string }> }) {
  await requireStaff();
  const { no } = await params;
  if (!TICKET_NO_RE.test(no)) notFound();
  const data = await getTicket(no);
  if (!data) notFound();
  const { ticket: t, order, security, daysSincePurchase: days } = data;
  const photoUrl = t.photoPath ? signPhotoUrl(t.photoPath) : null;

  return (
    <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
      <Link href="/dashboard" className="text-sm text-ch-300 hover:text-paper">
        ← All tickets
      </Link>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <h1 className="font-mono text-2xl sm:text-3xl">{t.ticketNo}</h1>
        <StatusBadge status={t.status} />
        <UrgencyBadge urgency={t.urgency} />
        <RuleBadge rule={t.policyRule} />
      </div>
      <p className="mt-1 text-sm text-ch-300">
        {t.customerName} · {t.customerEmail} · filed {fmt(t.createdAt)}
      </p>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          {security.length > 0 && (
            <section className="rounded-[14px] border border-err/50 bg-err/10 p-4">
              <p className="eyebrow text-err">Security log</p>
              {security.map((s) => (
                <p key={s.id} className="mt-1 text-sm">
                  <span className="font-mono text-xs text-ch-300">{fmt(s.createdAt)} · {s.sourceField} · {s.detector}</span>
                  <br />
                  {s.reason}
                </p>
              ))}
            </section>
          )}

          <Card title="Customer message" eyebrow={t.language ? `language: ${t.language}` : undefined}>
            <p className="whitespace-pre-line text-[15px] leading-relaxed">{t.message}</p>
          </Card>

          {(photoUrl || t.photoDescription) && (
            <Card title="Photo">
              <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
                {photoUrl && (
                  // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL, not optimisable
                  <img src={photoUrl} alt="Customer photo" className="aspect-square w-full rounded-lg border border-ch-700 object-cover" />
                )}
                <div>
                  <p className="eyebrow">AI description</p>
                  <p className="mt-1 text-sm">{t.photoDescription ?? "—"}</p>
                </div>
              </div>
            </Card>
          )}

          <Card title="AI summary">
            <p className="text-[15px]">{t.aiSummary ?? "—"}</p>
          </Card>

          <TicketActions
            ticketNo={t.ticketNo}
            status={t.status}
            draft={t.aiDraft ?? ""}
            finalReply={t.finalReply}
            repliedAt={t.repliedAt ? t.repliedAt.toISOString() : null}
          />
        </div>

        <aside className="space-y-6">
          <Card title="Policy decision">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-ch-300">Rule</dt>
              <dd><RuleBadge rule={t.policyRule} /></dd>
              <dt className="text-ch-300">Reason</dt>
              <dd>{t.statusReason ?? "—"}</dd>
              <dt className="text-ch-300">Handled by</dt>
              <dd>{t.handledBy ?? "—"}</dd>
            </dl>
          </Card>
          <Card title="Triage">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-ch-300">Department</dt>
              <dd>{t.department ?? "—"}</dd>
              <dt className="text-ch-300">Sentiment</dt>
              <dd>
                {t.sentiment ?? "—"}
                {t.sentimentStrength != null && (
                  <span className="ml-2 font-mono text-xs text-ch-300">
                    strength {t.sentimentStrength.toFixed(2)} · conf {t.sentimentConfidence?.toFixed(2) ?? "—"}
                  </span>
                )}
              </dd>
              <dt className="text-ch-300">Urgency</dt>
              <dd><UrgencyBadge urgency={t.urgency} /></dd>
              <dt className="text-ch-300">Refund</dt>
              <dd>{t.refundRequested ? `requested${t.refundAmount ? ` · €${t.refundAmount}` : ""}` : "no"}</dd>
              <dt className="text-ch-300">In handbook</dt>
              <dd>{t.answerFoundInKb == null ? "—" : t.answerFoundInKb ? "yes" : "no"}</dd>
            </dl>
          </Card>
          {order && (
            <Card title="Order" eyebrow="from orders table">
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                <dt className="text-ch-300">Order</dt>
                <dd className="font-mono">{order.orderNo}</dd>
                <dt className="text-ch-300">Product</dt>
                <dd>{order.product}</dd>
                <dt className="text-ch-300">Purchased</dt>
                <dd>
                  {fmt(order.purchasedAt)} <span className="font-mono text-xs text-ch-300">({days} d ago)</span>
                </dd>
                <dt className="text-ch-300">Amount</dt>
                <dd className="font-mono">€{order.amountEur}</dd>
                <dt className="text-ch-300">Delivery</dt>
                <dd>{order.deliveryStatus}</dd>
              </dl>
            </Card>
          )}
        </aside>
      </div>
    </main>
  );
}

function Card({ title, eyebrow, children }: { title: string; eyebrow?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-[14px] border border-ch-800 bg-ch-900 p-4 sm:p-5">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {eyebrow && <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-ch-500">{eyebrow}</span>}
      </div>
      {children}
    </section>
  );
}
