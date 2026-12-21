import { useEffect, useState } from "react";
import api from "../../util/Api";
import styles from "./supplierOrders.module.css";

const path = "/order/pickup-refunds";
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export default function PickupRefunds() {
  const [orders, setOrders] = useState(null);
  const [version, setVersion] = useState(0);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!localStorage.getItem("x-auth-token")) return;
    let current = true;
    api.get(path).then(({data}) => {
      if (current) setOrders(data.orders);
    }).catch(err => {
      if (!current) return;
      setOrders(null);
      if (![401,403,404].includes(err.response?.status)) setMessage("Could not load pickup refunds.");
    });
    return () => { current = false; };
  }, [version]);

  async function approve(order) {
    const amount = usd.format(order.total_cents / 100);
    if (pending || !window.confirm(`Process the ${amount} sandbox refund for ${order.store_name}, order ${order.id}?`)) return;
    setPending(true);
    try {
      const { data } = await api.post(path + "/" + order.id + "/approve");
      setMessage(data.status === "REFUNDED" ? "Refund confirmed." : "Waiting for Stripe confirmation.");
    } catch {
      setMessage("Refund unconfirmed. Check the original Stripe request before retrying.");
    } finally {
      setPending(false);
      setOrders(null);
      setVersion(v => v + 1);
    }
  }
  if (!orders && !message) return null;
  return <section className={styles.content} data-hj-suppress="" aria-label="Pickup refunds">
    <div className={styles.heading}>
      <h2>Pickup refunds · Sandbox</h2>
      <button className={styles.secondary} disabled={pending} onClick={() => {setMessage(""); setVersion(v => v + 1);}}>Refresh refunds</button>
    </div>
    {message && <p role="status">{message}</p>}
    {orders?.length === 0 && <p>No pending pickup refunds.</p>}
    <div className={styles.orders}>
      {orders?.map(order => <article className={styles.card} key={order.id}>
        <h3>{order.store_name}</h3>
        <p className={styles.meta}>Order {order.id}</p>
        <p>{order.reason === "CUSTOMER" ? "Customer cancellation" : "Supplier unable to fulfill"}</p>
        <button className={styles.primary} disabled={pending} onClick={() => approve(order)}>
          {order.approved ? "Resume approved refund" : "Approve refund"} · {usd.format(order.total_cents / 100)}
        </button>
      </article>)}
    </div>
  </section>;
}
