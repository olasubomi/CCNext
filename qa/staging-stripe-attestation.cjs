"use strict";

const { API, readAccounts } = require("./staging-login.cjs");
const {
  backendRef, read, verifyPreSubmitFailure, onAccountApi, sandboxLocation,
  RECOVERY_RUN, PRE_SUBMIT_ATTEMPTS, PURCHASE, OFFER, TEST_PRICE,
} = require("./staging-purchase-smoke.cjs");

const PINNED_BACKEND = "1b9a757d06f951b225ff5433133fef89c7d4d7ed";
const priorAttempts = [...PRE_SUBMIT_ATTEMPTS, {
  run: "48718832320",
  head: "923931448f907660f15936a9bd3d070f18c09750",
  failure: "Stopped during Staging deployment and sandbox fixture. Unexpected HTTP 403.",
}, {
  run: "48719412693",
  head: "351f3701a95f54afa49620e5be334843f06b389e",
  failure: "Stopped during Verifying the visible Stripe test mode and amount before entering the card. A request or browser check failed.",
  requiresRecoveredCheckout: true,
}];

let phase = "workflow_identity";
function requireCheck(condition) {
  if (!condition) throw new Error("attestation_guard");
}
function report(fields) {
  const result = Object.entries(fields).map(([key, value]) => key + "=" + value).join(" ");
  console.log("::notice file=qa/staging-stripe-attestation.cjs,title=Staging Stripe attestation::" + result);
}
function hasFixture(fixture) {
  const supplier = fixture?.suppliers?.[0];
  const line = supplier?.line_items?.[0];
  return fixture?.currency === "USD" && fixture.total_cents === TEST_PRICE && fixture.fulfillment?.method === PURCHASE.method &&
    fixture.fulfillment.region === PURCHASE.region && Array.isArray(fixture.suppliers) && fixture.suppliers.length === 1 &&
    supplier?.store === OFFER.store && Array.isArray(supplier.line_items) && supplier.line_items.length === 1 &&
    line?.item === OFFER.item && line.quantity === 1;
}
function providerProof(payment) {
  let official = false;
  try { official = sandboxLocation(payment?.url).origin === "https://checkout.stripe.com"; }
  catch { /* Report the result as a boolean without exposing the provider response. */ }
  return {
    provider_sandbox_attested: payment?.sandbox === true,
    provider_exact_amount: payment?.amount_total === TEST_PRICE,
    provider_usd: payment?.currency === "usd",
    provider_official_origin: official,
  };
}

async function inspect(customer, metadataToken) {
  phase = "backend_pin";
  requireCheck(await backendRef(metadataToken) === PINNED_BACKEND);
  phase = "prior_pre_submit_proofs";
  await Promise.all(priorAttempts.map(attempt => verifyPreSubmitFailure(attempt, metadataToken)));
  phase = "verified_customer";
  await onAccountApi(null, customer, async token => {
    phase = "exact_pickup_quote";
    const quote = await read(API + "/api/order/checkout/quote", { method: "POST", body: PURCHASE });
    requireCheck(hasFixture(quote) && /^[a-f0-9]{64}$/.test(quote.quote_hash || ""));
    phase = "resume_only_checkout";
    const saved = await read(API + "/api/order/createOrder", {
      method: "POST", token, retryKey: "staging-pickup-" + RECOVERY_RUN,
      body: { ...PURCHASE, quote_hash: quote.quote_hash, resume_only: true },
    });
    const pending = saved?.status === "PAYMENT_PENDING" && saved.payment_configured === true &&
      /^[a-f0-9]{24}$/.test(saved.id || "") && hasFixture(saved);
    report({ existing_checkout_pending: pending });
    requireCheck(pending);
    phase = "existing_provider_attestation";
    requireCheck(await backendRef(metadataToken) === PINNED_BACKEND);
    // The deployed backend retrieves the existing Stripe session when the checkout is pending.
    const payment = await read(API + "/api/order/checkout/" + saved.id + "/payment", { method: "POST", token });
    const proof = providerProof(payment);
    report(proof);
    requireCheck(Object.values(proof).every(Boolean));
    requireCheck(await backendRef(metadataToken) === PINNED_BACKEND);
  });
  report({ attestation_completed: true });
}

async function main() {
  const metadataToken = process.env.QA_GITHUB_METADATA_TOKEN;
  delete process.env.QA_GITHUB_METADATA_TOKEN;
  const customer = readAccounts().find(account => account.name === "Customer");
  requireCheck(process.env.GITHUB_ACTIONS === "true" && process.env.GITHUB_REPOSITORY === "olasubomi/CCNext" &&
    process.env.GITHUB_REF === "refs/heads/qa/staging-stripe-attestation" && metadataToken);
  await inspect(customer, metadataToken);
}

if (require.main === module) {
  main().catch(error => {
    const status = Number.isInteger(error?.status) && error.status >= 100 && error.status <= 599 ? error.status : 0;
    console.error("::error file=qa/staging-stripe-attestation.cjs,title=Staging Stripe attestation::blocked_phase=" + phase + " http=" + status);
    process.exitCode = 1;
  });
}
module.exports = { inspect, hasFixture, providerProof };
