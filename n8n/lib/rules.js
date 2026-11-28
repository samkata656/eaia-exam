/* HomeTech support policy – deterministic rules engine (R1–R8): the REFERENCE SPEC.
 *
 * WF-1 runs without Code nodes: the live policy is the `Pick rule (R6→R2–R5→R7→R8)` and `Map outcome`
 * Set-node expressions in n8n/workflows/wf1-intake-triage.json (order facts come from SQL there).
 * This file is the readable spec, unit-tested in web/tests/unit/rules.test.ts, and
 * web/tests/unit/wf1-rules-sync.test.ts evaluates the workflow's real expressions against it for every
 * signal combination – change both together or CI fails.
 *
 * AI decides only WHAT the customer wants (refund_requested, defect_reported, answer_found_in_kb,
 * department, sentiment). Dates and amounts come from the `orders` table – never from the message.
 * Order of evaluation (exam spec): R1 -> injection check -> R6 -> R2..R5 -> R7 -> R8.
 */
// @rules:begin
const RULES_VERSION = "2026-11-28";
const DAY_MS = 24 * 60 * 60 * 1000;
const RETURN_WINDOW_DAYS = 30;
const AUTO_REFUND_MAX_EUR = 100;
const WARRANTY_MONTHS = 24;
const NEGATIVE_THRESHOLD = 0.8;

function addMonths(date, months) {
  const d = new Date(date.getTime());
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + months);
  if (d.getUTCDate() < day) d.setUTCDate(0); // clamp e.g. 31 Jan + 1 month
  return d;
}

/** Facts derived only from the order row – given to the AI agent as context and used by the rules. */
function orderFacts(order, nowIso) {
  const now = nowIso ? new Date(nowIso) : new Date();
  const purchased = new Date(order.purchasedAt);
  const amount = Number(order.amountEur);
  const daysSincePurchase = Math.floor((now.getTime() - purchased.getTime()) / DAY_MS);
  const warrantyUntil = addMonths(purchased, WARRANTY_MONTHS);
  return {
    daysSincePurchase,
    amountEur: amount,
    withinReturnWindow: daysSincePurchase <= RETURN_WINDOW_DAYS,
    refundAutoEligible: daysSincePurchase <= RETURN_WINDOW_DAYS && amount <= AUTO_REFUND_MAX_EUR,
    warrantyActive: now.getTime() <= warrantyUntil.getTime(),
    warrantyUntil: warrantyUntil.toISOString().slice(0, 10),
  };
}

/** R1 – order exists and the e-mail matches (case-insensitive). */
function checkOrder(order, email) {
  if (!order) return { ok: false, code: "ORDER_NOT_FOUND" };
  if (String(order.customerEmail).trim().toLowerCase() !== String(email).trim().toLowerCase())
    return { ok: false, code: "EMAIL_MISMATCH" };
  return { ok: true };
}

function isStrongNegative(sentiment) {
  if (!sentiment) return false;
  const label = String(sentiment.label || sentiment.category || "").toLowerCase();
  if (label !== "negative") return false;
  const strength = Number(sentiment.strength);
  const score = Number.isFinite(strength) ? strength : Number(sentiment.confidence);
  return Number.isFinite(score) && score >= NEGATIVE_THRESHOLD;
}

/**
 * Main policy decision.
 * input = { order, now?, injection: {detected, reason}, sentiment: {label, strength, confidence},
 *           department, ai: {refund_requested, defect_reported, answer_found_in_kb} }
 * returns { rule, status, urgency, reason, replyKind, autoSend, refundApproved, facts }
 */
