"use strict";

const { readFileSync } = require("node:fs");
const { setTimeout: delay } = require("node:timers/promises");
const { API, FRONTEND, RESULT, checkLogin, forwardWithoutRedirects, readAccounts } = require("./staging-login.cjs");

const SAMPLE = "/api/order/checkout/sample";
const QUEUE = "/api/order/supplier-orders";
const MANAGED = "/api/stores/inventory-v2/managed-stores";
const CHECKOUT = "/api/order/checkout/";
const REPO = "olasubomi/CCNext";
const RUN_BRANCH = "refs/heads/qa/staging-purchase-smoke";
const ORDER_PAGE = "/dashboard/orders/orders";
const DOC_DB_REGION = "DURHAM_NC";
const TIMEOUT = 35_000;
const TEST_PRICE = 630;
const ID = /^[a-f0-9]{24}$/;
const SHA = /^[a-f0-9]{40}$/;
const fixtureId = suffix => "cc48100000000000000000" + suffix;
const FIXTURES = [
  { item: fixtureId("01"), store: fixtureId("11"), name: "Test rice", storeName: "Test Pantry" },
  { item: fixtureId("02"), store: fixtureId("12"), name: "Test plantains", storeName: "Test Produce" },
];
const OFFER = FIXTURES[0];
const PURCHASE = { method: "PICKUP", region: DOC_DB_REGION, items: [{ item: OFFER.item, store: OFFER.store, quantity: 1 }] };
const TRANSITIONS = [
  { click: "Accept order", status: "ACCEPTED", label: "Accepted" },
  { click: "Mark ready for pickup", status: "READY", label: "Ready for pickup" },
  { click: "Confirm customer pickup", status: "FULFILLED", label: "Picked up" },
];
const stripeHosts = new Set([
  "checkout.stripe.com", "api.stripe.com", "js.stripe.com", "m.stripe.com", "m.stripe.network",
  "b.stripecdn.com", "q.stripe.com", "r.stripe.com", "images.stripeassets.com", "images.stripe.com",
  "paymentrequired.stripe.com", "merchant-ui-api.stripe.com",
]);

class SmokeError extends Error {}
let phase = "Workflow identity";
function requireCheck(condition, reason) {
  if (!condition) throw new SmokeError(reason);
}

function reportCheck(message) {
  console.log("::notice file=qa/staging-purchase-smoke.cjs,title=Staging sandbox smoke::" + message);
}

function pinnedConfig(input, env = process.env) {
  requireCheck(env.GITHUB_ACTIONS === "true" && env.GITHUB_REPOSITORY === REPO &&
    env.GITHUB_REF === RUN_BRANCH && /^[0-9]+$/.test(env.GITHUB_RUN_ID || ""), "Unexpected GitHub Actions origin.");
  requireCheck(input && SHA.test(input.backendSha || "") && SHA.test(input.frontendSha || "") &&
    /^[a-zA-Z0-9_-]{6,128}$/.test(input.frontendBuildId || ""), "Expected exact staging revisions and Next build ID.");
  return {
    backendSha: input.backendSha, frontendSha: input.frontendSha, frontendBuildId: input.frontendBuildId,
    retryKey: "staging-pickup-" + env.GITHUB_RUN_ID,
    canPurchase: env.GITHUB_EVENT_NAME === "workflow_dispatch"
      ? env.QA_APPROVE_SANDBOX_PAYMENT === "true"
      : env.GITHUB_EVENT_NAME === "push" && env.GITHUB_RUN_ATTEMPT === "2" && input.approveSecondAttempt === true,
  };
}

