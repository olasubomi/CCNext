"use strict";

const { API, readAccounts } = require("./staging-login.cjs");
const { backendRef, read, onAccountApi, RECOVERY_RUN, PURCHASE, OFFER, TEST_PRICE } = require("./staging-purchase-smoke.cjs");
const { hasFixture } = require("./staging-stripe-attestation.cjs");

const PINNED_BACKEND = "1b9a757d06f951b225ff5433133fef89c7d4d7ed";
const checkoutStatuses = new Set(["DRAFT", "PAYMENT_PENDING", "PAYMENT_VERIFIED", "PAYMENT_FAILED", "CANCELLED", "REFUNDED"]);
const supplierStatuses = new Set(["AWAITING_ACCEPTANCE", "ACCEPTED", "READY", "FULFILLED", "CANCELLED", "REFUNDED"]);
let phase = "workflow_identity";
function requireCheck(condition) {
  if (!condition) throw new Error("observer_guard");
}

function storedOrders(receipt) {
  requireCheck(Array.isArray(receipt.orders) && receipt.orders.length <= 1 && receipt.orders.every(row =>
    row?.store === OFFER.store && /^[a-f0-9]{24}$/.test(row.id || "") && supplierStatuses.has(row.status)));
  return new Set(receipt.orders.map(row => row.id));
}

function orderFacts(receipt, queue) {
  requireCheck(Array.isArray(queue.orders) && queue.assigned === true && checkoutStatuses.has(receipt.status));
  const known = storedOrders(receipt);
  const exact = queue.orders.filter(row => known.has(row?.id));
  requireCheck(exact.length <= known.size && exact.every(row =>
    row.store_name === OFFER.storeName && row.method === PURCHASE.method && row.currency === "USD" &&
    row.total_cents === TEST_PRICE && supplierStatuses.has(row.status) && row.items?.length === 1 &&
    row.items[0]?.name === OFFER.name && row.items[0].quantity === 1));
  const receiptStatus = receipt.orders.map(row => row.status).join(",") || "NONE";
  const assignedStatus = exact.map(row => row.status).join(",") || "NONE";
  return {
    stored_checkout_status: receipt.status,
    stored_fixture_order_count: known.size,
    stored_fixture_order_statuses: receiptStatus,
    matching_assigned_order_count: exact.length,
    matching_assigned_order_statuses: assignedStatus,
  };
}

async function observe(customer, manager, metadataToken) {
  phase = "backend_pin";
  requireCheck(await backendRef(metadataToken) === PINNED_BACKEND);
  phase = "verified_customer";
  await onAccountApi(null, customer, async customerToken => {
    phase = "exact_pickup_quote";
    const quote = await read(API + "/api/order/checkout/quote", { method: "POST", body: PURCHASE });
    requireCheck(hasFixture(quote) && /^[a-f0-9]{64}$/.test(quote.quote_hash || ""));
    phase = "resume_only_stored_receipt";
    // The resume-only endpoint returns persisted state without calling the payment provider.
    const receipt = await read(API + "/api/order/createOrder", {
      method: "POST", token: customerToken, retryKey: "staging-pickup-" + RECOVERY_RUN,
      body: { ...PURCHASE, quote_hash: quote.quote_hash, resume_only: true },
    });
    requireCheck(hasFixture(receipt) && checkoutStatuses.has(receipt.status));
    storedOrders(receipt);
    phase = "verified_assigned_manager";
    await onAccountApi(null, manager, async managerToken => {
      requireCheck(customerToken !== managerToken);
      const managed = await read(API + "/api/stores/inventory-v2/managed-stores", { token: managerToken });
      requireCheck(Array.isArray(managed.stores) && managed.stores.some(store =>
        store.id === OFFER.store && store.name === OFFER.storeName));
      phase = "assigned_supplier_queue";
      const queue = await read(API + "/api/order/supplier-orders", { token: managerToken });
      const facts = orderFacts(receipt, queue);
      requireCheck(await backendRef(metadataToken) === PINNED_BACKEND);
      const summary = Object.entries(facts).map(([key, value]) => key + "=" + value).join(" ");
      console.log("::notice file=qa/staging-pickup-observer.cjs,title=Staging pickup stored status::" + summary);
    });
  });
}

async function main() {
  const metadataToken = process.env.QA_GITHUB_METADATA_TOKEN;
  delete process.env.QA_GITHUB_METADATA_TOKEN;
  const accounts = readAccounts();
  requireCheck(process.env.GITHUB_ACTIONS === "true" && process.env.GITHUB_REPOSITORY === "olasubomi/CCNext" &&
    process.env.GITHUB_REF === "refs/heads/qa/staging-pickup-observer" && metadataToken);
  await observe(accounts.find(account => account.name === "Customer"), accounts.find(account => account.name === "Admin"), metadataToken);
}

if (require.main === module) {
  main().catch(error => {
    const status = Number.isInteger(error?.status) && error.status >= 100 && error.status <= 599 ? error.status : 0;
    console.error("::error file=qa/staging-pickup-observer.cjs,title=Staging pickup stored status::blocked_phase=" + phase + " http=" + status);
    process.exitCode = 1;
  });
}
module.exports = { observe, orderFacts };
