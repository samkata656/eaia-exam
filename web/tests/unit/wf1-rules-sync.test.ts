/**
 * WF-1 has no Code nodes: the live policy is the `Pick rule` + `Map outcome` Set-node expressions in
 * n8n/workflows/wf1-intake-triage.json. n8n/lib/rules.js is the readable reference spec (rules.test.ts).
 * This test evaluates the REAL workflow expressions and checks they agree with rules.js for every
 * combination of signals, so the two can never silently diverge.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const rules = require("../../../n8n/lib/rules.js");

type Node = { name: string; parameters: { assignments: { assignments: { name: string; value: string }[] } } };
const wf = JSON.parse(readFileSync(new URL("../../../n8n/workflows/wf1-intake-triage.json", import.meta.url), "utf8")) as { nodes: Node[] };

/** Turn a Set-node assignment `={{ expr }}` into a JS function of $json. */
function expr(nodeName: string, field: string): (json: Record<string, unknown>) => unknown {
  const node = wf.nodes.find((n) => n.name === nodeName);
  if (!node) throw new Error(`WF-1 node "${nodeName}" not found`);
  const a = node.parameters.assignments.assignments.find((x) => x.name === field);
  if (!a) throw new Error(`WF-1 node "${nodeName}" has no field "${field}"`);
  const body = a.value.replace(/^=\{\{/, "").replace(/\}\}$/, "");
  return new Function("$json", `return (${body});`) as (json: Record<string, unknown>) => unknown;
}

const pickNode = wf.nodes.find((n) => n.name.startsWith("Pick rule"))!.name;
const baseRule = expr(pickNode, "base_rule");
const rule = expr(pickNode, "rule");
const status = expr("Map outcome", "status");
const urgency = expr("Map outcome", "urgency");
const finalReply = expr("Map outcome", "final_reply");

/** Run the workflow's policy nodes exactly as n8n does: Collect signals → Pick rule → Map outcome. */
function workflowDecide(s: Record<string, unknown>) {
  const picked = { ...s, base_rule: baseRule(s) };
  const withRule = { ...picked, rule: rule(picked) };
  return { rule: withRule.rule, status: status(withRule), urgency: urgency(withRule), autoSend: finalReply({ ...withRule, draft: "draft" }) !== "" };
}

const NOW = new Date("2026-11-28T10:00:00Z");
const day = 86_400_000;
const depts = ["Technical support", "Returns & refunds", "Shipping & delivery", "Billing & invoices", "Other"];
const sentiments = [
  { label: "Neutral", strength: 0.2, confidence: 0.8 },
  { label: "Negative", strength: 0.5, confidence: 0.9 },
  { label: "Negative", strength: 0.85, confidence: 0.9 },
];
const orders = [
  { days: 5, amount: 39.8 },
  { days: 12, amount: 149 },
  { days: 30, amount: 100 },
  { days: 45, amount: 129 },
  { days: 913, amount: 199 }, // ~30 months
];

describe("WF-1 Set-node policy == n8n/lib/rules.js", () => {
  const cases: [string, Record<string, unknown>][] = [];
  for (const o of orders)
    for (const dept of depts)
      for (const sent of sentiments)
        for (const refund of [false, true])
          for (const defect of [false, true])
            for (const answered of [false, true])
              for (const injection of [false, true])
                cases.push([`${o.days}d €${o.amount} ${dept} ${sent.label}${sent.strength} r${+refund} d${+defect} a${+answered} i${+injection}`, { o, dept, sent, refund, defect, answered, injection }]);

  it(`agrees on all ${cases.length} signal combinations`, () => {
    for (const [label, c] of cases) {
      const { o, dept, sent, refund, defect, answered, injection } = c as {
        o: { days: number; amount: number }; dept: string; sent: { label: string; strength: number; confidence: number };
        refund: boolean; defect: boolean; answered: boolean; injection: boolean;
      };
      const order = { customerEmail: "x@y.z", purchasedAt: new Date(NOW.getTime() - o.days * day).toISOString(), amountEur: o.amount };
      const ref = rules.decide({
        order, now: NOW.toISOString(), department: dept, sentiment: sent,
        injection: { detected: injection, reason: "test" },
        ai: { refund_requested: refund, defect_reported: defect, answer_found_in_kb: answered },
      });
      // what the `Collect signals` node produces (facts come from SQL in WF-1, from orderFacts() here)
      const signals = {
        injection, ai_error: false, refund, defect, answered, department: dept,
        // on the injection path WF-1 stops before Sentiment Analysis runs, so there is no sentiment signal
        sentiment: injection ? "" : sent.label, strong_negative: injection ? false : rules.isStrongNegative(sent),
        within_return_window: ref.facts.withinReturnWindow, warranty_active: ref.facts.warrantyActive,
        amount_eur: o.amount, days_since_purchase: ref.facts.daysSincePurchase, warranty_until: ref.facts.warrantyUntil,
        injection_reason: "test", ai_error_node: "", draft: "draft",
      };
      const got = workflowDecide(signals);
      expect({ label, ...got }).toEqual({ label, rule: ref.rule, status: ref.status, urgency: ref.urgency, autoSend: ref.autoSend });
    }
  });

  it("AI failure → AI_ERROR, Manual review, never auto-sent", () => {
    const got = workflowDecide({ injection: false, ai_error: true, refund: true, defect: false, answered: true, department: "Returns & refunds", sentiment: "Neutral", strong_negative: false, within_return_window: true, warranty_active: true, amount_eur: 20 });
    expect(got).toMatchObject({ rule: "AI_ERROR", status: "Manual review", autoSend: false });
  });
});
