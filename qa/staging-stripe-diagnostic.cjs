"use strict";

const { setTimeout: delay } = require("node:timers/promises");
const { API, readAccounts } = require("./staging-login.cjs");
const {
  backendRef, read, verifyPreSubmitFailure, onAccountApi, stripeHost, sandboxLocation, validateSample,
  RECOVERY_RUN, PRE_SUBMIT_ATTEMPTS, PURCHASE, OFFER, TEST_PRICE, FIXTURES,
} = require("./staging-purchase-smoke.cjs");

const STRIPE = "https://checkout.stripe.com";
const PINNED_BACKEND = "a60f614ce1bfe258201833b555b6bd7d1abe27e1";
const LATEST_PRE_CARD_ATTEMPT = {
  run: "48719412693", head: "351f3701a95f54afa49620e5be334843f06b389e",
  failure: "Stopped during Verifying the visible Stripe test mode and amount before entering the card. A request or browser check failed.",
  requiresRecoveredCheckout: true,
};

let phase = "workflow-identity";
function requireCheck(condition) {
  if (!condition) throw new Error("diagnostic-guard");
}
function report(fields) {
  const values = Object.entries(fields).map(([key, value]) => key + "=" + value).join(" ");
  console.log("::notice file=qa/staging-stripe-diagnostic.cjs,title=Staging Stripe diagnostic::" + values);
}

