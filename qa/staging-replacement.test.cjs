const assert = require("node:assert/strict");
const { test } = require("node:test");
const { pinnedConfig, FIXTURES, verifySplit, checkStock, assertPurchase, isPristineUnpaidProvider } = require("./staging-purchase-smoke.cjs");
const input = require("./staging-purchase-approval.json");
const env = { GITHUB_ACTIONS: "true", GITHUB_REPOSITORY: "olasubomi/CCNext",
  GITHUB_REF: "refs/heads/qa/staging-purchase-smoke", GITHUB_RUN_ID: "123",
  GITHUB_EVENT_NAME: "push", GITHUB_RUN_ATTEMPT: "2" };
test("only second push attempt can submit, always with one two-store key", () => {
  const config = pinnedConfig(input, env);
  assert.equal(config.canPurchase, true);
  assert.equal(config.retryKey, "staging-pickup-two-20261213-01");
  assert.equal(config.retryKey, pinnedConfig(input, {...env,GITHUB_RUN_ID:"456"}).retryKey);
  for (const attempt of ["1","3"]) assert.equal(pinnedConfig(input,{...env,GITHUB_RUN_ATTEMPT:attempt}).canPurchase,false);
  assert.throws(() => pinnedConfig({...input,approvedCents:630},env));
});
test("one receipt requires two distinct, correctly scoped orders", () => {
  const ids = ["a","b"], statuses = ["FULFILLED","AWAITING_ACCEPTANCE"];
  const receipt = {status:"PAYMENT_VERIFIED", currency:"USD",total_cents:1050,item_subtotal_cents:1000,
    tax_cents:50,delivery_cents:0,discount_cents:0,fulfillment:{method:"PICKUP",region:"DURHAM_NC"},
    suppliers: FIXTURES.map(f => ({store:f.store,store_name:f.storeName,total_cents:f.total,
      subtotal_cents:f.price,tax_cents:f.total-f.price,line_items:[{item:f.item,item_name:f.name,quantity:1}]})),
    orders: FIXTURES.map((f,i) => ({id:ids[i],status:statuses[i],store:f.store}))};
  assertPurchase(receipt,ids,statuses);
  assert.throws(() => assertPurchase(receipt,ids.toReversed(),statuses));
  assert.throws(() => assertPurchase(receipt,ids,statuses.toReversed()));
  assert.throws(() => assertPurchase(receipt,["a","a"],statuses));
  assert.throws(() => verifySplit({...receipt,total_cents:630}));
  assert.throws(() => verifySplit({...receipt,suppliers:receipt.suppliers.slice(0,1)}));
});
test("reserve exactly one unit per supplier", () => {
  checkStock([8,5],[7,4]);
  for (const stock of [[6,5],[8,5],[7,3]]) assert.throws(() => checkStock([8,5],stock));
  assert.ok(!isPristineUnpaidProvider({session_status:"complete",payment_status:"paid"}));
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
