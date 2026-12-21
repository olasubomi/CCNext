"use strict";

const { setTimeout: delay } = require("node:timers/promises");
const TIMEOUT = 35_000;
const TEST_PRICE = 700;
const STRIPE = "https://checkout.stripe.com";
const amountPattern = "(?:USD\\s*)?(?:US\\s*)?\\$\\s*" + (TEST_PRICE / 100).toFixed(2).replace(".", "\\.") + "(?:\\s*USD)?";
const visibleAmount = new RegExp("^\\s*" + amountPattern + "\\s*$", "i");
const payWithAmount = new RegExp("^Pay\\s+" + amountPattern + "$", "i");
const labelledTotal = new RegExp("^Total(?: due| to pay)?\\s+" + amountPattern + "$", "i");
const stripeCardNumber = "input#cardNumber, input[name=cardnumber], input[autocomplete=cc-number]";
const ID = /^[a-f0-9]{24}$/;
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

function isPristineUnpaidProvider(body) {
  return body?.session_status === "open" && body.payment_status === "unpaid" && body.intent_status === null && body.has_payment_error === false;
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
  reportCheck("Verified the official Stripe origin and visible USD $7.00 at " + checkpoint + ".");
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
  reportCheck("Verified the open provider sandbox session attests to USD $7.00.");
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

const FRONTEND="https://staging.chopchow.app";
          const origin = 'https://chopchowserver2.onrender.com';
          async function send(path, init = {}) {
            return fetch(origin + path, { ...init, redirect: 'error', signal: AbortSignal.timeout(45_000) });
          }
          async function check(role) {
            const email = process.env[role.toUpperCase() + '_EMAIL'];
            const password = process.env[role.toUpperCase() + '_PASSWORD'];
            if (!email || !password) return 'Missing secrets';
            const signIn = await send('/api/user/signin', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ email, password }),
            });
            if (signIn.status === 401) return 'Invalid credentials';
            if (!signIn.ok) return 'Sign-in HTTP ' + signIn.status;
            const { data } = await signIn.json();
            if (data?.isVerified === false) return 'Unverified account';
            if (data?.isVerified !== true || typeof data.token !== 'string' ||
              typeof data.user?._id !== 'string' || !/^[a-f0-9]{24}$/i.test(data.user._id)) return 'Unexpected sign-in response';
            const headers = { Authorization: 'Bearer ' + data.token, Accept: 'application/json' };
            const store = '67379db2f44b473816807273';
            return {headers, store, id:data.user._id};
          }
