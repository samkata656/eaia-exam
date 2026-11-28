import { currentStaff } from "@/lib/staff";
import { subscribe } from "@/lib/realtime";

export const dynamic = "force-dynamic";

/** Server-Sent Events: live ticket changes for approved staff only. */
export async function GET(req: Request) {
  const staff = await currentStaff();
  if (!staff) return new Response("Unauthorized", { status: 401 });

  const enc = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream({
    start(controller) {
      const send = (event: string, data: unknown) => controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      send("ready", { ok: true });
      const unsub = subscribe((e) => send("ticket", e));
      const ping = setInterval(() => controller.enqueue(enc.encode(`: ping\n\n`)), 25_000);
      cleanup = () => {
        clearInterval(ping);
        unsub();
      };
      req.signal.addEventListener("abort", () => {
        cleanup();
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      });
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no", // keep NGINX from buffering the stream
    },
  });
}
