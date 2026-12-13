"use strict";

const { readFileSync } = require("node:fs");
const { setTimeout: delay } = require("node:timers/promises");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { API, FRONTEND, RESULT, checkLogin, forwardWithoutRedirects, readAccounts } = require("./staging-login.cjs");

const SAMPLE = "/api/order/checkout/sample";
const QUEUE = "/api/order/supplier-orders";
const MANAGED = "/api/stores/inventory-v2/managed-stores";
const CHECKOUT = "/api/order/checkout/";
const REPO = "olasubomi/CCNext";
const GITHUB_API = "https://api.github.com";
const git = promisify(execFile);
const RUN_BRANCH = "refs/heads/qa/staging-purchase-smoke";
const ORDER_PAGE = "/dashboard/orders/orders";
const DOC_DB_REGION = "DURHAM_NC";
const TIMEOUT = 35_000;
const TEST_PRICE = 1050;
const STRIPE = "https://checkout.stripe.com";
const amountPattern = "(?:USD\\s*)?(?:US\\s*)?\\$\\s*" + (TEST_PRICE / 100).toFixed(2).replace(".", "\\.") + "(?:\\s*USD)?";
const visibleAmount = new RegExp("^\\s*" + amountPattern + "\\s*$", "i");
const payWithAmount = new RegExp("^Pay\\s+" + amountPattern + "$", "i");
const labelledTotal = new RegExp("^Total(?: due| to pay)?\\s+" + amountPattern + "$", "i");
const stripeCardNumber = "input#cardNumber, input[name=cardnumber], input[autocomplete=cc-number]";
const ID = /^[a-f0-9]{24}$/;
const SHA = /^[a-f0-9]{40}$/;
const RUN_KEY = "staging-pickup-two-20261213-01";
const fixtureId = suffix => "cc48100000000000000000" + suffix;
const FIXTURES = [
  { item: fixtureId("01"), store: fixtureId("11"), name: "Test rice", storeName: "Test Pantry", price: 600, total: 630 },
  { item: fixtureId("02"), store: fixtureId("12"), name: "Test plantains", storeName: "Test Produce", price: 400, total: 420 },
];
const PURCHASE = { method: "PICKUP", region: DOC_DB_REGION,
  items: FIXTURES.map(({item, store}) => ({item, store, quantity: 1})) };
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
const hcaptchaHosts = new Set(["hcaptcha.com", "js.hcaptcha.com", "newassets.hcaptcha.com", "assets.hcaptcha.com", "api.hcaptcha.com"]);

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
  requireCheck(input.multiPickupKey === RUN_KEY && input.approvedCents === TEST_PRICE,
    "Expected the approved two-store pickup.");
  const canPurchase = env.GITHUB_EVENT_NAME === "push" && env.GITHUB_RUN_ATTEMPT === "2" && input.approveSecondAttempt === true;
  return {
    backendSha: input.backendSha, frontendSha: input.frontendSha, frontendBuildId: input.frontendBuildId,
    retryKey: RUN_KEY, canPurchase,
  };
}

function isPristineUnpaidProvider(body) {
  return body?.session_status === "open" && body.payment_status === "unpaid" && body.intent_status === null && body.has_payment_error === false;
}