function transportFailure(error) {
  const code = error?.cause?.code || error?.code;
  if (["AbortError", "TimeoutError"].includes(error?.name) ||
    ["ETIMEDOUT", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT"].includes(code)) return "timeout";
  if (["ECONNRESET", "EPIPE", "ECONNREFUSED", "EAI_AGAIN", "UND_ERR_SOCKET"].includes(code)) return "connection_interrupted";
  return "other_transport_failure";
}

function sampleFacts(sample) {
  const object = !!sample && typeof sample === "object" && !Array.isArray(sample);
  const items = Array.isArray(sample?.items) ? sample.items : [];
  return {
    sample_object: object,
    sample_sandbox_flag_present: object && Object.hasOwn(sample, "payment_configured"),
    sample_sandbox_configured: object && sample.payment_configured === true,
    sample_region_matches: object && sample.region === PURCHASE.region,
    sample_fixture_count_matches: items.length === FIXTURES.length,
    sample_fixture_pairs_match: FIXTURES.every(fixture => items.some(row => row &&
      row.item === fixture.item && row.store === fixture.store && row.name === fixture.name && row.quantity === 1)),
  };
}

async function readStagingSample({ request = fetch, pause = delay } = {}) {
  const sampleUrl = API + "/api/order/checkout/sample";
  const transientStatuses = new Set([408, 425, 429, 500, 502, 503, 504]);
  for (const attempt of [1, 2]) {
    let response;
    let stage = "transport";
    try {
      response = await request(sampleUrl, {
        method: "GET", headers: { Accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(22_000),
      });
      stage = "response";
      if (!response.ok || response.redirected) {
        const retryAfter = response.headers.get("retry-after");
        const afterMs = !retryAfter ? 0 : /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now();
        const retry = attempt === 1 && !response.redirected && transientStatuses.has(response.status) &&
          Number.isFinite(afterMs) && afterMs <= 3_000;
        report({ sample_attempt: attempt, sample_http: response.status, sample_redirected: response.redirected, sample_retry: retry });
        await response.body?.cancel().catch(() => {});
        requireCheck(retry);
        await pause(Math.max(1_500, afterMs));
        continue;
      }
      stage = "body";
      const sample = await response.json();
      stage = "schema";
      const facts = sampleFacts(sample);
      report({ sample_attempt: attempt, sample_http: response.status, sample_json: true, ...facts });
      requireCheck(Object.values(facts).every(Boolean));
      validateSample(sample);
      return sample;
    } catch (error) {
      if (stage === "response" || stage === "schema") throw error;
      const failure = stage === "body" && error instanceof SyntaxError ? "invalid_json" : transportFailure(error);
      const retry = attempt === 1 && ["timeout", "connection_interrupted"].includes(failure);
      report({ sample_attempt: attempt, sample_http: response?.status || 0, sample_failure: failure, sample_retry: retry });
      requireCheck(retry);
      await pause(1_500);
    }
  }
}

function inspectDocument() {
  function visible(element) {
    const style = getComputedStyle(element);
    return element.getClientRects().length > 0 && style.display !== "none" &&
      style.visibility === "visible" && style.opacity !== "0";
  }
  function textOf(element) {
    return (element.innerText || element.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
  }
  const body = document.body;
  const shownText = body?.innerText || "";
  const leaves = [...document.querySelectorAll("span,div,p,strong,button,[role=status],[role=heading]")]
    .filter(node => node.childElementCount === 0 && visible(node)).map(textOf);
  const bodyText = shownText.replace(/\s+/g, " ");
  const payButtons = [...document.querySelectorAll("button,[role=button],input[type=submit]")]
    .filter(visible).map(textOf).filter(text => /^pay(?:\s|$)/i.test(text));
  const amount = "(?:USD\\s*)?(?:US\\s*)?\\$\\s*6\\.30(?:\\s*USD)?";
  const totalNodes = [...document.querySelectorAll(".PaymentHeader-amount, [data-testid='total-amount'], [data-testid='checkout-total'], [data-testid='product-summary-total-amount']")].filter(visible);
  const exactDollars = new RegExp("(^|[^0-9.])(?:" + amount + ")(?![0-9.,])", "i");
  return {
    exactBadge: leaves.some(text => /^(test mode|sandbox)$/i.test(text)),
    semanticBadge: /\b(?:test mode|sandbox mode|test environment|test payment|test data|stripe sandbox|testing mode)\b/i.test(bodyText),
    exactDollars: exactDollars.test(bodyText),
    isoAmount: /\b(?:USD\s+6\.30|6\.30\s+USD)\b/i.test(bodyText),
    alternateDecimal: /(?:US\s*)?\$\s*6,30(?![0-9.,])/i.test(bodyText),
    payControl: payButtons.length,
    payWithExactTotal: payButtons.some(text => exactDollars.test(text)),
    namedExactTotal: totalNodes.some(node => exactDollars.test(textOf(node))) ||
      new RegExp("\\btotal(?: due| to pay)?\\s+" + amount + "(?![0-9.,])", "i").test(bodyText),
    visibleCardInput: [...document.querySelectorAll("input#cardNumber,input[name=cardnumber],input[autocomplete=cc-number],input[name='number']")].filter(visible).length,
    captcha: /\b(?:captcha|verify you are human|verify that you are human|human verification)\b/i.test(bodyText) ||
      [...document.querySelectorAll("iframe")].filter(visible).some(frame => /captcha|challenge/i.test(frame.getAttribute("title") || "")),
    challenge: /\b(?:checking your browser|verify to continue|checking if the site connection is secure|additional verification required|security check)\b/i.test(bodyText),
    expired: /\b(?:checkout session expired|this session has expired|payment link has expired|link expired|checkout has expired)\b/i.test(bodyText),
    error: /\b(?:something went wrong|unable to load|an unexpected error|payment link is inactive|no longer active)\b/i.test(bodyText),
    visibleAlert: [...document.querySelectorAll("[role=alert]")].filter(visible).length,
    visibleForm: [...document.querySelectorAll("form")].filter(visible).length,
    runtimeScripts: document.scripts?.length || 0,
    visibleText: bodyText.trim().length > 0,
    documentReady: document.readyState === "complete",
  };
}

function isExistingPageInit(url, method) {
  return method === "POST" && url.hostname === "api.stripe.com" &&
    /^\/v1\/payment_pages\/[a-zA-Z0-9_-]+\/init\/?$/.test(url.pathname);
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
  } catch { /* A navigation can start before Playwright knows its frame. */ }
  const hint = request.headers()?.["sec-fetch-dest"];
  if (["iframe", "frame"].includes(hint)) return "child_header_only";
  if (hint === "document") return "main_header_only";
  return "unknown_navigation";
}

function isStripeChildDocument(url) {
  const stripeSubdomain = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+stripe\.com$/;
  let path;
  try { path = decodeURIComponent(url.pathname); }
  catch { return false; }
  return url.protocol === "https:" && !url.port && !url.username && !url.password && stripeSubdomain.test(url.hostname) &&
    !/captcha|challenge/i.test(url.hostname) && !/\/(?:captcha|challenge|hcaptcha|recaptcha)(?:\/|$)/i.test(path);
}

function allowExistingStripeRoute(url, frameClass) {
  return stripeHost(url) && (["not_navigation", "child_frame", "child_header_only"].includes(frameClass) || url.origin === STRIPE);
}

function allowStripeChildRead(url, method, frameClass) {
  return frameClass === "child_frame" && ["GET", "HEAD"].includes(method) && isStripeChildDocument(url);
}

function trafficClass(url, verb, type) {
  const method = ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(verb) ? verb : "OTHER";
  const resource = ["document", "script", "stylesheet", "image", "font", "xhr", "fetch", "ping"].includes(type) ? type : "other";
  const host = url.hostname;
  const hostClass = host === "checkout.stripe.com" ? "stripe_checkout"
    : host === "api.stripe.com" ? "stripe_api"
    : /(?:^|\.)(?:stripeassets\.com|stripecdn\.com)$/.test(host) ? "stripe_static"
    : /^(?:m|q|r)\.stripe\.(?:com|network)$/.test(host) ? "stripe_telemetry"
    : /(?:^|\.)(?:stripe\.com|stripe\.network)$/.test(host) ? "stripe_service"
    : /(?:^|\.)(?:hcaptcha\.com|recaptcha\.net)$/.test(host) ? "challenge_service"
    : /(?:^|\.)link\.com$/.test(host) ? "link_service"
    : "other_external";
  const path = url.pathname;
  const pathClass = /\/(?:confirm|submit|capture)(?:\/|$)/i.test(path) ? "payment_action"
    : isExistingPageInit(url, method) ? "known_page_init"
    : /\/(?:payment[_-]pages|elements[_-]sessions|checkout[_-]sessions)(?:\/|$)/i.test(path) ? "checkout_api_family"
    : /\/(?:init|bootstrap|config)(?:\/|$)/i.test(path) ? "initialization_family"
    : resource === "document" ? "document"
    : /^(script|stylesheet|image|font)$/.test(resource) ? "asset"
    : /^(?:stripe_telemetry)$/.test(hostClass) || resource === "ping" ? "telemetry"
    : "other";
  return { hostClass, pathClass, method, resource };
}

async function inspectExistingPage(browser, hostedUrl) {
  const url = sandboxLocation(hostedUrl);
  const context = await browser.newContext({ serviceWorkers: "block", acceptDownloads: false });
  let blockedExternal = 0;
  let blockedProviderMutation = 0;
  let blockedChallengeOrigin = 0;
  let providerInit = 0;
  let pageErrors = 0;
  let consoleErrors = 0;
  let extraChildReads = 0;
  const buckets = new Map();
  function countTraffic(request, reason, frameClass) {
    const c = trafficClass(new URL(request.url()), request.method(), request.resourceType());
    const key = [reason, c.hostClass, c.pathClass, c.method, c.resource, frameClass].join("/");
    buckets.set(key, (buckets.get(key) || 0) + 1);
  }
  try {
    await context.routeWebSocket(/.*/, socket => socket.close());
    const page = await context.newPage();
    await context.route("**/*", async route => {
      const request = route.request();
      let response;
      let frameClass = "unknown_navigation";
      let extraChild = false;
      try {
        const target = new URL(request.url());
        const method = request.method();
        frameClass = navigationFrameClass(request, page);
        const existing = allowExistingStripeRoute(target, frameClass);
        extraChild = !existing && allowStripeChildRead(target, method, frameClass);
        if (!existing && !extraChild) {
          blockedExternal++;
          if (/captcha|challenge/i.test(target.hostname)) blockedChallengeOrigin++;
          countTraffic(request, "blocked_origin", frameClass);
          return await route.abort();
        }
        if (extraChild) extraChildReads++;
        if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
          if (!["not_navigation", "child_frame", "child_header_only"].includes(frameClass) || !isExistingPageInit(target, method)) {
            blockedProviderMutation++;
            countTraffic(request, "blocked_non_read", frameClass);
            return await route.abort();
          }
          providerInit++;
        }
        response = await route.fetch({ maxRedirects: 0, timeout: 18_000 });
        const redirect = response.status() >= 300 && response.status() < 400 && response.headers().location;
        if (redirect) {
          const destination = new URL(redirect, target);
          if (method === "POST" || (!allowExistingStripeRoute(destination, frameClass) && !allowStripeChildRead(destination, method, frameClass))) {
            blockedExternal++;
            countTraffic(request, extraChild ? "provider_child_read_blocked_redirect" : "blocked_redirect", frameClass);
            return await route.abort();
          }
        }
        const status = response.status();
        const result = status === 403 ? "forbidden" : status === 429 ? "rate_limited"
          : status >= 500 ? "5xx" : status >= 400 ? "other_4xx" : status >= 300 ? "3xx" : "ok";
        countTraffic(request, (extraChild ? "provider_child_read_" : "forwarded_") + result, frameClass);
        await route.fulfill({ response });
      } catch {
        try { countTraffic(request, extraChild ? "provider_child_read_error" : "request_error", frameClass); }
        catch { /* The request shape could not be classified. */ }
        await route.abort().catch(() => {});
      } finally {
        await response?.dispose().catch(() => {});
      }
    });

    page.on("pageerror", () => { pageErrors++; });
    page.on("console", event => { if (event.type() === "error") consoleErrors++; });
    let load = "unavailable";
    let documentStatus = 0;
    let documentHtml = false;
    try {
      const response = await page.goto(url.href, { waitUntil: "domcontentloaded", timeout: 25_000 });
      load = response?.ok() ? "ok" : response ? "http-error" : "no-document";
      documentStatus = response?.status() || 0;
      documentHtml = /(?:^|;)\s*text\/html(?:;|$)/i.test(response?.headers()?.["content-type"] || "");
    } catch { load = "navigation-error"; }
    await delay(15_000);
    const officialMainOrigin = (() => {
      try { return new URL(page.url()).origin === STRIPE; } catch { return false; }
    })();
    const visibleFrames = [];
    let trustedFrames = 0;
    let embeddedChallengeFrame = 0;
    let trustedFrameInspectionErrors = 0;
    for (const frame of page.frames()) {
      let origin;
      try { origin = new URL(frame.url()); } catch { continue; }
      if (frame === page.mainFrame()) {
        if (!officialMainOrigin) continue;
      } else {
        try {
          if (!await (await frame.frameElement()).isVisible()) continue;
        } catch { continue; }
        if (/captcha|challenge/i.test(origin.hostname)) embeddedChallengeFrame++;
        if (!stripeHost(origin) && !isStripeChildDocument(origin)) continue;
        trustedFrames++;
      }
      try { visibleFrames.push(await frame.evaluate(inspectDocument)); }
      catch { trustedFrameInspectionErrors++; }
    }
    const any = key => visibleFrames.some(frame => frame[key] === true);
    const total = key => visibleFrames.reduce((sum, frame) => sum + frame[key], 0);
    report({
      browser_load: load, stripe_origin: officialMainOrigin,
      document_http: documentStatus, html_document: documentHtml, visible_document_text: any("visibleText"),
      complete_document: any("documentReady"), runtime_scripts: total("runtimeScripts"),
      visible_forms: total("visibleForm"), browser_page_errors: pageErrors, browser_console_errors: consoleErrors,
      exact_test_badge: any("exactBadge"), semantic_test_badge: any("semanticBadge"),
      major_exact_dollars: any("exactDollars"), major_iso_amount: any("isoAmount"),
      major_alternate_decimal: any("alternateDecimal"), named_exact_total: any("namedExactTotal"),
      visible_pay_controls: total("payControl"), pay_with_exact_total: any("payWithExactTotal"),
      visible_card_inputs: total("visibleCardInput"), trusted_visible_frames: trustedFrames,
      trusted_frame_inspection_errors: trustedFrameInspectionErrors,
      captcha_signal: any("captcha"), challenge_signal: any("challenge"), embedded_challenge_frames: embeddedChallengeFrame,
      expired_signal: any("expired"), error_signal: any("error"), visible_alerts: total("visibleAlert"),
      blocked_external_requests: blockedExternal, blocked_challenge_requests: blockedChallengeOrigin,
      blocked_provider_posts: blockedProviderMutation, approved_provider_init_posts: providerInit,
      approved_provider_child_reads: extraChildReads,
    });
    const priority = key => Number(!key.startsWith("forwarded_ok/"));
    const observed = [...buckets.entries()].sort((left, right) => priority(right[0]) - priority(left[0]) || right[1] - left[1]);
    for (const [group, count] of observed.slice(0, 24)) report({ traffic_group: group, count });
    report({ unreported_traffic_groups: Math.max(0, observed.length - 24) });
  } finally {
    await context.close();
  }
}

async function main() {
  const metadataToken = process.env.QA_GITHUB_METADATA_TOKEN;
  delete process.env.QA_GITHUB_METADATA_TOKEN;
  const customer = readAccounts().find(account => account.name === "Customer");
  requireCheck(process.env.GITHUB_ACTIONS === "true" && process.env.GITHUB_REPOSITORY === "olasubomi/CCNext" &&
    process.env.GITHUB_REF === "refs/heads/qa/staging-stripe-diagnostic" && metadataToken);
  phase = "backend-pin";
  requireCheck(await backendRef(metadataToken) === PINNED_BACKEND);
  phase = "prior-pre-card-failures";
  await Promise.all([...PRE_SUBMIT_ATTEMPTS, LATEST_PRE_CARD_ATTEMPT].map(attempt => verifyPreSubmitFailure(attempt, metadataToken)));
  phase = "staging-sandbox-configuration";
  await readStagingSample();
  phase = "verified-customer";
  await onAccountApi(null, customer, async token => {
    phase = "exact-pickup-quote";
    const quote = await read(API + "/api/order/checkout/quote", { method: "POST", body: PURCHASE });
    requireCheck(quote.total_cents === TEST_PRICE && quote.currency === "USD" && quote.fulfillment?.method === "PICKUP" &&
      quote.suppliers?.length === 1 && quote.suppliers[0].store === OFFER.store &&
      quote.suppliers[0].line_items?.length === 1 && quote.suppliers[0].line_items[0].item === OFFER.item &&
      quote.suppliers[0].line_items[0].quantity === 1 && /^[a-f0-9]{64}$/.test(quote.quote_hash || ""));
    phase = "original-pending-checkout";
    // The earlier exact job proofs establish that this checkout key already exists.
    const saved = await read(API + "/api/order/createOrder", {
      method: "POST", token, retryKey: "staging-pickup-" + RECOVERY_RUN, body: { ...PURCHASE, quote_hash: quote.quote_hash },
    });
    const pending = saved.status === "PAYMENT_PENDING" && saved.payment_configured === true &&
      /^[a-f0-9]{24}$/.test(saved.id || "") && saved.currency === "USD" && saved.total_cents === TEST_PRICE &&
      saved.fulfillment?.method === "PICKUP" && saved.fulfillment.region === PURCHASE.region &&
      saved.suppliers?.length === 1 && saved.suppliers[0].store === OFFER.store &&
      saved.suppliers[0].line_items?.length === 1 && saved.suppliers[0].line_items[0].item === OFFER.item &&
      saved.suppliers[0].line_items[0].quantity === 1;
    report({ existing_checkout_pending: pending });
    requireCheck(pending);
    phase = "original-open-sandbox-session";
    requireCheck(await backendRef(metadataToken) === PINNED_BACKEND);
    // This endpoint retrieves the provider's existing session for a pending checkout.
    const payment = await read(API + "/api/order/checkout/" + saved.id + "/payment", { method: "POST", token });
    requireCheck(typeof payment?.url === "string");
    sandboxLocation(payment.url);
    phase = "browser-only-diagnostic";
    const { chromium } = require("playwright");
    const browser = await chromium.launch();
    try { await inspectExistingPage(browser, payment.url); }
    finally { await browser.close(); }
  });
  report({ diagnostic_completed: true });
}

if (require.main === module) {
  main().catch(() => {
    console.error("::error file=qa/staging-stripe-diagnostic.cjs,title=Staging Stripe diagnostic::blocked_phase=" + phase);
    process.exitCode = 1;
  });
}
module.exports = {
  isExistingPageInit, inspectDocument, inspectExistingPage, trafficClass, readStagingSample,
  navigationFrameClass, allowExistingStripeRoute, allowStripeChildRead,
};
