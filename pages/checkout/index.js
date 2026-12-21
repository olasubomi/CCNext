import { useEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { useRouter } from "next/router";
import Head from "next/head";
import Link from "next/link";
import Header, { Header2 } from "../../src/components/Header/Header";
import Footer from "../../src/components/Footer/Footer";
import api from "../../src/util/Api";
import styles from "../../src/components/Checkout/verifiedCheckout.module.css";

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const money = cents => dollars.format(cents / 100);
const methods = { PICKUP: "Pickup", DELIVERY: "Delivery", SHIPPING: "Shipping" };
const statusText = {
  DRAFT: "Checkout saved", PAYMENT_PENDING: "Verifying payment", PAYMENT_VERIFIED: "Your purchase is confirmed",
  REQUIRES_ACTION: "Complete your payment", RETRY_PAYMENT: "Your payment did not go through",
  PAYMENT_FAILED: "The payment session expired", CANCELLED: "Checkout cancelled", REFUNDED: "Payment refunded"
};
function errorMessage(err) { return err?.response?.data?.message || "We couldn’t reach checkout. Please try again."; }
function validRegion(region) {
  return typeof region === "string" && region.length <= 64 && /^[A-Z0-9]+(?:_[A-Z0-9]+)*$/.test(region);
}
function regionLabel(region) {
  if (!validRegion(region)) return "";
  const words = region.split("_");
  const abbreviation = words.length > 1 && /^[A-Z]{2}$/.test(words.at(-1)) ? words.pop() : "";
  const name = words.map(word => word[0] + word.slice(1).toLowerCase()).join(" ");
  return abbreviation ? `${name}, ${abbreviation}` : name;
}
function supplierId(value) {
  if (Array.isArray(value)) return value.length === 1 ? supplierId(value[0]) : "";
  const id = value?._id || value;
  return typeof id === "string" && /^[a-f\d]{24}$/i.test(id) ? id.toLowerCase() : "";
}
function attemptKey(hash) {
  const customer = JSON.parse(localStorage.getItem("user") || "{}")?._id || "";
  const slot = "checkout-attempt:" + customer + ":" + hash;
  let key = localStorage.getItem(slot);
  if (!key) { key = crypto.randomUUID(); localStorage.setItem(slot, key); }
  return { slot, key };
}
function Summary({ quote, cancel, busy }) {
  const shipped = quote.fulfillment?.method === "SHIPPING";
  return <section className={styles.summary} aria-label="Receipt">
    <h2>{quote.status === "PAYMENT_VERIFIED" ? "Payment receipt" : "Order summary"}</h2>
    {quote.suppliers.map(s => {
      const order = quote.orders?.find(o => o.store === s.store);
      const orderStatus = order?.status;
      const orderLabel = orderStatus === "FULFILLED" ? "picked up"
        : orderStatus === "READY" ? (quote.fulfillment?.method === "DELIVERY" ? "ready for driver pickup" : "ready for pickup")
          : orderStatus?.replaceAll("_", " ").toLowerCase();
      return <article className={styles.store} key={s.store}>
        <h3>{s.store_name}</h3>
        {s.line_items.map(line => <div className={styles.row} key={line.item}>
          <span>{line.item_name} <small>× {line.quantity}</small></span><span>{money(line.subtotal_cents)}</span>
        </div>)}
        {s.delivery_cents > 0 && <div className={styles.row}><span>{shipped ? "Shipping" : "Delivery"}</span><span>{money(s.delivery_cents)}</span></div>}
        {s.discount_cents > 0 && <div className={styles.row}><span>Discount</span><span>−{money(s.discount_cents)}</span></div>}
        <div className={styles.row}><span>Tax</span><span>{money(s.tax_cents)}</span></div>
        <div className={styles.row}><strong>Supplier total</strong><strong>{money(s.total_cents)}</strong></div>
        {order && <p className={styles.orderId}>Order {order.id} · {orderLabel}</p>}
        {cancel && quote.pickup_refunds_enabled && quote.status === "PAYMENT_VERIFIED" &&
          quote.fulfillment.method === "PICKUP" && orderStatus === "AWAITING_ACCEPTANCE" &&
          <button className={styles.secondary} disabled={busy} onClick={() => cancel(order, s)}>Cancel pickup from {s.store_name}</button>}
        {orderStatus === "REFUND_PENDING" && <p role="status">Pickup cancelled. Your refund is pending confirmation.</p>}
        {orderStatus === "REFUNDED" && order.refund_cents > 0 && <p>Refund confirmed · {money(order.refund_cents)}</p>}
        {order?.tracking && <p>Tracking · {order.tracking.carrier} <strong>{order.tracking.number}</strong></p>}
      </article>;
    })}
    <div className={styles.bill}>
      <div className={styles.row}><span>Items subtotal</span><span>{money(quote.item_subtotal_cents)}</span></div>
      {quote.discount_cents > 0 && <div className={styles.row}><span>Discount</span><span>−{money(quote.discount_cents)}</span></div>}
      <div className={styles.row}><span>{shipped ? "Shipping" : "Delivery fees"}</span><span>{money(quote.delivery_cents)}</span></div>
      <div className={styles.row}><span>Tax</span><span>{money(quote.tax_cents)}</span></div>
      <div className={styles.total}><strong>Total · USD</strong><strong>{money(quote.total_cents)}</strong></div>
    </div>
  </section>;
}
function Receipt({ id, back, onSignIn }) {
  const [group, setGroup] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const [signIn, setSignIn] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    let active = true, timer;
    async function read() {
      try {
        const { data } = await api.get("/order/checkout/" + id);
        if (!active) return;
        setGroup(data); setError(""); setSignIn(false);
        if (data.status === "PAYMENT_PENDING") timer = setTimeout(read, 15000);
      } catch (err) {
        if (active) { setError(errorMessage(err)); setSignIn(err.response?.status === 401); }
      }
    }
    read();
    return () => { active = false; clearTimeout(timer); };
  }, [id, version]);
  async function cancel(order, supplier) {
    if (lock.current || !window.confirm(`Cancel the pickup from ${supplier.store_name} and request a ${money(supplier.total_cents)} refund? Other stores are unaffected.`)) return;
    lock.current = true;
    setBusy(true);
    try {
      const {data} = await api.post("/order/supplier-orders/" + order.id + "/cancel");
      setGroup(previous => ({...previous, orders: previous.orders.map(row =>
        row.id === order.id ? {...row, status:data.status} : row)}));
      setVersion(v => v + 1);
    } catch (err) {
      setError(err.response?.data?.message || "Cancellation unconfirmed. Check the order status before retrying.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function pay() {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try {
      const { data } = await api.post("/order/checkout/" + id + "/payment");
      if (data.url) { window.location.assign(data.url); return; }
      setVersion(v => v + 1);
    } catch (err) { setError(errorMessage(err)); }
    lock.current = false; setBusy(false);
  }
  const state = group?.payment_state || group?.status;
  const location = regionLabel(group?.fulfillment?.region);
  return <>
    <h1>{group ? statusText[state] || "Checkout" : "Your checkout"}</h1>
    {!group && !error && <p role="status">Loading your checkout…</p>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    {signIn && <button className={styles.primary} onClick={onSignIn}>Sign in to view checkout</button>}
    {group && <>
      <p className={styles.meta}>Checkout {id}</p>
      <p>{methods[group.fulfillment?.method]}{group.fulfillment?.method !== "SHIPPING" && location && ` · ${location}`}</p>
      {group.fulfillment?.method === "SHIPPING" ?
        <p>{group.fulfillment.recipient}<br />{group.fulfillment.address}<br />{group.fulfillment.city}, {group.fulfillment.state} {group.fulfillment.postal_code}</p>
        : group.fulfillment?.address && <p>{group.fulfillment.address}, {group.fulfillment.postal_code}</p>}
      {group.status === "DRAFT" && <p>{group.payment_configured ? "Your basket is saved. Continue to Stripe to make one payment for your basket." : "Your basket is saved. Stripe test payments are awaiting setup on staging."}</p>}
      {group.status === "PAYMENT_PENDING" && <p role="status">{state === "RETRY_PAYMENT" ? "Stripe could not confirm your payment. Retry using this checkout." : "We’ll check the same payment again. You can also return to Stripe to finish."}</p>}
      {group.status === "PAYMENT_VERIFIED" && <p>One payment covers {group.orders.length} supplier {group.orders.length === 1 ? "order" : "orders"}. Each supplier has its own order number below.</p>}
      {group.status === "PAYMENT_FAILED" && <p>Your reserved items were released. You can request a fresh quote.</p>}
      <Summary quote={group} cancel={cancel} busy={busy} />
      {["DRAFT","PAYMENT_PENDING"].includes(group.status) && group.payment_configured && <button onClick={pay} disabled={busy} className={styles.primary}>{busy ? "Connecting to Stripe…" : (group.status === "DRAFT" ? "Pay " + money(group.total_cents) + " with Stripe" : "Resume payment with Stripe")}</button>}
    </>}
    {(error || group?.status === "PAYMENT_PENDING") && <button className={styles.secondary} onClick={() => setVersion(v => v + 1)}>Check again</button>}
    {!error && group?.status === "PAYMENT_VERIFIED" && <button className={styles.secondary} onClick={() => setVersion(v => v + 1)}>Refresh order status</button>}
    <button className={styles.secondary} onClick={() => back(group?.status)}>Return to basket</button>
  </>;
}
function readReturnDraft(key) {
  if (typeof window === "undefined") return null;
  try {
    const value = JSON.parse(sessionStorage.getItem(key));
    if (value?.expires > Date.now() && validRegion(value.region) && Object.hasOwn(methods, value.method)) {
      const request = JSON.parse(value.requestKey || "null");
      return { ...value, items: Array.isArray(request?.items) ? request.items : [] };
    }
    sessionStorage.removeItem(key);
  } catch { /* The basket is still usable when browser storage is unavailable. */ }
  return null;
}
function Basket({ sampleMode, onSaved, onSignIn }) {
  const cart = useSelector(state => state.Cart.cartItems);
  const [sample, setSample] = useState(null), [sampleVersion, setSampleVersion] = useState(0);
  const draftKey = sampleMode ? "checkout-signin:sample" : "checkout-signin:basket";
  const [returnDraft] = useState(() => readReturnDraft(draftKey));
  const [method, setMethod] = useState(returnDraft?.method || "PICKUP");
  const [address, setAddress] = useState(returnDraft?.address || ""), [zip, setZip] = useState(returnDraft?.zip || "");
  const [recipient, setRecipient] = useState("");
  const [city, setCity] = useState("");
  const [stateCode, setStateCode] = useState("");
  const [offers, setOffers] = useState(null), [selected, setSelected] = useState(returnDraft?.selected || {});
  const [quote, setQuote] = useState(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [needLogin, setNeedLogin] = useState(false);
  const [offersVersion, setOffersVersion] = useState(0);
  const lock = useRef(false);
  useEffect(() => {
    if (!sampleMode) return;
    let active = true;
    api.get("/order/checkout/sample").then(({ data }) => {
      if (active) { setSample(data); setZip(current => current || data.postal_code); setError(""); }
    }).catch(err => { if (active) setError(errorMessage(err)); });
    return () => { active = false; };
  }, [sampleMode, sampleVersion]);
  const lines = useMemo(() => sampleMode ? sample?.items || [] : (Array.isArray(cart) ? cart : []).map(line => ({
    item: supplierId(line.itemId), store: supplierId(line.storeId), quantity: Number(line.amount),
    name: line.name || "Basket item", storeName: line.storeName,
  })), [cart, sampleMode, sample]);
  const itemKey = JSON.stringify([...new Set(lines.map(line => line.item))].sort());
  useEffect(() => {
    let active = true;
    setOffers(null); setQuote(null);
    const items = JSON.parse(itemKey);
    if (items.length && items.every(Boolean)) {
      setError("");
      api.post("/order/checkout/options", { items }).then(({ data }) => {
        if (!active) return;
        if (Array.isArray(data)) setOffers(data.filter(offer => validRegion(offer?.region)));
        else setError("Supplier availability could not be checked. Please try again.");
      })
        .catch(err => { if (active) setError(errorMessage(err)); });
    } else if (items.length) setError("An older basket item is missing its catalog ID. Remove it and add it again.");
    return () => { active = false; };
  }, [itemKey, offersVersion]);
  const basketLines = lines.map((line, index) => {
    const choices = (offers || []).filter(offer => offer.item === line.item);
    const key = `${line.item}/${line.store}`;
    const previous = returnDraft?.items[index];
    // Earlier drafts may have picked the only available offer without saving it in `selected`.
    const previousStore = previous?.item === line.item && previous.quantity === line.quantity
      ? supplierId(previous.store) || undefined : undefined;
    const picked = line.store || (selected[key] ?? previousStore);
    const offer = picked === undefined && choices.length === 1
      ? choices[0] : choices.find(offer => offer.store === picked);
    return { line, choices, offer, key };
  });
  const regions = new Set(basketLines.flatMap(({ offer }) => offer ? [offer.region] : []));
  const region = regions.size === 1 ? regions.values().next().value : "";
  const shipping = method === "SHIPPING";
  const canShip = basketLines.length > 0 && basketLines.every(({offer}) => offer?.shipping_enabled === true) &&
    new Set(basketLines.map(({offer}) => offer.store)).size === 1;
  const methodFlag = method === "PICKUP" ? "pickup_enabled" : "delivery_enabled";
  const methodUnavailable = shipping ? !canShip : basketLines.some(({ offer }) => offer?.[methodFlag] === false);
  const ready = Boolean(region) && !methodUnavailable && basketLines.every(({ line, offer }) =>
    offer && Number.isInteger(line.quantity) && line.quantity > 0);
  const request = { region, method, address: method !== "PICKUP" ? address.trim() : "", postal_code: method !== "PICKUP" ? zip : "",
    ...(shipping && { recipient: recipient.trim(), city: city.trim(), state: stateCode }),
    items: basketLines.map(({ line, offer }) => ({ item: line.item, store: offer?.store || "", quantity: line.quantity })) };
  const requestKey = JSON.stringify(request);
  const latest = useRef(requestKey);
  latest.current = requestKey;
  const currentQuote = ready && quote?.key === requestKey ? quote.data : null;
  useEffect(() => {
    if (!ready || returnDraft?.requestKey !== requestKey) return;
    let active = true;
    api.post("/order/checkout/quote", JSON.parse(requestKey)).then(({ data }) => {
      if (active) setQuote({ key: requestKey, data });
    }).catch(err => { if (active) setError(errorMessage(err)); });
    return () => { active = false; };
  }, [returnDraft, ready, requestKey]);
  function signInWithBasket() {
    try {
      // Preserve selections through sign-in without persisting shipping contact details.
      const draft = shipping
        ? { region, method, selected, requestKey: JSON.stringify({ items: request.items }) }
        : { region, method, zip, address, selected, requestKey };
      sessionStorage.setItem(draftKey, JSON.stringify({ ...draft, expires: Date.now() + 30 * 60000 }));
    } catch { /* Sign-in remains available when storage is full. */ }
    onSignIn();
  }
  async function review(e) {
    e.preventDefault();
    if (lock.current || !ready) return;
    lock.current = true; setBusy(true); setError(""); setQuote(null); setNeedLogin(false);
    try {
      const { data } = await api.post("/order/checkout/quote", request);
      if (latest.current === requestKey) setQuote({ key: requestKey, data });
    } catch (err) { setError(errorMessage(err)); }
    finally { lock.current = false; setBusy(false); }
  }
  async function save() {
    if (lock.current || !currentQuote) return;
    if (!localStorage.getItem("x-auth-token")) { signInWithBasket(); return; }
    lock.current = true; setBusy(true); setError("");
    try {
      const { key, slot } = attemptKey(currentQuote.quote_hash);
      const { data } = await api.post("/order/createOrder", { ...request, quote_hash: currentQuote.quote_hash }, { headers: { "Idempotency-Key": key } });
      sessionStorage.setItem("checkout-slot:" + data.id, slot);
      sessionStorage.removeItem(draftKey);
      await onSaved(data.id);
    } catch (err) {
      setError(errorMessage(err)); setNeedLogin(err.response?.status === 401);
      if (err.response?.status === 409) setQuote(null);
    } finally { lock.current = false; setBusy(false); }
  }
  return <>
    <h1>Delivery and payment</h1>
    {sampleMode && <p className={styles.notice}>Staging test basket · Two suppliers in Durham. Prices, tax and delivery fees are test values.</p>}
    {sampleMode && !sample && !error && <p role="status">Loading the test basket…</p>}
    {lines.length === 0 && (!sampleMode || sample) && <p>Your basket is empty. <Link href="/marketplace">Browse the marketplace</Link></p>}
    {lines.length > 0 && <form onSubmit={review}>
      <fieldset disabled={busy} className={styles.form}>
        {region && <p>Fulfillment region · {regionLabel(region)}</p>}
        <section><h2>Your basket</h2>
          {!offers && !error && <p role="status">Checking supplier availability…</p>}
          {basketLines.map(({ line, choices, offer, key }, index) => (
            <div key={`${key}/${index}`} className={styles.line}>
              <strong>{offer?.item_name || line.name || "Basket item"} × {line.quantity}</strong>
              {offers && (line.store ? (
                offer ? <p>{offer.store_name} · {money(offer.unit_price_cents)} each</p>
                  : <p>{line.storeName ? `${line.storeName} no longer offers this item.` : "Your selected supplier no longer offers this item."} Return to your cart to update it.</p>
              ) : choices.length ? (
                <label>Supplier<select value={offer?.store || ""} onChange={e => {
                  const store = e.target.value;
                  setSelected(current => ({ ...current, [key]: store }));
                }} required>
                  <option value="">Choose a supplier</option>
                  {choices.map(choice => <option key={choice.store} value={choice.store}>
                    {choice.store_name} · {regionLabel(choice.region)} · {money(choice.unit_price_cents)} each
                  </option>)}
                </select></label>
              ) : <p>No verified supplier offer is available for this item.</p>)}
            </div>
          ))}
        </section>
        {regions.size > 1 && <p role="alert" className={styles.error}>Your selected suppliers serve different regions. Place a separate order for each region.</p>}
        <fieldset className={styles.methods}><legend>Fulfillment</legend>
          {Object.keys(methods).filter(v => v !== "SHIPPING" || canShip || shipping).map(v => <label key={v}><input type="radio" name="method" checked={method === v} onChange={() => {
              if (shipping || v === "SHIPPING") { setAddress(""); setZip(""); }
              setMethod(v);
              setError("");
            }} />{methods[v]}</label>)}
        </fieldset>
        {regions.size <= 1 && methodUnavailable && <p role="alert" className={styles.error}>
          {shipping ? "Choose eligible items from one store to ship together." : "At least one selected supplier does not offer " + methods[method].toLowerCase() + "."}
        </p>}
        {shipping && <>
          <p className={styles.notice}>US shipping · Review your address to check availability and shipping costs. If you sign in later, re-enter your address for privacy.</p>
          <label>Recipient name<input required maxLength={100} autoComplete="shipping name" value={recipient} onChange={e => setRecipient(e.target.value)} /></label>
          <label>Street address and apartment<input required minLength={3} maxLength={200} autoComplete="shipping street-address" value={address} onChange={e => setAddress(e.target.value)} /></label>
          <label>City<input required maxLength={100} autoComplete="shipping address-level2" value={city} onChange={e => setCity(e.target.value)} /></label>
          <div className={styles.destination}>
            <label>State<input required placeholder="NC" pattern="[A-Z]{2}" maxLength={2} autoComplete="shipping address-level1" value={stateCode} onChange={e => setStateCode(e.target.value.toUpperCase())} /></label>
            <label>ZIP code<input required inputMode="numeric" pattern="[0-9]{5}" maxLength={5} autoComplete="shipping postal-code" value={zip} onChange={e => setZip(e.target.value)} /></label>
          </div>
        </>}
        {method === "DELIVERY" && <><label>Full delivery address<input value={address} maxLength={300} minLength={3} autoComplete="street-address" required onChange={e => setAddress(e.target.value)} /></label>
          <label>ZIP code<input value={zip} pattern="[0-9]{5}" inputMode="numeric" maxLength={5} autoComplete="postal-code" required onChange={e => setZip(e.target.value)} /></label></>}
        <button className={styles.primary} disabled={!ready || busy}>{busy ? "Checking…" : "Review supplier totals"}</button>
      </fieldset>
    </form>}
    {error && <div className={styles.error} role="alert"><p>{error}</p>
      {sampleMode && !sample && <button className={styles.secondary} onClick={() => setSampleVersion(v => v + 1)}>Retry test basket</button>}
      {lines.length > 0 && offers === null && <button className={styles.secondary} onClick={() => setOffersVersion(v => v + 1)}>Retry suppliers</button>}
      {needLogin && <button className={styles.secondary} onClick={signInWithBasket}>Sign in</button>}
    </div>}
    {currentQuote && <><Summary quote={currentQuote} /><button className={styles.primary} disabled={busy} onClick={save}>{busy ? "Saving…" : "Save checkout and continue"}</button></>}
  </>;
}
export default function Checkout() {
  const router = useRouter();
  const sampleMode = router.query.sample === "1", purchase = router.query.purchase;
  const onSignIn = () => router.push({ pathname: "/login", query: { returnTo: router.asPath } });
  const saved = id => router.push({ pathname: "/checkout", query: { ...(sampleMode ? { sample: "1" } : {}), purchase: id } });
  const back = status => {
    if (["PAYMENT_FAILED", "CANCELLED", "PAYMENT_VERIFIED", "REFUNDED"].includes(status)) {
      const slot = sessionStorage.getItem("checkout-slot:" + purchase);
      if (slot) localStorage.removeItem(slot);
    }
    return router.push(sampleMode ? "/checkout?sample=1" : "/checkout");
  };
  return <><Head><title>Checkout · Chop Chow</title></Head><Header /><Header2 />
    <main className={styles.page} data-hj-suppress=""><div className={styles.panel}>
      <Link href="/cart">Back to cart</Link>
      {router.isReady && (typeof purchase === "string" ? <Receipt key={purchase} id={purchase} back={back} onSignIn={onSignIn} /> :
        <Basket key={String(sampleMode)} sampleMode={sampleMode} onSaved={saved} onSignIn={onSignIn} />)}
    </div></main><Footer /></>;
}
