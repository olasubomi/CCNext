"use strict";

const { readFileSync } = require("node:fs");
const { API, readAccounts } = require("./staging-login.cjs");
const { backendRef, read, onAccountApi, RECOVERY_RUN, PURCHASE } = require("./staging-purchase-smoke.cjs");
const { hasFixture } = require("./staging-stripe-attestation.cjs");

const sessionStatuses = new Set(["open", "complete", "expired"]);
const paymentStatuses = new Set(["paid", "unpaid", "no_payment_required"]);
const intentStatuses = new Set([
  "none", "requires_payment_method", "requires_confirmation", "requires_action", "processing",
  "requires_capture", "canceled", "succeeded",
]);
const existingCheckoutStatuses = new Set(["PAYMENT_PENDING", "PAYMENT_VERIFIED", "PAYMENT_FAILED", "REFUNDED", "CANCELLED"]);
const providerFields = ["session_status", "payment_status", "intent_status", "has_payment_error"];

let phase = "workflow_identity";
function requireCheck(condition) {
  if (!condition) throw new Error("provider_status_guard");
}
function report(fields) {
  const result = Object.entries(fields).map(([key, value]) => key + "=" + value).join(" ");
  console.log("::notice file=qa/staging-stripe-provider-status.cjs,title=Staging Stripe provider status::" + result);
}

function providerFacts(payload) {
  const object = payload && typeof payload === "object" && !Array.isArray(payload);
  const intent = payload?.intent_status === null ? "none" : payload?.intent_status;
  const checks = {
    exact_shape: !!object && Object.keys(payload).length === providerFields.length &&
      providerFields.every(field => Object.hasOwn(payload, field)),
    session_status_valid: sessionStatuses.has(payload?.session_status),
    payment_status_valid: paymentStatuses.has(payload?.payment_status),
    intent_status_valid: intentStatuses.has(intent),
    payment_error_flag_valid: typeof payload?.has_payment_error === "boolean",
  };
  if (!Object.values(checks).every(Boolean)) {
    report(checks);
    requireCheck(false);
  }
  return {
    session_status: payload.session_status,
    payment_status: payload.payment_status,
    intent_status: intent,
    has_payment_error: payload.has_payment_error,
  };
}

async function inspect(customer, metadataToken, backendSha) {
  phase = "verified_backend_pin";
  requireCheck(typeof backendSha === "string" && /^[a-f0-9]{40}$/.test(backendSha) &&
    await backendRef(metadataToken) === backendSha);
  phase = "verified_customer";
  await onAccountApi(null, customer, async token => {
    phase = "exact_pickup_quote";
    const quote = await read(API + "/api/order/checkout/quote", { method: "POST", body: PURCHASE });
    requireCheck(hasFixture(quote) && /^[a-f0-9]{64}$/.test(quote.quote_hash || ""));
    phase = "resume_only_replacement_checkout";
    const saved = await read(API + "/api/order/createOrder", {
      method: "POST", token, retryKey: "staging-pickup-" + RECOVERY_RUN + "-replacement-1",
      body: { ...PURCHASE, quote_hash: quote.quote_hash, resume_only: true },
    });
    requireCheck(hasFixture(saved) && /^[a-f0-9]{24}$/.test(saved.id || "") && existingCheckoutStatuses.has(saved.status));
    phase = "read_provider_status_once";
    requireCheck(await backendRef(metadataToken) === backendSha);
    const body = await read(API + "/api/order/checkout/" + saved.id + "/provider-status", {
      token, dependency: "Staging provider status",
    });
    const facts = providerFacts(body);
    requireCheck(await backendRef(metadataToken) === backendSha);
    requireCheck(Array.isArray(saved.orders));
    report({ stored_checkout_status: saved.status, supplier_orders: saved.orders.length, ...facts });
  });
}

async function main() {
  const metadataToken = process.env.QA_GITHUB_METADATA_TOKEN;
  delete process.env.QA_GITHUB_METADATA_TOKEN;
  const customer = readAccounts().find(account => account.name === "Customer");
  requireCheck(process.env.GITHUB_ACTIONS === "true" && process.env.GITHUB_REPOSITORY === "olasubomi/CCNext" &&
    process.env.GITHUB_REF === "refs/heads/qa/staging-stripe-provider-status" && metadataToken);
  const config = JSON.parse(readFileSync("qa/staging-stripe-provider-status.json", "utf8"));
  await inspect(customer, metadataToken, config.backendSha);
}

if (require.main === module) {
  main().catch(error => {
    const status = Number.isInteger(error?.status) && error.status >= 100 && error.status <= 599 ? error.status : 0;
    console.error("::error file=qa/staging-stripe-provider-status.cjs,title=Staging Stripe provider status::blocked_phase=" + phase + " http=" + status);
    process.exitCode = 1;
  });
}
module.exports = { inspect, providerFacts };