async function read(url, { method = "GET", token, body, retryKey, format = "json" } = {}) {
  const headers = { Accept: format === "html" ? "text/html" : "application/json" };
  if (token) {
    requireCheck(new URL(url).origin === API, "Authentication target was outside staging.");
    headers.Authorization = "Bearer " + token;
  }
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (retryKey) headers["Idempotency-Key"] = retryKey;
  const response = await fetch(url, {
    method, headers, redirect: "error", signal: AbortSignal.timeout(TIMEOUT),
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  requireCheck(response.ok, "Unexpected HTTP " + response.status + ".");
  return format === "html" ? response.text() : response.json();
}

function validateSample(sample) {
  requireCheck(sample.payment_configured === true && sample.region === DOC_DB_REGION &&
    Array.isArray(sample.items) && sample.items.length === FIXTURES.length &&
    FIXTURES.every(fixture => sample.items.some(row =>
      row.name === fixture.name && row.item === fixture.item && row.store === fixture.store && row.quantity === 1)),
  "Stripe sandbox or expected staging fixture is unavailable.");
}
function nextBuild(html) {
  const state = html.match(/<script[^>]*\bid="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
  return state ? JSON.parse(state[1]).buildId : null;
}

async function verifyDeployment(config) {
  const githubRoot = "https://api.github.com/repos/olasubomi/";
  const branchRef = "/git/ref/heads/staging-main";
  const [backend, frontend] = await Promise.all([
    read(githubRoot + "ChopChowSD" + branchRef),
    read(githubRoot + "CCNext" + branchRef),
  ]);
  requireCheck(backend.object?.sha === config.backendSha && frontend.object?.sha === config.frontendSha,
    "Staging branch changed after deployment verification.");
  const [html, sample] = await Promise.all([
    read(FRONTEND + "/checkout?sample=1", { format: "html" }), read(API + SAMPLE),
  ]);
  requireCheck(nextBuild(html) === config.frontendBuildId, "Hosted frontend build differs from the verified staging build.");
  validateSample(sample);
}
function differentOrder(orders, before, since) {
  const matches = orders.filter(order => {
    const created = Date.parse(order.createdAt);
    return ID.test(order.id || "") && !before.has(order.id) && Number.isFinite(created) && created >= since - 5000 &&
      order.store_name === OFFER.storeName && order.method === "PICKUP" && order.currency === "USD" &&
      order.total_cents === TEST_PRICE && order.status === "AWAITING_ACCEPTANCE" && Array.isArray(order.items) &&
      order.items.length === 1 && order.items[0].name === OFFER.name && order.items[0].quantity === 1;
  });
  requireCheck(matches.length <= 1, "More than one new order matched the fixture. No fulfillment action was taken.");
  return matches[0];
}
async function queueFor(token) {
  const result = await read(API + QUEUE, { token });
  requireCheck(result.assigned === true && Array.isArray(result.orders), "QA Admin lacks a fulfillment assignment.");
  return result.orders;
}
function sandboxLocation(value) {
  const url = new URL(value);
  requireCheck(url.origin === "https://checkout.stripe.com" && !url.username && !url.password &&
    /^\/(?:c\/)?pay\/cs_test_[A-Za-z0-9]+\/?$/.test(url.pathname), "Stripe did not return a sandbox Checkout URL.");
  return url;
}
function stripeHost(url) {
  return url.protocol === "https:" && !url.port && !url.username && !url.password && stripeHosts.has(url.hostname);
}

async function findStripeField(page, selector, required) {
  const until = Date.now() + (required ? 20_000 : 700);
  do {
    for (const frame of page.frames()) {
      const field = frame.locator(selector).first();
      if (await field.isVisible()) return field;
    }
    await delay(180);
  } while (Date.now() < until);
  requireCheck(!required, "Required Stripe sandbox input was unavailable.");
  return null;
}

async function runStripe(browser, hostedUrl, receiptId) {
  const url = sandboxLocation(hostedUrl);
  requireCheck(ID.test(receiptId), "Invalid staging checkout reference.");
  const context = await browser.newContext({ serviceWorkers: "block", acceptDownloads: false });
  let returned = false;
  const stageReceipt = destination => destination.origin === FRONTEND &&
    destination.pathname === "/checkout" && destination.searchParams.get("purchase") === receiptId;
  const pauseReceipt = route => {
    returned = true;
    return route.fulfill({ status: 200, body: "Staging sandbox return recorded. Customer receipt has not been requested." });
  };
  try {
    await context.routeWebSocket(/.*/, socket => socket.close());
    await context.route("**/*", async route => {
      const request = route.request();
      const requestedUrl = new URL(request.url());
      if (stageReceipt(requestedUrl) && request.isNavigationRequest()) return pauseReceipt(route);
      if (!stripeHost(requestedUrl)) return route.abort();
      let response;
      try {
        response = await route.fetch({ maxRedirects: 0, timeout: TIMEOUT });
        const redirect = response.status() >= 300 && response.status() < 400 && response.headers().location;
        if (redirect) {
          const destination = new URL(redirect, requestedUrl);
          if (stageReceipt(destination) && request.isNavigationRequest()) return pauseReceipt(route);
          if (!stripeHost(destination)) return route.abort();
        }
        await route.fulfill({ response });
      } catch {
        await route.abort();
      } finally {
        await response?.dispose();
      }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(TIMEOUT);
    const result = await page.goto(url.href, { waitUntil: "domcontentloaded" });
    requireCheck(result?.ok() && sandboxLocation(page.url()), "Stripe sandbox page did not load.");
    await page.getByText(/^(test mode|sandbox)$/i).filter({ visible: true }).first().waitFor();
    const numberSelector = "input#cardNumber, input[name=cardnumber], input[autocomplete=cc-number]";
    const maybeCard = await findStripeField(page, numberSelector, false);
    if (!maybeCard) {
      const option = page.getByRole("button", { name: /^Card$/i, exact: true }).first();
      if (await option.isVisible()) await option.click();
    }
    const emailField = await findStripeField(page, "input#email, input[type=email]", false);
    if (emailField) await emailField.fill("chopchow-staging@example.com");
    const number = maybeCard || await findStripeField(page, numberSelector, true);
    await number.fill("4242424242424242");
    const expiry = await findStripeField(page, "input#cardExpiry, input[name=exp-date], input[autocomplete=cc-exp]", true);
    await expiry.fill("1234");
    const securityCode = await findStripeField(page, "input#cardCvc, input[name=cvc], input[autocomplete=cc-csc]", true);
    await securityCode.fill("123");
    const name = await findStripeField(page, "input#billingName, input#cardholderName, input[autocomplete=cc-name]", false);
    if (name) await name.fill("Chop Chow Staging QA");
    const country = await findStripeField(page, "select#billingCountry, select[name=billingCountry]", false);
    if (country) await country.selectOption("US");
    const postcode = await findStripeField(page, "input#billingPostalCode, input[name=postal], input[autocomplete=postal-code]", false);
    if (postcode) await postcode.fill("27701");
    sandboxLocation(page.url());
    const submit = page.getByRole("button", { name: /^Pay(?:\s+(?:US)?\$[\d.,]+)?$/i }).filter({ visible: true });
    await submit.click();
    const until = Date.now() + 60_000;
    while (!returned && Date.now() < until) await delay(750);
    requireCheck(returned, "Stripe did not confirm the sandbox payment with the expected return route.");
  } finally {
    await context.close();
  }
}

function assertPurchase(receipt, expectedOrder, status) {
  requireCheck(receipt.status === "PAYMENT_VERIFIED" && receipt.fulfillment?.method === "PICKUP" &&
    receipt.total_cents === TEST_PRICE && Array.isArray(receipt.orders) && receipt.orders.length === 1 &&
    receipt.orders[0].id === expectedOrder && receipt.orders[0].store === OFFER.store && receipt.orders[0].status === status,
  "Customer receipt did not match the exact paid supplier order and status.");
}

async function runSupplierUi(page, orderId) {
  const itemPath = QUEUE + "/" + orderId;
  let expected = "";
  let submitCount = 0;
  await page.context().route(url => url.origin === API && [QUEUE, itemPath].includes(url.pathname), route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === QUEUE && !url.search && request.method() === "GET") return forwardWithoutRedirects(route);
    if (url.pathname === itemPath && !url.search && request.method() === "PATCH" && expected && submitCount === 0) {
      const payload = request.postDataJSON();
      if (payload && Object.keys(payload).length === 1 && payload.status === expected) {
        submitCount++;
        return forwardWithoutRedirects(route);
      }
    }
    return route.abort();
  });
  const loaded = await page.goto(FRONTEND + ORDER_PAGE, { waitUntil: "domcontentloaded" });
  requireCheck(loaded?.ok() && new URL(page.url()).origin === FRONTEND, "Supplier dashboard did not load on staging.");
  await page.getByRole("heading", { name: "Supplier orders", exact: true }).waitFor();
  const card = page.getByRole("article").filter({ hasText: "Order " + orderId });
  for (const move of TRANSITIONS) {
    expected = move.status;
    submitCount = 0;
    const [response] = await Promise.all([
      page.waitForResponse(r => r.url() === API + itemPath && r.request().method() === "PATCH"),
      card.getByRole("button", { name: move.click, exact: true }).click(),
    ]);
    expected = "";
    const change = await response.json();
    requireCheck(response.ok() && change.id === orderId && change.status === move.status,
      "Supplier action did not update the intended test order.");
    await card.getByText(move.label, { exact: true }).waitFor();
    reportCheck("Passed supplier action " + move.status);
  }
}

async function onAccount(browser, account, callback) {
  requireCheck(account?.login && account.password, "Required QA account secrets are missing.");
  let failed;
  const result = await checkLogin(browser, account, async (session, page) => {
    try {
      await callback(session.token, page);
    } catch (error) {
      failed = error;
    }
  });
  requireCheck(result === RESULT.success, account.name + ": " + result + ".");
  if (failed) throw failed;
}

async function onAccountApi(_browser, account, callback) {
  requireCheck(account?.login && account.password, "Required QA account secrets are missing.");
  const response = await read(API + "/api/user/signin", {
    method: "POST", body: { email: account.login, password: account.password },
  });
  const session = response?.data;
  requireCheck(session?.isVerified === true && typeof session.token === "string" && session.token.length > 0,
    account.name + " did not return a verified staging session.");
  await callback(session.token);
}

async function runPurchase(config, browser, customer, manager) {
  const withAccount = config.canPurchase ? onAccount : onAccountApi;
  phase = "Staging deployment and sandbox fixture";
  await verifyDeployment(config);
  phase = "Admin purchasing assignment and supplier queue";
  await withAccount(browser, manager, async (managerToken, managerPage) => {
    const assignments = await read(API + MANAGED, { token: managerToken });
    requireCheck(Array.isArray(assignments.stores) && FIXTURES.every(fixture =>
      assignments.stores.some(store => store.id === fixture.store && store.name === fixture.storeName)),
    "QA Admin does not have both expected sandbox store assignments.");
    const before = new Set((await queueFor(managerToken)).map(row => row.id));
    const inventory = await read(API + "/api/stores/" + OFFER.store + "/inventory-v2", { token: managerToken });
    requireCheck(Array.isArray(inventory.offers) && inventory.offers.some(row =>
      row.item === OFFER.item && row.store === OFFER.store && row.currency === "USD" &&
      row.availability === "AVAILABLE" && row.price_cents === 600 && row.tax_bps === 500 &&
      row.stock_policy === "TRACKED" && row.quantity_in_stock >= 1),
    "Sandbox inventory is unavailable for the selected fixture.");

    phase = "Customer sign-in and exact pickup quote";
    await withAccount(browser, customer, async (customerToken, customerPage) => {
      requireCheck(managerToken !== customerToken, "QA Customer and Admin sessions must be distinct.");
      const quote = await read(API + CHECKOUT + "quote", { method: "POST", body: PURCHASE });
      requireCheck(quote.total_cents === TEST_PRICE && quote.currency === "USD" && quote.fulfillment?.method === "PICKUP" &&
        Array.isArray(quote.suppliers) && quote.suppliers.length === 1 && quote.suppliers[0].store === OFFER.store &&
        quote.suppliers[0].line_items?.length === 1 && quote.suppliers[0].line_items[0].item === OFFER.item &&
        /^[0-9a-f]{64}$/.test(quote.quote_hash || ""), "Staging fixture quote did not preserve supplier, quantity and price.");
      if (!config.canPurchase) return;
      reportCheck("Passed staging preflight with verified roles and the exact pickup quote.");

      phase = "Save a single staging checkout";
      await verifyDeployment(config);
      const saved = await read(API + "/api/order/createOrder", {
        method: "POST", token: customerToken, retryKey: config.retryKey, body: { ...PURCHASE, quote_hash: quote.quote_hash },
      });
      requireCheck(ID.test(saved.id || "") && saved.status === "DRAFT" && saved.payment_configured === true &&
        saved.total_cents === TEST_PRICE && saved.suppliers?.length === 1 && saved.suppliers[0].store === OFFER.store,
      "Checkout was invalid or this run already has a payment attempt.");

      phase = "Stripe sandbox checkout";
      const started = Date.now();
      const payment = await read(API + CHECKOUT + saved.id + "/payment", { method: "POST", token: customerToken });
      await runStripe(browser, payment.url, saved.id);

      phase = "Webhook-driven supplier order before the customer receipt";
      let candidate;
      const since = Date.now();
      while (!candidate && Date.now() - since < 80_000) {
        candidate = differentOrder(await queueFor(managerToken), before, started);
        if (!candidate) await delay(2_500);
      }
      requireCheck(candidate, "No new paid supplier order appeared before the customer receipt was read.");
      const verified = await read(API + CHECKOUT + saved.id, { token: customerToken });
      assertPurchase(verified, candidate.id, "AWAITING_ACCEPTANCE");
      reportCheck("Passed independent Stripe webhook settlement for the exact fixture order.");

      phase = "Assigned supplier dashboard pickup";
      await runSupplierUi(managerPage, candidate.id);
      phase = "Customer pickup receipt";
      const finished = await read(API + CHECKOUT + saved.id, { token: customerToken });
      assertPurchase(finished, candidate.id, "FULFILLED");
      await customerPage.context().route(API + CHECKOUT + saved.id, route =>
        route.request().method() === "GET" ? forwardWithoutRedirects(route) : route.abort());
      const page = await customerPage.goto(FRONTEND + "/checkout?purchase=" + saved.id, { waitUntil: "domcontentloaded" });
      requireCheck(page?.ok() && new URL(customerPage.url()).origin === FRONTEND, "Customer receipt UI did not load on staging.");
      await customerPage.getByRole("heading", { name: "Your purchase is confirmed", exact: true }).waitFor();
      await customerPage.getByText("Order " + candidate.id + " · picked up", { exact: true }).waitFor();
      await verifyDeployment(config);
    });
  });
}

async function main() {
  const approval = JSON.parse(readFileSync(process.argv[2] || "qa/staging-purchase-approval.json", "utf8"));
  const config = pinnedConfig(approval);
  const accounts = readAccounts();
  const customer = accounts.find(account => account.name === "Customer");
  const manager = accounts.find(account => account.name === "Admin");
  if (!config.canPurchase) {
    await runPurchase(config, null, customer, manager);
    reportCheck("Completed read-only staging preflight: verified deployment, roles, sandbox inventory, and the exact pickup quote.");
    return;
  }
  const { chromium } = require("playwright");
  const browser = await chromium.launch();
  try {
    await runPurchase(config, browser, customer, manager);
  } finally {
    await browser.close();
  }
  reportCheck("Completed one sandbox payment, one supplier order and confirmed customer pickup.");
}

if (require.main === module) {
  main().catch(error => {
    // Playwright and network exceptions can contain credentials, session URLs or identifiers.
    const message = error instanceof SmokeError ? error.message : "A request or browser check failed.";
    console.error("::error file=qa/staging-purchase-smoke.cjs,title=Staging sandbox smoke::Stopped during " + phase + ". " + message);
    process.exitCode = 1;
  });
}
module.exports = { pinnedConfig, validateSample, nextBuild, differentOrder, sandboxLocation, assertPurchase, FIXTURES, runPurchase };
