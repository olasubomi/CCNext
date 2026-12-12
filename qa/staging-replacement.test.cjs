const assert = require("node:assert/strict");
const { test } = require("node:test");
const { pinnedConfig, expiredUnpaid, isPristineUnpaidProvider } = require("./staging-purchase-smoke.cjs");
const input = require("./staging-purchase-approval.json");
const env = { GITHUB_ACTIONS: "true", GITHUB_REPOSITORY: "olasubomi/CCNext",
  GITHUB_REF: "refs/heads/qa/staging-purchase-smoke", GITHUB_RUN_ID: "123",
  GITHUB_EVENT_NAME: "push", GITHUB_RUN_ATTEMPT: "2" };
test("only second push attempt can submit, always with one replacement key", () => {
  const config = pinnedConfig(input, env);
  assert.equal(config.canPurchase, true);
  assert.equal(config.retryKey, "staging-pickup-48717358416-replacement-1");
  assert.equal(config.retryKey, pinnedConfig(input, {...env,GITHUB_RUN_ID:"456"}).retryKey);
  for (const attempt of ["1","3"]) assert.equal(pinnedConfig(input,{...env,GITHUB_RUN_ATTEMPT:attempt}).canPurchase,false);
  assert.throws(() => pinnedConfig({...input,replaceExpiredRun:"456"},env));
});
test("both provider and stored checkout must be terminal without payment", () => {
  const receipt = {status:"PAYMENT_FAILED",orders:[]};
  const state = {session_status:"expired",payment_status:"unpaid",intent_status:null,has_payment_error:false};
  assert.ok(expiredUnpaid(receipt,state));
  assert.ok(!expiredUnpaid({...receipt,orders:[{}]},state));
  assert.ok(!expiredUnpaid({...receipt,status:"PAYMENT_PENDING"},state));
  for (const change of [{session_status:"open"},{payment_status:"paid"},{intent_status:"processing"},{has_payment_error:true}])
    assert.ok(!expiredUnpaid(receipt,{...state,...change}));
  assert.ok(!isPristineUnpaidProvider(state));
  assert.ok(isPristineUnpaidProvider({...state,session_status:"open"}));
});
test("verification is confined to the hosted widget in its trusted frame", () => {
  const {allowHcaptchaRead, embeddedWidgetRequest} = require("./staging-purchase-smoke.cjs");
  const main = {url: () => "https://checkout.stripe.com/test"};
  const page = {mainFrame: () => main};
  const child = (url,parent) => ({url: () => url, parentFrame: () => parent});
  const stripe = child("https://js.stripe.com/",main);
  const widget = child("https://newassets.hcaptcha.com/",stripe);
  const target = new URL("https://api.hcaptcha.com/");
  const request = {frame: () => widget, method: () => "POST", resourceType: () => "xhr", isNavigationRequest: () => false};
  assert.ok(embeddedWidgetRequest(target,request,page));
  for (const frame of [main,stripe,child(widget.url(),child("https://example.com",main))])
    assert.ok(!embeddedWidgetRequest(target,{...request, frame: () => frame},page));
  for (const url of ["https://example.com","https://api.hcaptcha.com/siteverify","http://api.hcaptcha.com"])
    assert.ok(!embeddedWidgetRequest(new URL(url),request,page));
  assert.ok(!embeddedWidgetRequest(target,{...request,isNavigationRequest: () => true},page));
  const nav = {frame: () => child("",stripe), method: () => "GET", isNavigationRequest: () => true};
  assert.ok(allowHcaptchaRead(new URL(widget.url()),nav,page));
  assert.ok(!allowHcaptchaRead(new URL(widget.url()),{...nav, frame: () => main},page));
});
test("only the hosted cookie fetch is permitted", () => {
  const {checkoutCookieRead} = require("./staging-purchase-smoke.cjs");
  const frame = {url: () => "https://checkout.stripe.com/test"};
  const page = {mainFrame: () => frame};
  const url = new URL("https://checkout-cookies.stripe.com/");
  const req = {frame: () => frame, method: () => "GET", resourceType: () => "fetch", isNavigationRequest: () => false};
  assert.ok(checkoutCookieRead(url, req, page));
  assert.ok(!checkoutCookieRead(url, {...req,method: () => "POST"}, page));
  assert.ok(!checkoutCookieRead(url, {...req,isNavigationRequest: () => true}, page));
  assert.ok(!checkoutCookieRead(new URL("https://example.com/"), req, page));
});
