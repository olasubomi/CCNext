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
