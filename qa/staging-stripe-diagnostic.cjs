"use strict";

const { setTimeout: delay } = require("node:timers/promises");
const { API, readAccounts } = require("./staging-login.cjs");
const {
  backendRef, read, verifyPreSubmitFailure, onAccountApi, stripeHost, sandboxLocation, validateSample,
  RECOVERY_RUN, PRE_SUBMIT_ATTEMPTS, PURCHASE, OFFER, TEST_PRICE, FIXTURES,
} = require("./staging-purchase-smoke.cjs");

const STRIPE = "https://checkout.stripe.com";
const PINNED_BACKEND = "f8ba1f151ff02b7601316189b8c8ce2beb98ad1e";
const knownVerificationAssetHosts = new Set([
  "hcaptcha.com", "www.hcaptcha.com", "js.hcaptcha.com", "newassets.hcaptcha.com", "assets.hcaptcha.com",
  "accounts.hcaptcha.com", "api2.hcaptcha.com", "api.hcaptcha.com", "imgs.hcaptcha.com", "static.hcaptcha.com", "cdn.hcaptcha.com",
  "hcaptcha.net", "js.hcaptcha.net", "newassets.hcaptcha.net", "api.hcaptcha.net",
]);
const priorAttempts = [...PRE_SUBMIT_ATTEMPTS, {
  run: "48718832320", head: "923931448f907660f15936a9bd3d070f18c09750",
  failure: "Stopped during Staging deployment and sandbox fixture. Unexpected HTTP 403.",
}, {
  run: "48719412693", head: "351f3701a95f54afa49620e5be334843f06b389e",
  failure: "Stopped during Verifying the visible Stripe test mode and amount before entering the card. A request or browser check failed.",
  requiresRecoveredCheckout: true,
}, {
  run: "48842808580", head: "87fc0b56c677ac61050d98ba6fb5fbdb0794ab89",
  failure: "Stopped during Selecting a single Stripe Pay control before payment submission. A request or browser check failed.",
  requiresRecoveredCheckout: true,
}, {
  run: "48843833846", head: "24a7504f573093c8720db1026cc42584c1f10673",
  failure: "Stopped during Selecting a single Stripe Pay control before payment submission. The Stripe card form did not expose a supported Pay control.",
  requiresRecoveredCheckout: true,
}];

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