const item="659b10b933b4e794f5fe5a57",inventory="6b288d8c93f3ea0bb4e78b56";
const name="Fried Beans", shop="Chop Chow Market US";
async function api(user,path,body,method=body?"POST":"GET",extra={}) {
  const r=await send("/api/"+path,{method,headers:{...user.headers,"Content-Type":"application/json",...extra},
    body:body?JSON.stringify(body):undefined});
  requireCheck(r.ok,"Staging HTTP "+r.status);
  return r.json();
}
function exact(q,store) {
  const s=q.suppliers[0], l=s.line_items[0];
  requireCheck(q.total_cents===700 && q.currency==="USD" && q.tax_cents===0 && q.delivery_cents===0 &&
    q.item_subtotal_cents===700 && q.discount_cents===0 && q.fulfillment.method==="PICKUP" &&
    q.suppliers.length===1 && s.store===store && s.store_name===shop && s.line_items.length===1 &&
    l.item===item && l.quantity===1 && l.unit_price_cents===700 && l.item_name===name,"Unexpected pickup quote");
}
async function main(){
  requireCheck(process.env.GITHUB_RUN_ATTEMPT==="1" && process.env.GITHUB_REF==="refs/heads/qa/ccd484-one-meal","Wrong run");
  phase="Staging customer and owner";
  const customer=await check("customer"), owner=await check("supplier");
  requireCheck(customer.id && owner.id && owner.id!==customer.id,"QA access failed");
  const store=owner.store, path="stores/"+store+"/inventory-v2", queue="order/supplier-orders";
  const offers=async()=> (await api(owner,path)).offers.find(o=>o.id===inventory && o.item===item && o.store===store);
  const offer=await offers();
  requireCheck(offer?.revision===1 && offer.availability==="UNAVAILABLE" && offer.quantity_in_stock===null && offer.stock_policy==="MADE_TO_ORDER" &&
    offer.price_cents===700 && offer.tax_bps===0 && offer.item_name===name,"Unexpected initial stock");

  const admin=await check("admin");
  requireCheck(admin.id && ![owner.id,customer.id].includes(admin.id),"Distinct administrator required");
  const refunds="order/pickup-refunds";
  requireCheck((await api(admin,refunds)).orders.length===0,"Admin queue must start empty");
  const prior=await api(owner,queue);
  const ours=prior.orders.filter(o=>o.store_name===shop);
  requireCheck(prior.pickup_refunds_enabled && prior.assigned && !prior.next && ours.length===1 &&
    ours[0].status==="FULFILLED" && ours[0].total_cents===5500,"Prior order or gate changed");
  reportCheck("Three verified accounts. Empty refund queue. Prior pan fulfilled.");
  requireCheck((await api(customer,"order/checkout/sample")).payment_configured===true,"Test mode unavailable");
  const browser=await require("playwright").chromium.launch();
  try{
    phase="Publish staging offer";
    await api(owner,path+"/"+inventory,{revision:1,availability:"AVAILABLE"},"PATCH");
    phase="Verify one pickup";
    const basket={method:"PICKUP",region:"SAN_DIEGO_CA",items:[{item,store,quantity:1}]};
    const q=await api(customer,"order/checkout/quote",basket);
    exact(q,store);
    phase="Save one draft";
    const draft=await api(customer,"order/createOrder",{...basket,quote_hash:q.quote_hash},"POST",{"Idempotency-Key":"ccd484-one-fried-beans-20261221-usd7"});
    exact(draft,store);
    requireCheck(draft.status==="DRAFT" && draft.payment_configured && ID.test(draft.id),"Draft required");
    const receipt="order/checkout/"+draft.id;
    phase="Request one test session";
    const payment=await api(customer,receipt+"/payment",{});
    const provider=()=>api(customer,receipt+"/provider-status");
    requireCheck(isPristineUnpaidProvider(await provider()),"Expected untouched sandbox checkout");

    const reserved=await offers();
    requireCheck(reserved.revision===3 && reserved.quantity_in_stock===null,"Reservation mismatch");
    phase="Unlist after reserving one meal";
    await api(owner,path+"/"+inventory,{revision:3,availability:"UNAVAILABLE"},"PATCH");
    requireCheck((await offers()).availability==="UNAVAILABLE","Unexpected listing");
    reportCheck("USD 7 meal reserved and unlisted. Open unpaid test session verified.");
    await runStripe(browser,payment,draft.id);
    phase="Payment confirmation";
    const status=await provider();
    requireCheck(status.payment_status==="paid" && status.intent_status==="succeeded" && status.session_status==="complete","Payment unconfirmed");
    reportCheck("Stripe sandbox confirmed one USD 7 payment");
    const paid=await api(customer,receipt);
    exact(paid,store);
    requireCheck(paid.status==="PAYMENT_VERIFIED" && paid.orders.length===1 && paid.orders[0].store===store,"Unexpected receipt");
    const id=paid.orders[0].id;
    const find=async()=> (await api(owner,queue)).orders.find(o=>o.id===id);
    const order=await find();
    requireCheck(ID.test(id) && order?.store_name===shop && order.method==="PICKUP" && order.total_cents===700 &&
      order.items.length===1 && order.items[0].name===name && order.items[0].quantity===1 &&
      order.status==="AWAITING_ACCEPTANCE","Unexpected order");
    phase="Report unavailable meal";
    const rejected=await api(owner,queue+"/"+id+"/cancel",{unavailable:[0]});
    const review=(await api(admin,refunds)).orders;
    const held=await offers();
    requireCheck(rejected.status==="REFUND_PENDING" && (await find()).status==="REFUND_PENDING" &&
      (await api(customer,receipt)).orders[0].status==="REFUND_PENDING" &&
      held.stock_review_required && held.availability==="UNAVAILABLE" && held.revision===5 &&
      review.length===1 && review[0].id===id && review[0].reason==="SUPPLIER_UNAVAILABLE" &&
      !review[0].approved && review[0].total_cents===700 && review[0].currency==="USD","Unexpected pending allocation");
    reportCheck("Customer, supplier and admin agree on pending cancellation. Meal held.");
    phase="One admin approval";
    const result=await api(admin,refunds+"/"+id+"/approve",{});
    reportCheck("Approval response "+(result.status==="REFUNDED"?"confirmed":"pending"));
    phase="Refund readback";
    for(let i=0;i<20;i++){
      const final=await api(customer,receipt);
      if(final.status==="REFUNDED" && final.orders[0].status==="REFUNDED" && final.orders[0].refund_cents===700){
        const end=await offers();
        requireCheck((await find()).status==="REFUNDED" && (await api(admin,refunds)).orders.length===0 &&
          end.revision===6 && end.quantity_in_stock===null && end.availability==="UNAVAILABLE" && end.stock_review_required,
          "History or inventory mismatch");
        reportCheck("Verified USD 7 refund, supplier history, empty admin queue and unlisted made-to-order meal.");
        return;
      }
      await delay(3000);
    }
    throw new SmokeError("Refund needs reconciliation");
  } finally {
    await browser.close();
    const end=await offers();
    if(end?.availability==="AVAILABLE" && [2,3].includes(end.revision)){
      await api(owner,path+"/"+inventory,{revision:end.revision,availability:"UNAVAILABLE"},"PATCH");
    }
  }
}
main().catch(e=>{console.log("::error::"+phase+" "+(e instanceof SmokeError?e.message:"stopped for review"));process.exitCode=1;});