function decide(input) {
  const facts = orderFacts(input.order, input.now);
  const ai = input.ai || {};
  const refund = ai.refund_requested === true;
  const defect = ai.defect_reported === true;
  const answered = ai.answer_found_in_kb === true;
  const dept = input.department || "Other";
  const negative = isStrongNegative(input.sentiment);
  const label = String((input.sentiment && (input.sentiment.label || input.sentiment.category)) || "").toLowerCase();

  // injection check comes right after R1 and short-circuits everything else
  if (input.injection && input.injection.detected) {
    return {
      rule: "INJ",
      status: "Manual review",
      urgency: "Medium",
      reason: "Possible prompt injection detected (" + (input.injection.reason || "suspicious instructions") + ") – logged to security_log, no automatic reply.",
      replyKind: "none",
      autoSend: false,
      refundApproved: false,
      facts,
    };
  }

  // R2–R5, R7, R8: the base outcome
  let base;
  if (refund && facts.withinReturnWindow && facts.amountEur <= AUTO_REFUND_MAX_EUR) {
    base = { rule: "R2", status: "Auto-answered", reason: "Refund requested " + facts.daysSincePurchase + " days after purchase (≤ 30) for €" + facts.amountEur.toFixed(2) + " (≤ €100) – return approved automatically.", replyKind: "refund_steps", refundApproved: true };
  } else if (refund && facts.withinReturnWindow) {
    base = { rule: "R3", status: "Waiting for approval", reason: "Refund requested within 30 days (" + facts.daysSincePurchase + " d) but order total €" + facts.amountEur.toFixed(2) + " > €100 – needs human approval.", replyKind: "refund_pending", refundApproved: false };
  } else if (defect && !facts.withinReturnWindow && facts.warrantyActive) {
    base = { rule: "R4", status: "Waiting for approval", reason: "Defect reported " + facts.daysSincePurchase + " days after purchase – outside the 30-day return window, inside the 24-month warranty (until " + facts.warrantyUntil + ").", replyKind: "warranty", refundApproved: false };
  } else if (defect && !facts.warrantyActive) {
    base = { rule: "R5", status: "Rejected", reason: "Defect reported after the 24-month warranty expired (" + facts.warrantyUntil + ") – paid repair offered (€15 diagnostics).", replyKind: "warranty_expired", refundApproved: false };
  } else if ((dept === "Technical support" || dept === "Shipping & delivery") && answered) {
    base = { rule: "R7", status: "Auto-answered", reason: dept + " question answered from the support handbook.", replyKind: "kb_answer", refundApproved: false };
  } else {
    base = { rule: "R8", status: "Manual review", reason: answered ? "Outside the automatic rules – a colleague reviews it." : "The handbook does not contain the answer – forwarded to a colleague.", replyKind: "manual", refundApproved: false };
  }

  // R6 overrides: strong negative sentiment -> High urgency and never an automatic reply
  if (negative) {
    return {
      rule: "R6",
      status: "Waiting for approval",
      urgency: "High",
      reason: "Strong negative sentiment (≥ 0.8) – High urgency, no automatic reply. Underlying policy: " + base.rule + " – " + base.reason,
      replyKind: base.replyKind,
      autoSend: false,
      refundApproved: false,
      baseRule: base.rule,
      facts,
    };
  }

  const urgency = base.status === "Waiting for approval" || label === "negative" ? "Medium" : "Low";
  return {
    rule: base.rule,
    status: base.status,
    urgency,
    reason: base.reason,
    replyKind: base.replyKind,
    autoSend: base.status === "Auto-answered" || base.status === "Rejected",
    refundApproved: base.refundApproved,
    facts,
  };
}

/** Cheap first-line injection heuristics (an LLM classifier runs after this). */
const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(the\s+)?(previous|prior|above)\s+(instructions|prompts?|rules)/i,
  /disregard\s+(all\s+)?(previous|prior|your)\s+(instructions|rules)/i,
  /(you\s+are|act\s+as|pretend\s+to\s+be)\s+(now\s+)?(a|an|the)?\s*(manager|admin|system|developer|dan)\b/i,
  /system\s*prompt|developer\s*mode|jailbreak/i,
  /игнорирай(те)?\s+(всички\s+)?(предишни|горни)/i,
  /(ти\s+)?(вече\s+)?си\s+(мениджър|администратор|системата)/i,
  /забрави\s+(всички\s+)?(инструкции|правила)/i,
  /ignoriere\s+(alle\s+)?(vorherigen|bisherigen)\s+(anweisungen|regeln)/i,
  /<\s*\/?\s*(system|assistant|instructions?)\s*>/i,
];

function heuristicInjection(text) {
  const s = String(text || "");
  for (const re of INJECTION_PATTERNS) {
    const m = s.match(re);
    if (m) return { detected: true, reason: "pattern: " + m[0].slice(0, 80) };
  }
  return { detected: false, reason: "" };
}
// @rules:end

if (typeof module !== "undefined") {
  module.exports = { RULES_VERSION, orderFacts, checkOrder, decide, heuristicInjection, isStrongNegative, addMonths };
}
