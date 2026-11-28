// Minimal stand-in for n8n in CI smoke tests: checks the Header Auth secret and returns
// the same shapes WF-1 returns. No AI, no database writes.
import { createServer } from "node:http";

const PORT = Number(process.env.STUB_N8N_PORT || 5679);
const HEADER = (process.env.N8N_WEBHOOK_HEADER_NAME || "X-HomeTech-Key").toLowerCase();
const SECRET = process.env.N8N_WEBHOOK_SECRET || "ci-webhook-secret";
let n = 900000;

createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const send = (code, obj) => {
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(JSON.stringify(obj));
    };
    if (req.headers[HEADER] !== SECRET) return send(403, { message: "Authorization data is wrong!" });
    if (req.url === "/webhook/ht-intake") {
      const b = JSON.parse(body || "{}");
      if (b.orderNo !== "HT-10421" || b.email !== "maria.petrova@example.com") return send(422, { ok: false, code: "EMAIL_MISMATCH" });
      return send(201, { ok: true, ticketNo: `TCK-${++n}`, urgent: false });
    }
    if (req.url === "/healthz") return send(200, { status: "ok" });
    send(404, { message: "not found" });
  });
}).listen(PORT, () => console.log(`stub n8n on :${PORT}`));
