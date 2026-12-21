import Head from "next/head";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import Header, { Header2 } from "../../../src/components/Header/Header";
import Footer from "../../../src/components/Footer/Footer";
import api from "../../../src/util/Api";
import styles from "../../../src/components/dashboard/supplierOrders.module.css";

const path = "/order/supplier-orders";
const statusLabel = {
  AWAITING_ACCEPTANCE: "Awaiting acceptance",
  ACCEPTED: "Accepted",
  READY: "Ready for pickup",
  SHIPPED: "Shipped",
  REFUND_PENDING: "Refund pending",
  REFUNDED: "Refunded",
  FULFILLED: "Picked up"
};
const nextAction = {
  AWAITING_ACCEPTANCE: { status: "ACCEPTED", label: "Accept order" },
  ACCEPTED: { status: "READY", label: "Mark ready for pickup" }
};
const confirmPickup = { status: "FULFILLED", label: "Confirm customer pickup" };
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

function Shipment({ order, pending, advance }) {
  const destination = order.ship_to;
  if (!destination) return null;
  function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    advance(order, "SHIPPED", { carrier: form.get("carrier"), number: form.get("number").trim() });
  }
  return <form className={styles.shipment} onSubmit={submit}>
    <p><strong>Ship to</strong><br />{destination.recipient}<br />{destination.address}<br />
      {destination.city}, {destination.state} {destination.postal_code}</p>
    <label>Carrier<select name="carrier" required defaultValue="">
      <option value="" disabled>Choose carrier</option>
      {["USPS", "UPS", "FedEx", "DHL"].map(c => <option key={c}>{c}</option>)}
    </select></label>
    <label>Tracking number<input name="number" required maxLength={50} pattern="[A-Za-z0-9\-]{6,50}" /></label>
    <small>Enter the carrier’s tracking number after dispatch. It will appear on the customer receipt.</small>
    <button disabled={!!pending} className={styles.primary}>Mark shipped</button>
  </form>;
}

function RejectPickup({ order, pending, advance }) {
  const [missing, setMissing] = useState(order.items.length === 1 ? [0] : []);
  return <div>
    {order.items.length > 1 && <fieldset disabled={!!pending}>
      <legend>Which items are unavailable?</legend>
      {order.items.map((item, i) => <label key={i}>
        <input type="checkbox" checked={missing.includes(i)} onChange={e =>
          setMissing(e.target.checked ? [...missing, i] : missing.filter(n => n !== i))} />
        {item.name}
      </label>)}
    </fieldset>}
    <button className={styles.secondary} disabled={!!pending || !missing.length} onClick={() => {
      if (window.confirm("Cancel this store’s entire pickup and request a refund? Unavailable items will stay unlisted until the store confirms stock.")) {
        advance(order, "CANCEL", undefined, missing);
      }
    }}>Unable to fulfill</button>
  </div>;
}

