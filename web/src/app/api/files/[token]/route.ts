import { currentStaff } from "@/lib/staff";
import { readPhoto, verifyPhotoToken } from "@/lib/uploads";

/** Staff only: serve a customer photo through a short-lived signed URL (private storage, no public reads). */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  if (!(await currentStaff())) return new Response("Unauthorized", { status: 401 });
  const { token } = await ctx.params;
  const name = verifyPhotoToken(token);
  if (!name) return new Response("Link expired", { status: 403 });
  const file = await readPhoto(name);
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(file.data), {
    headers: {
      "Content-Type": file.mime,
      "Cache-Control": "private, max-age=300",
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
