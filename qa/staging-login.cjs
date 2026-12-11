"use strict";

const { appendFileSync } = require("node:fs");

const FRONTEND = "https://staging.chopchow.app";
const API = "https://chopchowserver2.onrender.com";
const SIGN_IN = API + "/api/user/signin";
const TIMEOUT = 30_000;
const ACCOUNTS = [
  ["Customer", "CUSTOMER"],
  ["Supplier", "SUPPLIER"],
  ["Admin", "ADMIN"],
  ["Driver", "DRIVER"],
  ["Second customer", "SECOND_CUSTOMER"],
];
const RESULT = {
  success: "Login success",
  invalid: "Invalid credentials",
  unverified: "Unverified account",
  missing: "Missing secrets",
  server: "Server or network error",
  unexpected: "Unexpected response or test error",
};

function readAccounts() {
  return ACCOUNTS.map(([name, key]) => {
    const loginKey = `QA_${key}_LOGIN`;
    const passwordKey = `QA_${key}_PASSWORD`;
    const account = {
      name,
      login: process.env[loginKey],
      password: process.env[passwordKey],
    };
    delete process.env[loginKey];
    delete process.env[passwordKey];
    return account;
  });
}

async function readStoreData(path, token) {
  try {
    const response = await fetch(API + path, {
      method: "GET",
      headers: { Accept: "application/json", Authorization: "Bearer " + token },
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (response.status === 401 || response.status === 403) return { result: "Access denied" };
    if (!response.ok) return { result: "Read error" };
    return { result: "Available", body: await response.json() };
  } catch {
    return { result: "Read error" };
  }
}

function countStores(response, field) {
  if (response.result !== "Available") return response.result;
  return Array.isArray(response.body?.[field]) ? String(response.body[field].length) : "Read error";
}

async function readStoreScope({ user, token }) {
  const id = user?._id;
  const [existing, purchasing, moderation] = await Promise.all([
    typeof id === "string" && /^[a-f0-9]{24}$/i.test(id)
      ? readStoreData("/api/stores/user/" + id, token)
      : { result: "Read error" },
    readStoreData("/api/stores/inventory-v2/managed-stores", token),
    readStoreData("/api/stores/moderation/list/1", token),
  ]);
  const storeCount = countStores(existing, "data");
  let details = storeCount;
  if (storeCount === "0") details = "No assigned storefront";
  if (Number(storeCount) > 0) {
    const storeId = existing.body.data[0]?._id;
    details = "Read error";
    if (typeof storeId === "string" && /^[a-f0-9]{24}$/i.test(storeId)) {
      const managed = await readStoreData("/api/stores/manage/" + storeId, token);
      const data = managed.body?.data;
      if (managed.result !== "Available") details = managed.result;
      else if (data?.supplier?._id === storeId && data.access?.canEditProfile === true) details = "Available";
    }
  }
  const moderationAccess = moderation.result === "Available" && !Array.isArray(moderation.body?.data?.products)
    ? "Read error" : moderation.result;
  return [storeCount, countStores(purchasing, "stores"), details, moderationAccess];
}

async function responseResult(response, page, onVerified) {
  const status = response.status();
  if (status >= 500 || status === 429) return RESULT.server;
  let body;
  try {
    body = await response.json();
  } catch {
    return RESULT.unexpected;
  }
  if (status === 401 && body?.message === "Invalid email or password") return RESULT.invalid;
  if (!response.ok() || typeof body?.data?.token !== "string" || !body.data.token) {
    return RESULT.unexpected;
  }
  if (body.data.isVerified === false) return RESULT.unverified;
  if (body.data.isVerified !== true) return RESULT.unexpected;
  const session = await page.waitForFunction(
    () => Boolean(localStorage.getItem("x-auth-token")), null, { timeout: 5_000 }
  );
  await session.dispose();
  await onVerified?.(body.data);
  return RESULT.success;
}

async function forwardWithoutRedirects(route) {
  let response;
  try {
    // A 307 or 308 can otherwise replay a credential POST at another origin.
    response = await route.fetch({ maxRedirects: 0, timeout: TIMEOUT });
    if (response.status() >= 300 && response.status() < 400) {
      await route.abort();
    } else {
      await route.fulfill({ response });
    }
  } catch {
    await route.abort();
  } finally {
    await response?.dispose();
  }
}

async function checkLogin(browser, { login, password }, onVerified) {
  const context = await browser.newContext({ serviceWorkers: "block", acceptDownloads: false });
  let submitting = false;
  let loginSent = false;
  try {
    await context.routeWebSocket(/.*/, socket => socket.close());
    await context.route("**/*", route => {
      const request = route.request();
      const url = new URL(request.url());
      const frontendRead = url.origin === FRONTEND && ["GET", "HEAD"].includes(request.method());
      const signInPreflight = request.url() === SIGN_IN && request.method() === "OPTIONS";
      if (frontendRead || signInPreflight) {
        return forwardWithoutRedirects(route);
      }
      if (submitting && !loginSent && request.url() === SIGN_IN && request.method() === "POST") {
        loginSent = true;
        return forwardWithoutRedirects(route);
      }
      return route.abort();
    });
    await context.addInitScript(() => {
      for (const method of ["debug", "error", "info", "log", "trace", "warn"]) {
        console[method] = () => {};
      }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(TIMEOUT);
    let loaded;
    try {
      loaded = await page.goto(FRONTEND + "/login", { waitUntil: "domcontentloaded", timeout: TIMEOUT });
    } catch {
      return RESULT.server;
    }
    if (!loaded?.ok()) return RESULT.server;
    if (new URL(page.url()).origin !== FRONTEND) return RESULT.unexpected;
    await page.getByPlaceholder("Your Email or Username", { exact: true }).fill(login);
    await page.getByPlaceholder("Your password", { exact: true }).fill(password);

    submitting = true;
    let response;
    try {
      [response] = await Promise.all([
        page.waitForResponse(res => res.url() === SIGN_IN && res.request().method() === "POST"),
        page.getByRole("button", { name: "Login", exact: true }).click(),
      ]);
    } catch {
      return loginSent ? RESULT.server : RESULT.unexpected;
    }
    return await responseResult(response, page, onVerified);
  } catch {
    return RESULT.unexpected;
  } finally {
    await context.close();
  }
}

async function run() {
  const accounts = readAccounts();
  const auditStores = process.env.QA_STORE_READS === "true";
  let browser;
  try {
    if (accounts.some(({ login, password }) => login && password)) {
      const { chromium } = require("playwright");
      browser = await chromium.launch();
    }
  } catch {
    // Report a test error for configured accounts if Chromium cannot start.
  }
  const rows = [];
  try {
    for (const account of accounts) {
      let result;
      let storeScope = ["Not run", "Not run", "Not run", "Not run"];
      const onVerified = auditStores ? async session => { storeScope = await readStoreScope(session); } : undefined;
      if (account.login && account.password) {
        try {
          result = browser ? await checkLogin(browser, account, onVerified) : RESULT.unexpected;
        } catch {
          result = RESULT.unexpected;
        }
      } else {
        const missing = [!account.login && "login email", !account.password && "password"].filter(Boolean);
        result = `${RESULT.missing} (${missing.join(", ")})`;
      }
      rows.push([account.name, result, ...(auditStores ? storeScope : [])]);
      if (process.env.GITHUB_ACTIONS === "true") {
        console.log(`::notice file=qa/staging-login.cjs,title=Staging QA login - ${account.name}::${result}`);
        if (auditStores) {
          console.log(`::notice file=qa/staging-login.cjs,title=Staging store access - ${account.name}::Existing storefronts: ${storeScope[0]}. Purchasing assignments: ${storeScope[1]}. Storefront details: ${storeScope[2]}. Moderation: ${storeScope[3]}.`);
        }
      } else {
        console.log(`QA_LOGIN_RESULT | ${account.name} | ${result}`);
      }
    }
    if (process.env.GITHUB_STEP_SUMMARY) {
      const columns = ["Account", "Login result", ...(auditStores ? ["Existing storefronts", "Purchasing assignments", "Storefront details", "Moderation"] : [])];
      const tableRow = cells => `| ${cells.join(" | ")} |`;
      const table = ["## Staging QA login", "", tableRow(columns), tableRow(columns.map(() => "---")), ...rows.map(tableRow)];
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, table.join("\n") + "\n");
    }
    if (rows.some(([, result, ...scope]) => result !== RESULT.success || scope.includes("Read error"))) process.exitCode = 1;
  } finally {
    await browser?.close();
  }
}

run().catch(() => {
  // Playwright errors can contain filled values or authenticated request details.
  console.error("The staging login runner could not finish.");
  process.exitCode = 1;
});