function Orders() {
  const [refunds, setRefunds] = useState(false);
  const [orders, setOrders] = useState([]);
  const [assigned, setAssigned] = useState(null);
  const [next, setNext] = useState(null);
  const [signedOut, setSignedOut] = useState(false);
  const [pending, setPending] = useState("list");
  const [error, setError] = useState("");
  const sequence = useRef(0);
  const locked = useRef(false);

  const showError = useCallback(err => {
    const status = err.response?.status;
    if (status === 401 || status === 403) {
      setOrders([]);
      setAssigned(null);
      setNext(null);
      setSignedOut(true);
    }
    setError(err.response?.data?.message || "Could not reach supplier orders. Refresh to try again.");
  }, []);

  const load = useCallback(async before => {
    if (locked.current) return;
    const request = ++sequence.current;
    locked.current = true;
    setPending("list");
    setError("");
    try {
      if (!localStorage.getItem("x-auth-token")) {
        setSignedOut(true);
        return;
      }
      const { data } = await api.get(path, { params: before ? { before } : {} });
      if (sequence.current !== request) return;
      setSignedOut(false);
      setAssigned(data.assigned);
      setRefunds(data.pickup_refunds_enabled === true);
      setOrders(current => before ? current.concat(data.orders) : data.orders);
      setNext(data.next);
    } catch (err) {
      if (sequence.current === request) showError(err);
    } finally {
      if (sequence.current === request) {
        locked.current = false;
        setPending("");
      }
    }
  }, [showError]);

  useEffect(() => {
    load();
    return () => {
      sequence.current++;
      locked.current = false;
    };
  }, [load]);

  async function advance(order, target, tracking, unavailable) {
    if (locked.current) return;
    const request = ++sequence.current;
    locked.current = true;
    setPending(order.id);
    setError("");
    try {
      const { data } = target === "CANCEL"
        ? await api.post(path + "/" + order.id + "/cancel", { unavailable })
        : await api.patch(path + "/" + order.id, { status: target, tracking });
      if (sequence.current === request) {
        setOrders(current => current.map(row => row.id === data.id
          ? { ...row, status: data.status, tracking: data.tracking, ship_to: undefined } : row));
        if (order.method === "SHIPPING" && data.status === "ACCEPTED") {
          locked.current = false;
          await load();
        }
      }
    } catch (err) {
      if (sequence.current === request) showError(err);
    } finally {
      if (sequence.current === request) {
        locked.current = false;
        setPending("");
      }
    }
  }

  return <>
    <div className={styles.heading}>
      <h1>Supplier orders</h1>
      {!signedOut && <button className={styles.secondary} disabled={!!pending} onClick={() => load()}>Refresh orders</button>}
    </div>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {signedOut && <Link href={{ pathname: "/login", query: { returnTo: "/dashboard/orders/orders" } }}>Sign in to view supplier orders</Link>}
    {pending === "list" && <p role="status">Loading orders…</p>}
    {!signedOut && !pending && !error && !orders.length && <p>
      {assigned ? "Your store has no paid orders yet." : "This account has no stores assigned for order fulfillment."}
    </p>}
    <div className={styles.orders}>
      {orders.map(order => {
        const shipping = order.method === "SHIPPING";
        const action = shipping && order.status !== "AWAITING_ACCEPTANCE" ? null : order.status === "READY" && order.method === "PICKUP"
          ? confirmPickup
          : nextAction[order.status];
        return <article key={order.id} className={styles.card}>
          <div className={styles.cardHeading}><h2>{order.store_name}</h2><strong aria-live="polite">{statusLabel[order.status] || order.status}</strong></div>
          <p className={styles.meta}>Order {order.id} · {shipping ? (order.shipping_source === "SUPPLIER_DIRECT" ? "Supplier ships direct" : "Warehouse shipping") : order.method === "DELIVERY" ? "Driver pickup" : "Customer pickup"}</p>
          <ul>{order.items.map((item, index) => <li key={index}><span>{item.name}</span><span>× {item.quantity}</span></li>)}</ul>
          <p className={styles.total}><span>Supplier total</span><strong>{usd.format(order.total_cents / 100)}</strong></p>
          {shipping && order.status === "ACCEPTED" && <Shipment order={order} pending={pending} advance={advance} />}
          {order.tracking && <p>Tracking · {order.tracking.carrier} <strong>{order.tracking.number}</strong></p>}
          {action && <button className={styles.primary} disabled={!!pending} onClick={() => advance(order, action.status)}>
            {pending === order.id ? "Saving…" : action.label}
          </button>}
          {refunds && order.method === "PICKUP" && order.status === "AWAITING_ACCEPTANCE" &&
            <RejectPickup order={order} pending={pending} advance={advance} />}
        </article>;
      })}
    </div>
    {next && <button className={styles.secondary} disabled={!!pending} onClick={() => load(next)}>Load more orders</button>}
  </>;
}

export default function SupplierOrdersPage() {
  const userId = useSelector(state => state.Auth.authUser?._id);
  return <>
    <Head><title>Supplier orders · Chop Chow</title></Head>
    <Header /><Header2 />
    <main className={styles.page} data-hj-suppress=""><div className={styles.content}>
      <Link href="/dashboard">Back to dashboard</Link>
      <Orders key={userId || "guest"} />
    </div></main>
    <Footer />
  </>;
}
