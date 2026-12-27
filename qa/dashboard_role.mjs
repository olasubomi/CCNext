import assert from "node:assert/strict";
import { loginRole, rememberRole } from "../src/util/dashboardRole.mjs";

const saved = new Map();
globalThis.localStorage = { setItem: (k, v) => saved.set(k, v), getItem: k => saved.get(k) };
const account = { _id: "a", user_type: ["customer", "supplier"] };
assert.equal(loginRole(account), "supplier");
assert.equal(loginRole({...account, super_app_admin:true}), "admin");
rememberRole(account, "customer");
assert.equal(loginRole(account), "customer");
assert.equal(loginRole({...account, _id:"b"}), "supplier");
rememberRole(account, "supplier");
assert.equal(loginRole({...account, user_type:["customer"]}), "customer");
assert.equal(loginRole({user_type:"driver"}), "driver");
rememberRole(account, "admin");
assert.equal(loginRole(account), "supplier");
console.log("Dashboard role defaults, explicit choices, account isolation and revoked roles passed");
