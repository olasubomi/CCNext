"use strict";

const { API, readAccounts } = require("./staging-login.cjs");
const { backendRef, read, onAccountApi, RECOVERY_RUN, PURCHASE, OFFER, TEST_PRICE } = require("./staging-purchase-smoke.cjs");
const { hasFixture } = require("./staging-stripe-attestation.cjs");

const PINNED_BACKEND = "1b9a757d06f951b225ff5433133fef89c7d4d7ed";
const OBSERVER_JOB = 150198916209;
const OBSERVER_HEAD = "477fda56f2770dace7939cd2972f6c07c853fd0c";
const OBSERVER_RESULT = "stored_checkout_status=PAYMENT_PENDING stored_fixture_order_count=0 stored_fixture_order_statuses=NONE matching_assigned_order_count=0 matching_assigned_order_statuses=NONE";
const CCNEXT_META = "https://api.github.com/repos/olasubomi/CCNext";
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

async function verifyStoredObserver(metadataToken) {
  const history = await read(CCNEXT_META + "/actions/runs/48846133985/jobs", { metadataToken, dependency: "Stored observer job metadata" });
  requireCheck(Array.isArray(history.jobs) && history.jobs.some(job => job.id === OBSERVER_JOB && job.head_sha === OBSERVER_HEAD &&
    job.name === "observe" && job.workflow_name === "Read stored staging pickup status" && job.conclusion === "success"));
  const annotations = await read(CCNEXT_META + "/check-runs/" + OBSERVER_JOB + "/annotations", {
    metadataToken, dependency: "Stored observer annotations",
  });
  requireCheck(Array.isArray(annotations) && annotations.some(entry => entry.path === "qa/staging-pickup-observer.cjs" &&
    entry.annotation_level === "notice" && entry.message === OBSERVER_RESULT));
}

function safePaymentState(state) {
  if (state === undefined || state === null || state === "") return "NONE";
  requireCheck(state === "REQUIRES_ACTION" || state === "RETRY_PAYMENT");
  return state;
}

async function observe(customer, manager, metadataToken) {
  phase = "backend_pin";
  requireCheck(await backendRef(metadataToken) === PINNED_BACKEND);
  phase = "stored_observer_baseline";
  await verifyStoredObserver(metadataToken);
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
    requireCheck(hasFixture(receipt) && /^[a-f0-9]{24}$/.test(receipt.id || "") &&
      checkoutStatuses.has(receipt.status) && receipt.status !== "DRAFT");
    storedOrders(receipt);
    phase = "verified_assigned_manager";
    await onAccountApi(null, manager, async managerToken => {
      requireCheck(customerToken !== managerToken);
      const managed = await read(API + "/api/stores/inventory-v2/managed-stores", { token: managerToken });
      requireCheck(Array.isArray(managed.stores) && managed.stores.some(store =>
        store.id === OFFER.store && store.name === OFFER.storeName));
      phase = "normal_receipt_check_once";
      requireCheck(await backendRef(metadataToken) === PINNED_BACKEND);
      const after = await read(API + "/api/order/checkout/" + receipt.id, { token: customerToken, dependency: "Normal checkout receipt" });
      requireCheck(after?.id === receipt.id && hasFixture(after) && checkoutStatuses.has(after.status));
      const paymentState = safePaymentState(after.payment_state);
      phase = "assigned_supplier_queue";
      const queue = await read(API + "/api/order/supplier-orders", { token: managerToken });
      const correlated = orderFacts(after, queue);
      requireCheck(await backendRef(metadataToken) === PINNED_BACKEND);
      const { stored_checkout_status: afterState, ...orders } = correlated;
      const facts = {
        before_checkout_status: receipt.status,
        after_checkout_status: afterState,
        after_payment_state: paymentState,
        ...orders,
      };
      const summary = Object.entries(facts).map(([key, value]) => key + "=" + value).join(" ");
      console.log("::notice file=qa/staging-pickup-observer.cjs,title=Staging pickup receipt recovery::" + summary);
    });
  });
}

async function main() {
  const metadataToken = process.env.QA_GITHUB_METADATA_TOKEN;
  delete process.env.QA_GITHUB_METADATA_TOKEN;
  const accounts = readAccounts();
  requireCheck(process.env.GITHUB_ACTIONS === "true" && process.env.GITHUB_REPOSITORY === "olasubomi/CCNext" &&
    process.env.GITHUB_REF === "refs/heads/qa/staging-pickup-observer" && process.env.GITHUB_RUN_ATTEMPT === "1" && metadataToken);
  await observe(accounts.find(account => account.name === "Customer"), accounts.find(account => account.name === "Admin"), metadataToken);
}

if (require.main === module) {
  main().catch(error => {
    const status = Number.isInteger(error?.status) && error.status >= 100 && error.status <= 599 ? error.status : 0;
    console.error("::error file=qa/staging-pickup-observer.cjs,title=Staging pickup receipt recovery::blocked_phase=" + phase + " http=" + status);
    process.exitCode = 1;
  });
}
module.exports = { observe, orderFacts, safePaymentState };
