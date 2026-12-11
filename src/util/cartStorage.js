const draftKey = "chopchow-cart-drafts";
const displayKey = "chopchow-cart-display";
const reviewKey = "chopchow-cart-review";

function read(key) {
  try { return JSON.parse(localStorage.getItem(key) || "null"); }
  catch { return null; }
}

function drafts() {
  const value = read(draftKey);
  return { guest: Array.isArray(value?.guest) ? value.guest : [], accounts: value?.accounts || {} };
}

function writeDrafts(value) {
  localStorage.setItem(draftKey, JSON.stringify(value));
}

export function cartCustomer() {
  if (typeof window === "undefined" || !localStorage.getItem("x-auth-token")) return null;
  const id = read("user")?._id;
  return typeof id === "string" && /^[a-f\d]{24}$/i.test(id) ? id : "";
}

export function cartLineKey(line) {
  return `${line.itemId}/${line.storeId || ""}`;
}

export function isDraftCartLine(lineId) {
  return typeof lineId === "string" && lineId.startsWith("local:");
}

export function cartDraftLines(customer) {
  if (typeof window === "undefined") return [];
  const value = drafts();
  return customer === null ? value.guest : value.accounts[customer] || [];
}

export function putCartDraftLines(customer, lines) {
  const value = drafts();
  if (customer === null) value.guest = lines;
  else if (customer) value.accounts[customer] = lines;
  else throw new Error("A cart account is required");
  writeDrafts(value);
}

export function addDraftCartLines(existing, added) {
  const lines = new Map(existing.map(line => [cartLineKey(line), line]));
  for (const line of added) {
    const id = cartLineKey(line);
    const previous = lines.get(id);
    lines.set(id, { ...line, lineId: `local:${id}`, amount: Number(previous?.amount || 0) + Number(line.amount) });
  }
  return [...lines.values()];
}

export function claimGuestCart(customer) {
  if (!customer) return;
  const value = drafts();
  if (!value.guest.length) return;
  value.accounts[customer] = addDraftCartLines(value.accounts[customer] || [], value.guest);
  value.guest = [];
  writeDrafts(value);
}

export function cachedCartLines(customer) {
  if (typeof window === "undefined") return [];
  if (customer === null) return cartDraftLines(null);
  const cache = read(displayKey);
  return customer && cache?.customer === customer && Array.isArray(cache.lines) ? cache.lines : cartDraftLines(customer);
}

export function cacheCartLines(customer, lines) {
  localStorage.setItem(displayKey, JSON.stringify({ customer, lines }));
}

export function clearCartCache() {
  localStorage.removeItem(displayKey);
  localStorage.removeItem("cartItems");
}

export function cartReviewRequired(customer = cartCustomer()) {
  return Boolean(customer && sessionStorage.getItem(reviewKey + ":" + customer));
}

export function setCartReviewRequired(customer, required) {
  if (!customer) return;
  const key = reviewKey + ":" + customer;
  if (required) sessionStorage.setItem(key, "1");
  else sessionStorage.removeItem(key);
}