function inspectPaymentControls() {
  function nameClass(value) {
    const text = String(value || "").replace(/\s+/g, " ").trim();
    if (!text) return "none";
    if (/^Pay$/i.test(text)) return "pay";
    if (/^Pay now$/i.test(text)) return "pay_now";
    if (/^Pay(?: now)?\s+(?:USD\s*)?(?:US\s*)?\$\s*6\.30(?:\s*USD)?$/i.test(text)) return "pay_expected_total";
    if (/^Pay(?: now)?\s+\$?\s*6\.30\s*USD$/i.test(text)) return "pay_expected_total";
    if (/^Pay with Link$/i.test(text)) return "pay_with_link";
    if (/^Pay securely(?: now)?$/i.test(text)) return "pay_securely";
    if (/^Process payment$/i.test(text)) return "process_payment";
    if (/^(?:processing|submitting|loading|please wait|confirming)(?:\b|…)/i.test(text)) return "processing";
    if (/^(?:submit|complete|confirm) payment$/i.test(text)) return "submit_payment";
    if (/^Pay\b/i.test(text)) return "pay_other";
    return "other";
  }
  function markerClass(value) {
    const markers = {
      "hosted-payment-submit-button": "hosted_payment_submit", "checkout-payment-submit-button": "checkout_payment_submit",
      "checkout-submit-button": "checkout_submit", "payment-submit-button": "payment_submit",
      "submit-button": "generic_submit", "pay-button": "generic_pay",
    };
    if (!value) return "none";
    if (Object.hasOwn(markers, value)) return markers[value];
    return /(?:^|[-_])(?:pay|submit)(?:[-_]|$)/i.test(value) ? "other_pay_marker" : "other";
  }
  const selector = "button, input[type=submit], input[type=button], [role=button], [data-testid='hosted-payment-submit-button'], " +
    "[data-testid='checkout-payment-submit-button'], [data-testid='checkout-submit-button'], [data-testid='payment-submit-button']";
  return [...document.querySelectorAll(selector)].filter(element => {
    const style = getComputedStyle(element);
    return element.getClientRects().length > 0 && style.display !== "none" && style.visibility === "visible" && style.opacity !== "0";
  }).slice(0, 100).map(element => {
    const tag = element.tagName === "BUTTON" ? "button" : element.tagName === "INPUT" ? "input"
      : element.getAttribute("role") === "button" ? "role_button" : "marked_node";
    const type = ["submit", "button", "reset"].includes(element.type) ? element.type : "none";
    // A submit input's HTML label is safe to classify, but never inspect payment field values.
    const visibleLabel = element.innerText || (tag === "input" && ["submit", "button"].includes(type) ? element.getAttribute("value") : "");
    const labelledBy = (element.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean).slice(0, 10)
      .map(id => document.getElementById(id)?.innerText || "").join(" ");
    const enclosing = element.closest("form");
    const associated = enclosing || element.form;
    return {
      tag, type, visible_name: nameClass(visibleLabel), aria_name: nameClass(element.getAttribute("aria-label")),
      labelled_name: nameClass(labelledBy), title_name: nameClass(element.getAttribute("title")),
      marker: markerClass(element.getAttribute("data-testid")),
      default_button_type: tag === "button" && !element.hasAttribute("type"),
      submit_class: element.classList.contains("SubmitButton"), form: enclosing ? "enclosed" : associated ? "associated" : "none",
      form_has_card_marker: !!associated?.querySelector("input#cardNumber,input[autocomplete=cc-number],iframe[title*='card number' i]"),
      enabled: !element.matches(":disabled") && !element.closest("[inert],[aria-disabled='true']"),
      accessibility_exposed: !element.closest("[aria-hidden='true'],[hidden],[inert]"),
    };
  });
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

const hcaptchaHosts = new Set(["hcaptcha.com", "js.hcaptcha.com", "newassets.hcaptcha.com", "assets.hcaptcha.com", "api.hcaptcha.com"]);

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

function verificationDependency(url) {
  const host = url.hostname;
  if (/(?:^|\.)hcaptcha\.(?:com|net)$/.test(host)) return "hcaptcha";
  if (/(?:^|\.)recaptcha\.net$/.test(host) ||
    (/(?:^|\.)(?:google\.com|gstatic\.com)$/.test(host) && url.pathname.startsWith("/recaptcha/"))) return "recaptcha";
  if (host === "challenges.cloudflare.com") return "turnstile";
  if (/(?:^|\.)stripe\.com$/.test(host) && /captcha|challenge/.test(host)) return "stripe_verification";
  return /captcha|challenge/i.test(host) ? "other_verification" : null;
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
  const blockedVerification = new Set();
  function countTraffic(request, reason, frameClass) {
    const c = trafficClass(new URL(request.url()), request.method(), request.resourceType());
    const hostname = new URL(request.url()).hostname;
    const service = /^([a-z][a-z0-9-]{0,25}\.){1,2}stripe\.(com|network)$/.test(hostname) ? hostname : c.hostClass;
    const key = [reason, service, c.pathClass, c.method, c.resource, frameClass].join("/");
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
        const existing = allowExistingStripeRoute(target, frameClass) || allowHcaptchaRead(target, request, page);
        extraChild = !existing && allowStripeChildRead(target, method, frameClass);
        if (!existing && !extraChild) {
          blockedExternal++;
          const dependency = verificationDependency(target);
          if (dependency) {
            blockedChallengeOrigin++;
            const asset = knownVerificationAssetHosts.has(target.hostname) ? target.hostname : dependency + "_other";
            const type = ["script", "document", "fetch", "xhr", "image"].includes(request.resourceType()) ? request.resourceType() : "other";
            blockedVerification.add(asset + "/" + (["GET", "HEAD", "POST"].includes(method) ? method : "other") + "/" + type + "/" + frameClass);
          }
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
    const payControlGroups = new Map();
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
      try {
        visibleFrames.push(await frame.evaluate(inspectDocument));
        const controls = await frame.evaluate(inspectPaymentControls);
        for (const control of controls) {
          const fields = { frame: frame === page.mainFrame() ? "main" : "trusted_child", ...control };
          const key = JSON.stringify(fields);
          payControlGroups.set(key, (payControlGroups.get(key) || 0) + 1);
        }
      }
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
    report({ blocked_verification_dependency: [...blockedVerification].slice(0, 8).join(",") || "none" });
    const controls = [...payControlGroups.entries()].map(([group, count]) => ({ ...JSON.parse(group), count }));
    const priorityControl = control => control.submit_class || control.type === "submit" ||
      [control.visible_name, control.aria_name, control.labelled_name, control.title_name]
        .some(name => /^(?:pay|process|submit)/.test(name)) ||
      !["none", "other"].includes(control.marker);
    const relevant = controls.filter(priorityControl);
    for (const control of relevant.slice(0, 5)) report({ payment_control: true, ...control });
    report({ unreported_payment_control_groups: Math.max(0, relevant.length - 5) });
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
    process.env.GITHUB_REF === "refs/heads/qa/staging-stripe-pay-control" && metadataToken);
  phase = "backend-pin";
  requireCheck(await backendRef(metadataToken) === PINNED_BACKEND);
  phase = "prior-pre-card-failures";
  await Promise.all(priorAttempts.map(attempt => verifyPreSubmitFailure(attempt, metadataToken)));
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
    phase = "replacement-pending-checkout";
    // Require the existing replacement. Never save another checkout.
    const saved = await read(API + "/api/order/createOrder", {
      method: "POST", token, retryKey: "staging-pickup-" + RECOVERY_RUN + "-replacement-1",
      body: { ...PURCHASE, quote_hash: quote.quote_hash, resume_only: true },
    });
    const pending = saved.status === "PAYMENT_PENDING" && saved.payment_configured === true &&
      /^[a-f0-9]{24}$/.test(saved.id || "") && saved.currency === "USD" && saved.total_cents === TEST_PRICE &&
      saved.fulfillment?.method === "PICKUP" && saved.fulfillment.region === PURCHASE.region &&
      saved.suppliers?.length === 1 && saved.suppliers[0].store === OFFER.store &&
      saved.suppliers[0].line_items?.length === 1 && saved.suppliers[0].line_items[0].item === OFFER.item &&
      saved.suppliers[0].line_items[0].quantity === 1;
    report({ existing_checkout_pending: pending });
    requireCheck(pending);
    phase = "replacement-open-sandbox-session";
    requireCheck(await backendRef(metadataToken) === PINNED_BACKEND);
    const status = await read(API + "/api/order/checkout/" + saved.id + "/provider-status", { token });
    requireCheck(status.session_status === "open" && status.payment_status === "unpaid" &&
      status.intent_status === null && status.has_payment_error === false);
    // This endpoint retrieves the provider's existing session for a pending checkout.
    const payment = await read(API + "/api/order/checkout/" + saved.id + "/payment", { method: "POST", token });
    const sandboxAttested = payment?.sandbox === true && payment.amount_total === TEST_PRICE && payment.currency === "usd";
    report({ provider_sandbox_amount_attested: sandboxAttested });
    requireCheck(sandboxAttested && typeof payment?.url === "string");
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
  allowHcaptchaRead, navigationFrameClass, allowExistingStripeRoute, allowStripeChildRead, inspectPaymentControls,
};