async function read(url, { method = "GET", token, metadataToken, body, retryKey, format = "json", dependency } = {}) {
  const headers = { Accept: format === "html" ? "text/html" : "application/json" };
  if (token) {
    requireCheck(new URL(url).origin === API, "Authentication target was outside staging.");
    headers.Authorization = "Bearer " + token;
  }
  if (metadataToken) {
    const target = new URL(url);
    requireCheck(target.origin === GITHUB_API && !target.username && !target.password && method === "GET" &&
      body === undefined && !token, "Unexpected GitHub metadata credential destination.");
    headers.Authorization = "Bearer " + metadataToken;
  }
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (retryKey) headers["Idempotency-Key"] = retryKey;
  const response = await fetch(url, {
    method, headers, redirect: "error", signal: AbortSignal.timeout(TIMEOUT),
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    const error = new SmokeError((dependency ? dependency + " returned HTTP " : "Unexpected HTTP ") + response.status + ".");
    error.status = response.status;
    throw error;
  }
  return format === "html" ? response.text() : response.json();
}

function readMetadata(path, metadataToken, dependency) {
  return read(GITHUB_API + path, { metadataToken, dependency });
}

async function backendRef(metadataToken) {
  try {
    const response = await readMetadata("/repos/olasubomi/ChopChowSD/git/ref/heads/staging-main", metadataToken, "Backend Git ref");
    return response.object?.sha;
  } catch (error) {
    if (!metadataToken || !(error instanceof SmokeError) || ![403, 404].includes(error.status)) throw error;
    // The default Actions token is scoped to CCNext. This exact, public backend ref is also readable over Git.
    try {
      const { stdout } = await git("git", ["ls-remote", "--exit-code", "https://github.com/olasubomi/ChopChowSD.git", "refs/heads/staging-main"], {
        timeout: TIMEOUT, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      });
      const ref = stdout.trim().match(/^([a-f0-9]{40})\s+refs\/heads\/staging-main$/);
      if (ref) return ref[1];
    } catch { /* Keep the fixed diagnostic and never include Git output. */ }
    throw new SmokeError("Backend Git ref returned HTTP " + error.status + " and its public Git lookup could not be verified.");
  }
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

async function verifyDeployment(config, metadataToken) {
  const [backend, frontend] = await Promise.all([
    backendRef(metadataToken),
    readMetadata("/repos/" + REPO + "/git/ref/heads/staging-main", metadataToken, "Frontend Git ref"),
  ]);
  requireCheck(backend === config.backendSha && frontend.object?.sha === config.frontendSha,
    "Staging branch changed after deployment verification.");
  const [html, sample] = await Promise.all([
    read(FRONTEND + "/checkout?sample=1", { format: "html", dependency: "Staging checkout page" }),
    read(API + SAMPLE, { dependency: "Staging sandbox sample" }),
  ]);
  requireCheck(nextBuild(html) === config.frontendBuildId, "Hosted frontend build differs from the verified staging build.");
  validateSample(sample);
}
function differentOrder(orders, before, since, offer) {
  const matches = orders.filter(order => {
    const created = Date.parse(order.createdAt);
    return ID.test(order.id || "") && !before.has(order.id) && Number.isFinite(created) && created >= since - 5000 &&
      order.store_name === offer.storeName && order.method === "PICKUP" && order.currency === "USD" &&
      order.total_cents === offer.total && order.status === "AWAITING_ACCEPTANCE" && Array.isArray(order.items) &&
      order.items.length === 1 && order.items[0].name === offer.name && order.items[0].quantity === 1;
  });
  requireCheck(matches.length <= 1, "More than one new order matched the fixture. No fulfillment action was taken.");
  return matches[0];
}
async function queueFor(token) {
  const result = await read(API + QUEUE, { token });
  requireCheck(result.assigned === true && Array.isArray(result.orders), "QA Admin lacks a fulfillment assignment.");
  return result.orders;
}
function sandboxLocation(value, checkpoint) {
  const rejected = reason => { throw new SmokeError("Stripe URL rejected (" + reason + ")."); };
  if (typeof value !== "string" || value.length === 0 || value.length > 8192) rejected("missing-or-invalid-url");
  let url;
  try { url = new URL(value); }
  catch { rejected("unparseable-url"); }
  if (url.origin !== STRIPE) rejected("unexpected-origin");
  if (url.username || url.password) rejected("embedded-credentials");
  let location;
  try { location = decodeURIComponent(url.pathname + url.search + url.hash); }
  catch { rejected("invalid-encoding"); }
  if (/(?:^|[^a-z])(?:cs|pk|sk|pi|seti)_live_/i.test(location) ||
    /[?&#](?:livemode=(?:true|1)|(?:mode|environment)=live)(?:[&#]|$)/i.test(location)) rejected("live-mode-marker");
  if (checkpoint) {
    const pathClass = /^\/(?:c\/)?pay\/[^/]+\/?$/.test(url.pathname) ? "known checkout path" : "provider path";
    reportCheck("Stripe origin validated at " + checkpoint + " (" + pathClass + ").");
  }
  return url;
}

function verifiedSandboxPayment(payment) {
  requireCheck(payment?.sandbox === true && payment.amount_total === TEST_PRICE && payment.currency === "usd",
    "The provider-verified sandbox, amount or currency attestation is missing or mismatched.");
  return sandboxLocation(payment.url, "initial response");
}

function stripeHost(url) {
  return url.protocol === "https:" && !url.port && !url.username && !url.password && stripeHosts.has(url.hostname);
}

function navigationFrameClass(request, page) {
  if (!request.isNavigationRequest()) return "not_navigation";
  try {
    const frame = request.frame();
    const main = page.mainFrame();
    if (frame === main) return "main_frame";
    if (frame) {
      let ancestor = frame;
      while (ancestor.parentFrame()) ancestor = ancestor.parentFrame();
      return ancestor === main ? "child_frame" : "other_page";
    }
  } catch { /* The first navigation request can appear before its frame is available. */ }
  const hint = request.headers()?.["sec-fetch-dest"];
  if (["iframe", "frame"].includes(hint)) return "child_header_only";
  return hint === "document" ? "main_header_only" : "unknown_navigation";
}

function allowStripeRoute(url, frameClass) {
  return stripeHost(url) && (["not_navigation", "child_frame", "child_header_only"].includes(frameClass) || url.origin === STRIPE);
}

function hcaptchaHost(url) {
  return url.protocol === "https:" && !url.port && !url.username && !url.password && hcaptchaHosts.has(url.hostname);
}

function belongsToStripePage(frame, page, allowInitialBlank = false) {
  const main = page.mainFrame();
  try {
    sandboxLocation(main.url());
    for (let current = frame; current; current = current.parentFrame()) {
      if (current === main) return true;
      if (allowInitialBlank && current === frame && ["", "about:blank"].includes(current.url())) continue;
      const url = new URL(current.url());
      if (!stripeHost(url) && !hcaptchaHost(url)) return false;
    }
  } catch { /* Unknown frame ownership cannot authorize a verification dependency. */ }
  return false;
}

function allowHcaptchaRead(url, request, page) {
  if (!hcaptchaHost(url) || !["GET", "HEAD"].includes(request.method())) return false;
  try {
    if (/\/(?:siteverify|checkcaptcha|verify|solve|submit)(?:\/|$)/i.test(decodeURIComponent(url.pathname))) return false;
    const frame = request.frame();
    if (frame === page.mainFrame() && request.isNavigationRequest()) return false;
    return belongsToStripePage(frame, page, request.isNavigationRequest());
  } catch { return false; }
}

// Let the hosted widget run its own browser requests. Never construct or
// replay a verification request, or authorize a top-level navigation.
function embeddedWidgetRequest(url, request, page) {
  if (!["api.hcaptcha.com", "api2.hcaptcha.com", "hcaptcha.com"].includes(url.hostname) ||
      url.protocol !== "https:" || url.username || url.password || url.port ||
      !["POST", "OPTIONS"].includes(request.method()) || request.isNavigationRequest() ||
      !["xhr", "fetch"].includes(request.resourceType())) return false;
  try {
    const frame = request.frame();
    return frame !== page.mainFrame() && new URL(frame.url()).origin === "https://newassets.hcaptcha.com" &&
      belongsToStripePage(frame, page) && !/siteverify/i.test(decodeURIComponent(url.pathname));
  } catch { return false; }
}

async function visibleVerification(page) {
  const challengeText = /\b(?:captcha|verify (?:that )?you are human|verify to continue|checking your browser|security verification required|select all images)\b/i;
  for (const frame of page.frames()) {
    if (!belongsToStripePage(frame, page)) continue;
    if (frame.isDetached()) continue;
    if (frame !== page.mainFrame() && !await (await frame.frameElement()).isVisible()) continue;
    if (await frame.getByText(challengeText).filter({ visible: true }).first().isVisible()) return true;
    const activeEmbed = await frame.locator("iframe[title*='captcha' i], iframe[title*='challenge' i], iframe[src*='hcaptcha.com']")
      .evaluateAll(embeds => embeds.some(embed => {
        const title = (embed.getAttribute("title") || "") + " " + (embed.getAttribute("aria-label") || "");
        const source = embed.getAttribute("src") || "";
        if (!/challenge|verification|captcha checkbox/i.test(title) && !/[#&]frame=challenge(?:&|$)/i.test(source)) return false;
        const rect = embed.getBoundingClientRect();
        if (rect.width < 16 || rect.height < 16 || rect.bottom <= 0 || rect.right <= 0 ||
          rect.top >= window.innerHeight || rect.left >= window.innerWidth) return false;
        for (let element = embed; element; element = element.parentElement) {
          const style = getComputedStyle(element);
          if (style.display === "none" || style.visibility !== "visible" || style.opacity === "0" || element.getAttribute("aria-hidden") === "true") return false;
        }
        return true;
      }));
    if (activeEmbed) return true;
  }
  return false;
}

async function verifyVisibleStripeFixture(page, checkpoint, assertNoChallenge) {
  sandboxLocation(page.url(), checkpoint);
  await assertNoChallenge();
  const paymentButton = page.getByRole("button", { name: payWithAmount });
  const totalByLabel = page.getByText(labelledTotal);
  const totalRow = page.getByText(/^Total(?: due| to pay)?$/i).locator("..").getByText(visibleAmount);
  const namedTotal = page.locator(".PaymentHeader-amount, [data-testid='total-amount'], [data-testid='checkout-total'], [data-testid='product-summary-total-amount']")
    .filter({ hasText: visibleAmount });
  const amount = paymentButton.or(totalByLabel).or(totalRow).or(namedTotal).filter({ visible: true }).first();
  await amount.waitFor({ state: "visible" });
  await assertNoChallenge();
  requireCheck(new URL(page.url()).origin === STRIPE && await amount.isVisible(), "Stripe origin or expected amount changed during the fixture check.");
  sandboxLocation(page.url());
  reportCheck("Verified the official Stripe origin and visible USD $10.50 at " + checkpoint + ".");
}

async function uniquePayControl(cardNumber) {
  // The card field locator is already scoped to the verified Stripe frame.
  const cardForm = cardNumber.locator("xpath=ancestor::form[1]");
  const paymentControl = cardForm.getByRole("button", { name: "Pay", exact: true, disabled: false })
    .and(cardForm.locator("button[type='submit']")).filter({ visible: true });
  await paymentControl.first().waitFor({ state: "visible", timeout: 12_000 }).catch(() => {
    throw new SmokeError("The Stripe card form did not expose a supported Pay control.");
  });
  requireCheck(await paymentControl.count() === 1, "A single unambiguous Stripe Pay control was unavailable.");
  return paymentControl;
}

async function findStripeField(page, selector, required) {
  const until = Date.now() + (required ? 20_000 : 700);
  do {
    for (const frame of page.frames()) {
      let frameUrl;
      try { frameUrl = new URL(frame.url()); } catch { continue; }
      if (!stripeHost(frameUrl) || (frame === page.mainFrame() && frameUrl.origin !== STRIPE)) continue;
      const field = frame.locator(selector).filter({visible:true}).first();
      if (await field.isVisible()) return field;
    }
    await delay(180);
  } while (Date.now() < until);
  requireCheck(!required, "Required Stripe sandbox input was unavailable.");
  return null;
}

async function typeStripeField(field, value) {
  await field.focus();
  await field.press("ControlOrMeta+A");
  await field.press("Backspace");
  await field.pressSequentially(value, { delay: 40 });
  await field.press("Tab");
  const matches = await field.evaluate((control, expected) =>
    control.value.replace(/[\s/]/g, "") === expected.replace(/[\s/]/g, ""), value);
  requireCheck(matches, "Hosted field did not retain its expected test input.");
}

async function verifyStripeInputValidity(fields, submit) {
  const states = await Promise.all(fields.map(field => field.evaluate(control =>
    control.getClientRects().length > 0 && getComputedStyle(control).visibility === "visible" && control.willValidate === true &&
    control.validity?.valid === true && control.getAttribute("aria-invalid") !== "true")));
  const invalidFormControls = await submit.evaluate(button => {
    const form = button.form;
    if (!form) return -1;
    return Array.from(form.elements).filter(control => control.willValidate && control.getClientRects().length > 0 &&
      getComputedStyle(control).visibility === "visible" && (!control.validity.valid || control.getAttribute("aria-invalid") === "true")).length;
  });
  const valid = states.filter(Boolean).length;
  requireCheck(states.length >= 3 && valid === states.length && invalidFormControls === 0,
    "Stripe native input validation stopped before submission (checked=" + states.length + ", valid=" + valid +
    ", invalid_form_controls=" + invalidFormControls + ").");
}

function stripePaymentPost(url, method, frameClass) {
  if (method !== "POST" || !stripeHost(url)) return null;
  if (/\/(?:payment_pages|payment_intents|checkout_sessions)\/[^/]+\/(?:confirm|capture|submit|complete)(?:\/|$)/i.test(url.pathname)) return "confirmation";
  if (url.hostname === "api.stripe.com" && /\/v1\/(?:payment_methods|tokens)\/?$/i.test(url.pathname)) return "payment_method";
  if (url.origin === STRIPE && frameClass !== "not_navigation") return "checkout_form";
  return null;
}

function checkoutCookieRead(url, request, page) {
  return url.origin === "https://checkout-cookies.stripe.com" && !url.username && !url.password &&
    request.method() === "GET" && request.resourceType() === "fetch" && !request.isNavigationRequest() &&
    belongsToStripePage(request.frame(), page);
}

async function runStripe(browser, payment, receiptId) {
  phase = "Verify provider sandbox attestation before opening the browser";
  const url = verifiedSandboxPayment(payment);
  reportCheck("Verified the open provider sandbox session attests to USD $10.50.");
  requireCheck(ID.test(receiptId), "Invalid staging checkout reference.");
  const context = await browser.newContext({ serviceWorkers: "block", acceptDownloads: false });
  let returned = false;
  let submitting = false;
  let clicked = false;
  let challengeSeen = false;
  let dependencyReads = 0;
  let dependencyBlocked = 0;
  const providerPosts = new Set();
  const providerResponses = new Set();
  const dependencyResponses = new Set();
  const dependencySummary = () => "dependency_reads=" + dependencyReads + " dependency_blocked=" + dependencyBlocked +
    " dependency_response=" + ([...dependencyResponses].join(",") || "none") + " visible_challenge=" + challengeSeen;
  const submissionSummary = () => "click_completed=" + clicked + " provider_post=" + ([...providerPosts].join(",") || "none") +
    " provider_response=" + ([...providerResponses].join(",") || "none") + " " + dependencySummary();
  const stageReceipt = destination => destination.origin === FRONTEND &&
    destination.pathname === "/checkout" && destination.searchParams.get("purchase") === receiptId;
  const pauseReceipt = route => {
    if (submitting) returned = true;
    return route.fulfill({ status: 200, body: "Staging sandbox return recorded. Customer receipt has not been requested." });
  };
  try {
    await context.routeWebSocket(/.*/, socket => socket.close());
    const page = await context.newPage();
    const assertNoChallenge = async () => {
      if (!(await visibleVerification(page))) return;
      challengeSeen = true;
      throw new SmokeError("A visible provider verification challenge requires manual review. " + dependencySummary());
    };
    await context.route("**/*", async route => {
      const request = route.request();
      let response;
      let providerPost;
      let dependencyRead = false;
      try {
        const requestedUrl = new URL(request.url());
        const frameClass = navigationFrameClass(request, page);
        if (stageReceipt(requestedUrl) && request.isNavigationRequest()) return await pauseReceipt(route);
        if (checkoutCookieRead(requestedUrl, request, page)) {
          const cookies = await route.fetch({maxRedirects: 0, timeout: TIMEOUT});
          try {
            reportCheck("Stripe checkout cookie read HTTP " + cookies.status());
            if (!cookies.ok()) return await route.abort();
            return await route.fulfill({response: cookies});
          } finally { await cookies.dispose(); }
        }
        if (embeddedWidgetRequest(requestedUrl, request, page)) {
          return await route.continue();
        }
        dependencyRead = allowHcaptchaRead(requestedUrl, request, page);
        if (!allowStripeRoute(requestedUrl, frameClass) && !dependencyRead) {
          if (hcaptchaHosts.has(requestedUrl.hostname)) dependencyBlocked = Math.min(dependencyBlocked + 1, 32);
          return await route.abort();
        }
        if (dependencyRead) dependencyReads = Math.min(dependencyReads + 1, 32);
        const nonRead = !["GET", "HEAD", "OPTIONS"].includes(request.method());
        if (!submitting && nonRead && /\/(?:confirm|capture|submit|complete)(?:\/|$)/i.test(requestedUrl.pathname)) {
          return await route.abort();
        }
        providerPost = submitting ? stripePaymentPost(requestedUrl, request.method(), frameClass) : null;
        if (providerPost) providerPosts.add(providerPost);
        response = await route.fetch({ maxRedirects: 0, timeout: TIMEOUT });
        if (providerPost) providerResponses.add(Math.floor(response.status() / 100) + "xx");
        if (dependencyRead) dependencyResponses.add(Math.floor(response.status() / 100) + "xx");
        const redirect = response.status() >= 300 && response.status() < 400 && response.headers().location;
        if (redirect) {
          const destination = new URL(redirect, requestedUrl);
          if (!dependencyRead && stageReceipt(destination) && request.isNavigationRequest()) return await pauseReceipt(route);
          const permitted = allowHcaptchaRead(destination, request, page) || (!dependencyRead && allowStripeRoute(destination, frameClass));
          if (!permitted) {
            if (dependencyRead || hcaptchaHosts.has(destination.hostname)) dependencyBlocked = Math.min(dependencyBlocked + 1, 32);
            return await route.abort();
          }
        }
        await route.fulfill({ response });
      } catch {
        if (providerPost && !response) providerResponses.add("transport_error");
        if (dependencyRead && !response) dependencyResponses.add("transport_error");
        await route.abort().catch(() => {});
      } finally {
        await response?.dispose().catch(() => {});
      }
    });
    page.setDefaultTimeout(TIMEOUT);
    phase = "Opening Stripe before payment submission";
    const result = await page.goto(url.href, { waitUntil: "domcontentloaded" });
    phase = "Stripe URL validation after navigation and before payment submission";
    sandboxLocation(page.url(), "after navigation");
    requireCheck(result?.ok(), "Stripe sandbox page did not load.");
    phase = "Verifying official Stripe page and visible amount before entering the card";
    await verifyVisibleStripeFixture(page, "before card entry", assertNoChallenge);
    phase = "Entering the Stripe sandbox card before payment submission";
    const maybeCard = await findStripeField(page, stripeCardNumber, false);
    if (!maybeCard) {
      const option = page.getByRole("button", { name: /^Card$/i, exact: true }).first();
      if (await option.isVisible()) await option.click();
    }
    const number = maybeCard || await findStripeField(page, stripeCardNumber, true);
    const form = number.locator("xpath=ancestor::form[1]");
    const visibleInput = selector => form.locator(selector).filter({visible:true});
    phase = "Test email entry";
    const emailField = visibleInput('input[type=email],input[autocomplete~="email"],input[id*="email" i],input[name*="email" i],input[placeholder*="email" i]');
    await emailField.waitFor({state:"visible",timeout:8000});
    await typeStripeField(emailField, "chopchow-staging@example.com");
    phase = "Test card number entry";
    await typeStripeField(number, "4242424242424242");
    phase = "Test expiry entry";
    const expiry = await findStripeField(page, "input#cardExpiry, input[name=exp-date], input[autocomplete=cc-exp]", true);
    await typeStripeField(expiry, "1234");
    phase = "Test security code entry";
    const securityCode = await findStripeField(page, "input#cardCvc, input[name=cvc], input[autocomplete=cc-csc]", true);
    await typeStripeField(securityCode, "123");
    phase = "Test billing name entry";
    const name = await findStripeField(page, "input#billingName, input#cardholderName, input[autocomplete=cc-name]", false);
    if (name) await typeStripeField(name, "Chop Chow Staging QA");
    const country = await findStripeField(page, "select#billingCountry, select[name=billingCountry]", false);
    if (country) await country.selectOption("US");
    phase = "Test postal code entry";
    const postcode = visibleInput('input[id*="postal" i],input[name*="postal" i],input[autocomplete~="postal-code"],input[placeholder*="zip" i],input[name*="zip" i]');
    await postcode.waitFor({state:"visible",timeout:8000});
    await typeStripeField(postcode, "27701");
    requireCheck(await emailField.inputValue() === "chopchow-staging@example.com" && await postcode.inputValue() === "27701",
      "Test email or ZIP was cleared before submission.");
    reportCheck("Verified visible test email and ZIP in the card form.");
    phase = "Check optional Link enrollment and required phone";
    const remember = form.getByRole("checkbox", {name:/save (?:my |this )?(?:information|info|details)|faster checkout|save .*link|remember me/i});
    if (await remember.count() === 1 && await remember.isChecked()) {
      await remember.uncheck();
      requireCheck(!await remember.isChecked(), "Optional Link enrollment was not disabled.");
      reportCheck("Opted out of optional checkout enrollment.");
      await delay(600);
    }
    const phone = visibleInput('input[autocomplete~="tel"],input[id*="phone" i],input[name*="phone" i],input[placeholder*="phone" i]');
    if (await phone.count() && !(await remember.count() === 1 && !await remember.isChecked())) {
      requireCheck(await phone.count() === 1 && await phone.evaluate(el =>
        !/link|remember|save/i.test([el.name,el.id,el.getAttribute("aria-label")].join(" ")) &&
        !el.closest('[class*="LinkSignup"],[class*="LinkEnrollment"],[class*="RememberMe"]')),
        "Phone input may belong to optional enrollment. Stopped before entry.");
      await phone.fill("9195550142");
      await phone.press("Tab");
      requireCheck((await phone.inputValue()).replace(/\D/g,"").endsWith("9195550142"), "Test phone was not retained.");
      reportCheck("Filled the checkout phone with a reserved fictional number.");
    }
    phase = "Selecting a single Stripe Pay control before payment submission";
    const submit = await uniquePayControl(number);
    phase = "Verifying native Stripe field validity before payment submission";
    await verifyStripeInputValidity([number, expiry, securityCode, emailField, name, country, postcode].filter(Boolean), submit);
    phase = "Verifying Stripe origin and visible amount immediately before payment submission";
    await verifyVisibleStripeFixture(page, "before submission", assertNoChallenge);
    phase = "Stripe sandbox payment submission attempted";
    await submit.evaluate(button => {
      const state = {click: false, submit: false, invalid: false};
      button.__qaEvents = state;
      for (const name of Object.keys(state)) {
        button.form.addEventListener(name, () => { state[name] = true; }, {capture:true, once:true});
      }
    });
    submitting = true;
    await submit.click();
    clicked = true;
    reportCheck("The Stripe sandbox submit control was clicked.");
    const until = Date.now() + 60_000;
    while (!returned && Date.now() < until) {
      await assertNoChallenge();
      await delay(750);
    }
    if (!returned) {
      const flags = await submit.evaluate(button => ({
        click: button.__qaEvents?.click === true, submit: button.__qaEvents?.submit === true,
        invalid: button.__qaEvents?.invalid === true, disabled: button.disabled === true,
        categories: ["email","phone","postal","zip","name","address","country","required","incomplete","invalid","expired","expiry","expiration","security code","cvc","number","declined","unsupported","blocked","test mode","captcha","verification","missing","payment method","unable","incorrect","enter","agree","terms","select","provide","valid","fill"].filter(word =>
          [...document.querySelectorAll('[role=alert],[aria-invalid=true], [class*=Error], [class*=error]')].some(el =>
            el.getClientRects().length && [el.id,el.getAttribute("name"),el.innerText,el.getAttribute("aria-label")].join(" ").toLowerCase().includes(word))),
        emptyFields: ["email","name","tel","postal","address","country","expiry","card","cvc","phone"].filter(word =>
          [...button.form.elements].some(el => el.getClientRects().length && !el.value && [el.id,el.name,el.autocomplete].join(" ").toLowerCase().includes(word))),
        alert: [...document.querySelectorAll('[role=alert],[aria-invalid=true]')].some(el => el.getClientRects().length > 0),
        verification: /verify you are human|verification failed|security check/i.test(document.body.innerText),
        retry: /try again|something went wrong|unexpected error/i.test(document.body.innerText),
      }), undefined, { timeout: 2000 }).catch(() => null);
      if (flags) reportCheck("Hosted form events " + JSON.stringify(flags));
    }
    requireCheck(returned, "Stripe did not confirm the expected return route. " + submissionSummary());
  } finally {
    reportCheck(submitting ? "Stripe submission transport " + submissionSummary() : "Verification dependency " + dependencySummary());
    await context.close();
  }
}

function verifySplit(data) {
  requireCheck(data.currency === "USD" && data.total_cents === TEST_PRICE && data.item_subtotal_cents === 1000 &&
    data.delivery_cents === 0 && data.discount_cents === 0 && data.tax_cents === 50 &&
    data.fulfillment?.method === "PICKUP" && data.fulfillment.region === DOC_DB_REGION &&
    data.suppliers?.length === 2 && FIXTURES.every(f => {
      const group = data.suppliers.find(g => g.store === f.store);
      const line = group?.line_items?.[0];
      return group?.store_name === f.storeName && group.total_cents === f.total &&
        group.tax_cents === f.total - f.price && group.subtotal_cents === f.price &&
        group.line_items?.length === 1 && line.item === f.item && line.quantity === 1 && line.item_name === f.name;
    }), "Two-store quote or receipt mismatch.");
}
function assertPurchase(receipt, ids, statuses) {
  verifySplit(receipt);
  requireCheck(receipt.status === "PAYMENT_VERIFIED" && receipt.orders?.length === 2 &&
    new Set(ids).size === 2 && FIXTURES.every((f,i) => receipt.orders.some(o =>
      o.id === ids[i] && o.store === f.store && o.status === statuses[i])),
    "Two distinct orders with the expected independent statuses are required.");
}
async function stock(token) {
  return Promise.all(FIXTURES.map(async f => {
    const inventory = await read(API + "/api/stores/" + f.store + "/inventory-v2", { token });
    const matches = inventory.offers.filter(row => row.item === f.item && row.store === f.store);
    const row = matches[0];
    requireCheck(matches.length === 1 && row.currency === "USD" && row.price_cents === f.price &&
      row.tax_bps === 500 && row.stock_policy === "TRACKED" && Number.isSafeInteger(row.quantity_in_stock) &&
      row.quantity_in_stock >= 0 && (row.quantity_in_stock === 0 || row.availability === "AVAILABLE"),
      "Expected one exact tracked staging offer per store.");
    return row.quantity_in_stock;
  }));
}
function checkStock(before, after) {
  requireCheck(before.length === 2 && after.length === 2 && before.every((n,i) => n - after[i] === 1),
    "Inventory change was not exactly one unit per store.");
}
async function runSupplierUi(page, orderId, checkStep) {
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
    await checkStep(move.status);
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

async function runPurchase(config, browser, customer, manager, metadataToken) {
  const withAccount = config.canPurchase ? onAccount : onAccountApi;
  phase = "Staging deployment and sandbox fixture";
  await verifyDeployment(config, metadataToken);
  phase = "Admin purchasing assignment and supplier queue";
  await withAccount(browser, manager, async (managerToken, managerPage) => {
    const assignments = await read(API + MANAGED, { token: managerToken });
    requireCheck(Array.isArray(assignments.stores) && FIXTURES.every(fixture =>
      assignments.stores.some(store => store.id === fixture.store && store.name === fixture.storeName)),
    "QA Admin does not have both expected sandbox store assignments.");
    const before = new Set((await queueFor(managerToken)).map(row => row.id));
    const initial = await stock(managerToken);
    requireCheck(initial.every(n => n >= 1), "Insufficient inventory.");
    phase = "Verified customer and two-store quote";
    await withAccount(browser, customer, async (customerToken, customerPage) => {
      requireCheck(managerToken !== customerToken, "Customer and manager sessions must differ.");
      const checkAccess = async () => {
        const queue = await read(API + QUEUE, {token:customerToken});
        requireCheck(queue.assigned === false && queue.orders?.length === 0, "Customer could view supplier queue.");
      };
      await checkAccess();
      const quote = await read(API + CHECKOUT + "quote", {method:"POST",body:PURCHASE});
      verifySplit(quote);
      requireCheck(/^[0-9a-f]{64}$/.test(quote.quote_hash || ""), "Missing quote hash.");
      reportCheck("Two tracked offers, unassigned customer queue empty, pickup USD 6.30 + 4.20 = 10.50.");
      if (!config.canPurchase) return;
      phase = "One two-store draft";
      await verifyDeployment(config, metadataToken);
      const lookup = resume => read(API + "/api/order/createOrder", {
        method:"POST",token:customerToken,retryKey:config.retryKey,
        body:{...PURCHASE,quote_hash:quote.quote_hash,resume_only:resume},
      });
      const saved = await lookup(false);
      verifySplit(saved);
      requireCheck(ID.test(saved.id || "") && saved.payment_configured === true &&
        saved.status === "DRAFT" && saved.orders?.length === 0, "Checkout already attempted or not a sandbox draft.");
      const statusFor = () => read(API + CHECKOUT + saved.id + "/provider-status", {token:customerToken});
      phase = "One sandbox session and two reservations";
      const started = Date.now();
      const payment = await read(API + CHECKOUT + saved.id + "/payment", {method:"POST",token:customerToken});
      requireCheck(isPristineUnpaidProvider(await statusFor()), "Session is not pristine.");
      const pending = await lookup(true);
      requireCheck(pending.id === saved.id && pending.status === "PAYMENT_PENDING" && pending.orders?.length === 0,
        "Unexpected unpaid orders.");
      checkStock(initial, await stock(managerToken));
      reportCheck("One unit reserved at each store, zero orders before payment.");
      try {
        await runStripe(browser, payment, saved.id);
      } catch (error) {
        const state = await statusFor();
        reportCheck("Provider after stop: pristine=" + isPristineUnpaidProvider(state) + " paid=" + (state.payment_status === "paid"));
        throw error;
      }
      phase = "Webhook settlement before receipt";
      let candidates;
      const since = Date.now();
      do {
        const orders = await queueFor(managerToken);
        candidates = FIXTURES.map(f => differentOrder(orders,before,started,f));
        if (candidates.every(Boolean)) break;
        await delay(2500);
      } while (Date.now() - since < 80000);
      requireCheck(candidates.every(Boolean), "Both new paid orders were not visible before receipt.");
      const ids = candidates.map(o => o.id);
      const statuses = ids.map(() => "AWAITING_ACCEPTANCE");
      const paid = async () => {
        const state = await statusFor();
        requireCheck(state.session_status === "complete" && state.payment_status === "paid" &&
          state.intent_status === "succeeded" && state.has_payment_error === false, "Provider did not confirm one paid session.");
        const record = await lookup(true);
        requireCheck(record.id === saved.id, "Checkout identity changed.");
        assertPurchase(record,ids,statuses);
      };
      await paid();
      reportCheck("Paid intent succeeded. Two verified supplier orders before receipt refresh.");
      await checkAccess();
      const receipt = async () => assertPurchase(await read(API + CHECKOUT + saved.id,{token:customerToken}),ids,statuses);
      await receipt();
      for (const [i, id] of ids.entries()) {
        phase = FIXTURES[i].storeName + " independent pickup";
        await runSupplierUi(managerPage,id,async status => {
          statuses[i] = status;
          await receipt();
        });
        reportCheck(FIXTURES[i].storeName + " picked up. Other order remained " + statuses[1-i] + ".");
      }
      phase = "Customer receipt and final inventory";
      await paid();
      checkStock(initial,await stock(managerToken));
      await customerPage.context().route(API + CHECKOUT + saved.id, route =>
        route.request().method() === "GET" ? forwardWithoutRedirects(route) : route.abort());
      const page = await customerPage.goto(FRONTEND + "/checkout?purchase=" + saved.id, {waitUntil:"domcontentloaded"});
      requireCheck(page?.ok() && new URL(customerPage.url()).origin === FRONTEND, "Receipt unavailable.");
      await customerPage.getByRole("heading",{name:"Your purchase is confirmed",exact:true}).waitFor();
      for (const [i,id] of ids.entries()) {
        const card = customerPage.getByRole("article").filter({hasText:FIXTURES[i].storeName});
        await card.getByText("Order " + id + " · picked up",{exact:true}).waitFor();
      }
      await verifyDeployment(config,metadataToken);
      reportCheck("Both receipt cards show picked up. Net stock minus one at each store, no second deduction.");
    });
  });
}

async function main() {
  const metadataToken = process.env.QA_GITHUB_METADATA_TOKEN;
  delete process.env.QA_GITHUB_METADATA_TOKEN;
  const approval = JSON.parse(readFileSync(process.argv[2] || "qa/staging-purchase-approval.json", "utf8"));
  const config = pinnedConfig(approval);
  requireCheck(metadataToken, "The GitHub Actions metadata token is unavailable.");
  const accounts = readAccounts();
  const customer = accounts.find(account => account.name === "Customer");
  const manager = accounts.find(account => account.name === "Admin");
  if (!config.canPurchase) {
    await runPurchase(config, null, customer, manager, metadataToken);
    reportCheck("Completed read-only staging preflight: verified deployment, roles, sandbox inventory, and the exact pickup quote.");
    return;
  }
  const { chromium } = require("playwright");
  const browser = await chromium.launch();
  try {
    await runPurchase(config, browser, customer, manager, metadataToken);
  } finally {
    await browser.close();
  }
  reportCheck("Completed one sandbox payment, two supplier orders and two confirmed pickups.");
}

if (require.main === module) {
  main().catch(error => {
    // Playwright and network exceptions can contain credentials, session URLs or identifiers.
    const message = error instanceof SmokeError ? error.message : "A request or browser check failed.";
    console.error("::error file=qa/staging-purchase-smoke.cjs,title=Staging sandbox smoke::Stopped during " + phase + ". " + message);
    process.exitCode = 1;
  });
}
module.exports = {
  verifySplit, checkStock, pinnedConfig, validateSample, nextBuild, differentOrder, sandboxLocation, assertPurchase, FIXTURES, runPurchase,
  verifiedSandboxPayment, navigationFrameClass, allowStripeRoute, uniquePayControl,
  isPristineUnpaidProvider, typeStripeField, verifyStripeInputValidity, stripePaymentPost,
  checkoutCookieRead, embeddedWidgetRequest, allowHcaptchaRead, visibleVerification,
};
