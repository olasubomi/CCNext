import { useEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { useRouter } from "next/router";
import Head from "next/head";
import Link from "next/link";
import Header, { Header2 } from "../../src/components/Header/Header";
import Footer from "../../src/components/Footer/Footer";
import api from "../../src/util/Api";
import styles from "../../src/components/Checkout/verifiedCheckout.module.css";

const REGIONS = { SAN_DIEGO_CA: "San Diego, California", CHARLOTTE_NC: "Charlotte, North Carolina", DURHAM_NC: "Durham, North Carolina" };
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const money = cents => dollars.format(cents / 100);
const statusText = {
  DRAFT: "Checkout saved", PAYMENT_PENDING: "Verifying payment", PAYMENT_VERIFIED: "Your purchase is confirmed",
  REQUIRES_ACTION: "Complete your payment", RETRY_PAYMENT: "Your payment did not go through",
  PAYMENT_FAILED: "The payment session expired", CANCELLED: "Checkout cancelled", REFUNDED: "Payment refunded"
};
function errorMessage(err) { return err?.response?.data?.message || "We couldn’t reach checkout. Please try again."; }
function supplierId(value) {
  if (Array.isArray(value)) return value.length === 1 ? supplierId(value[0]) : "";
  const id = value?._id || value;
  return typeof id === "string" && /^[a-f\d]{24}$/i.test(id) ? id : "";
}
function attemptKey(hash) {
  const customer = JSON.parse(localStorage.getItem("user") || "{}")?._id || "";
  const slot = "checkout-attempt:" + customer + ":" + hash;
  let key = localStorage.getItem(slot);
  if (!key) { key = crypto.randomUUID(); localStorage.setItem(slot, key); }
  return { slot, key };
}
function Summary({ quote }) {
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
        {s.delivery_cents > 0 && <div className={styles.row}><span>Delivery</span><span>{money(s.delivery_cents)}</span></div>}
        {s.discount_cents > 0 && <div className={styles.row}><span>Discount</span><span>−{money(s.discount_cents)}</span></div>}
        <div className={styles.row}><span>Tax</span><span>{money(s.tax_cents)}</span></div>
        <div className={styles.row}><strong>Supplier total</strong><strong>{money(s.total_cents)}</strong></div>
        {order && <p className={styles.orderId}>Order {order.id} · {orderLabel}</p>}
      </article>;
    })}
    <div className={styles.bill}>
      <div className={styles.row}><span>Items subtotal</span><span>{money(quote.item_subtotal_cents)}</span></div>
      {quote.discount_cents > 0 && <div className={styles.row}><span>Discount</span><span>−{money(quote.discount_cents)}</span></div>}
      <div className={styles.row}><span>Delivery fees</span><span>{money(quote.delivery_cents)}</span></div>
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
  return <>
    <h1>{group ? statusText[state] || "Checkout" : "Your checkout"}</h1>
    {!group && !error && <p role="status">Loading your checkout…</p>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    {signIn && <button className={styles.primary} onClick={onSignIn}>Sign in to view checkout</button>}
    {group && <>
      <p className={styles.meta}>Checkout {id}</p>
      <p>{group.fulfillment?.method === "PICKUP" ? "Pickup" : "Delivery"} · {REGIONS[group.fulfillment?.region]}</p>
      {group.fulfillment?.address && <p>{group.fulfillment.address}, {group.fulfillment.postal_code}</p>}
      {group.status === "DRAFT" && <p>{group.payment_configured ? "Your basket is saved. Continue to Stripe to make one payment for your basket." : "Your basket is saved. Stripe test payments are awaiting setup on staging."}</p>}
      {group.status === "PAYMENT_PENDING" && <p role="status">{state === "RETRY_PAYMENT" ? "Stripe could not confirm your payment. Retry using this checkout." : "We’ll check the same payment again. You can also return to Stripe to finish."}</p>}
      {group.status === "PAYMENT_VERIFIED" && <p>One payment covers {group.orders.length} supplier {group.orders.length === 1 ? "order" : "orders"}. Each supplier has its own order number below.</p>}
      {group.status === "PAYMENT_FAILED" && <p>Your reserved items were released. You can request a fresh quote.</p>}
      <Summary quote={group} />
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
    if (value?.expires > Date.now() && REGIONS[value.region] && ["PICKUP","DELIVERY"].includes(value.method)) return value;
    sessionStorage.removeItem(key);
  } catch { /* The basket is still usable when browser storage is unavailable. */ }
  return null;
}
function Basket({ sampleMode, onSaved, onSignIn }) {
  const cart = useSelector(state => state.Cart.cartItems);
  const [sample, setSample] = useState(null), [sampleVersion, setSampleVersion] = useState(0);
  const draftKey = sampleMode ? "checkout-signin:sample" : "checkout-signin:basket";
  const [returnDraft] = useState(() => readReturnDraft(draftKey));
  const [region, setRegion] = useState(returnDraft?.region || (sampleMode ? "DURHAM_NC" : "SAN_DIEGO_CA"));
  const [method, setMethod] = useState(returnDraft?.method || "PICKUP");
  const [address, setAddress] = useState(returnDraft?.address || ""), [zip, setZip] = useState(returnDraft?.zip || "");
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
    item: supplierId(line.itemId), store: supplierId(line.storeId), quantity: Number(line.amount), name: line.name || "Basket item"
  })), [cart, sampleMode, sample]);
  const itemKey = JSON.stringify([...new Set(lines.map(line => line.item))].sort());
  useEffect(() => {
    let active = true;
    setOffers(null); setQuote(null);
    const items = JSON.parse(itemKey);
    if (items.length && items.every(Boolean)) {
      setError("");
      api.post("/order/checkout/options", { items, region }).then(({ data }) => { if (active) setOffers(data); })
        .catch(err => { if (active) setError(errorMessage(err)); });
    } else if (items.length) setError("An older basket item is missing its catalog ID. Remove it and add it again.");
    return () => { active = false; };
  }, [itemKey, region, offersVersion]);
  function storeFor(line) {
    const choices = (offers || []).filter(o => o.item === line.item);
    const picked = selected[line.item + "/" + line.store];
    if (picked !== undefined) return choices.some(o => o.store === picked) ? picked : "";
    if (choices.some(o => o.store === line.store)) return line.store;
    return choices.length === 1 && !line.store ? choices[0].store : "";
  }
  const request = { region, method, address: method === "DELIVERY" ? address.trim() : "", postal_code: method === "DELIVERY" ? zip : "",
    items: lines.map(line => ({ item: line.item, store: storeFor(line), quantity: line.quantity })) };
  const requestKey = JSON.stringify(request);
  const latest = useRef(requestKey);
  latest.current = requestKey;
  const currentQuote = quote?.key === requestKey ? quote.data : null;
  useEffect(() => {
    if (!offers || returnDraft?.requestKey !== requestKey) return;
    let active = true;
    api.post("/order/checkout/quote", JSON.parse(requestKey)).then(({ data }) => {
      if (active) setQuote({ key: requestKey, data });
    }).catch(err => { if (active) setError(errorMessage(err)); });
    return () => { active = false; };
  }, [returnDraft, offers, requestKey]);
  function signInWithBasket() {
    try {
      sessionStorage.setItem(draftKey, JSON.stringify({ region, method, zip, address, selected, requestKey, expires: Date.now() + 30 * 60000 }));
    } catch { /* Sign-in remains available when storage is full. */ }
    onSignIn();
  }
  async function review(e) {
    e.preventDefault();
    if (lock.current) return;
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
  const ready = offers && request.items.length > 0 && request.items.every(line => line.store && Number.isInteger(line.quantity) && line.quantity > 0);
  return <>
    <h1>Delivery and payment</h1>
    {sampleMode && <p className={styles.notice}>Staging test basket · Two suppliers in Durham. Prices, tax and delivery fees are test values.</p>}
    {sampleMode && !sample && !error && <p role="status">Loading the test basket…</p>}
    {lines.length === 0 && (!sampleMode || sample) && <p>Your basket is empty. <Link href="/marketplace">Browse the marketplace</Link></p>}
    {lines.length > 0 && <form onSubmit={review}>
      <fieldset disabled={busy} className={styles.form}>
        <label>Fulfillment region<select value={region} onChange={e => { setRegion(e.target.value); setSelected({}); }}>
          {Object.entries(REGIONS).map(([v, name]) => <option key={v} value={v}>{name}</option>)}
        </select></label>
        <section><h2>Your basket</h2>
          {!offers && !error && <p role="status">Checking supplier availability…</p>}
          {lines.map((line, i) => {
            const choices = (offers || []).filter(o => o.item === line.item);
            return <div key={line.item + "-" + i} className={styles.line}>
              <strong>{choices[0]?.item_name || line.name} × {line.quantity}</strong>
              {offers && (choices.length ? <label>Supplier<select value={storeFor(line)} onChange={e => setSelected({ ...selected, [line.item + "/" + line.store]: e.target.value })} required>
                <option value="">Choose a supplier</option>{choices.map(o => <option key={o.store} value={o.store}>{o.store_name} · {money(o.unit_price_cents)} each</option>)}</select></label> :
                <p>No verified supplier offer is available in this region.</p>)}
            </div>;
          })}
        </section>
        <fieldset className={styles.methods}><legend>Fulfillment</legend>
          {["PICKUP","DELIVERY"].map(v => <label key={v}><input type="radio" name="method" checked={method === v} onChange={() => setMethod(v)} />{v === "PICKUP" ? "Pickup" : "Delivery"}</label>)}
        </fieldset>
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
    <main className={styles.page}><div className={styles.panel}>
      <Link href="/cart">Back to cart</Link>
      {router.isReady && (typeof purchase === "string" ? <Receipt key={purchase} id={purchase} back={back} onSignIn={onSignIn} /> :
        <Basket key={String(sampleMode)} sampleMode={sampleMode} onSaved={saved} onSignIn={onSignIn} />)}
    </div></main><Footer /></>;
}
