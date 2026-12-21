import Head from "next/head";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import Header, { Header2 } from "../../src/components/Header/Header";
import api from "../../src/util/Api";
import styles from "../../src/components/dashboard/supplierOrders.module.css";
import review from "../../src/components/dashboard/paymentReview.module.css";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const amount = cents => Number.isSafeInteger(cents) ? usd.format(cents / 100) : "—";
const label = value => value?.replaceAll("_", " ").toLowerCase() || "unknown";

function Payment({ payment }) {
  const attention = payment.issues.length > 0;
  const pending = payment.suppliers.some(s => s.status === "REFUND_PENDING");
  return <article className={review.payment}>
    <div className={review.heading}>
      <h2>{payment.suppliers.map(s => s.store).join(" · ") || "Unmatched payment"}</h2>
      <strong className={attention || pending ? review.warning : review.confirmed}>
        {attention ? "Needs review" : pending ? "Refund pending" : payment.remaining_cents === 0 ? "Refunded" : payment.refunded_cents ? "Partially refunded" : "Recorded"}
      </strong>
    </div>
    <p className={styles.meta}>Checkout {payment.id} · {label(payment.method)}</p>
    {attention && <p className={review.warning}>{payment.issues.join(" · ")}</p>}
    <dl className={review.amounts}>
      <div><dt>Captured</dt><dd>{amount(payment.captured_cents)}</dd></div>
      <div><dt>Refunded</dt><dd>{amount(payment.refunded_cents)}</dd></div>
      <div><dt>Remaining</dt><dd>{amount(payment.remaining_cents)}</dd></div>
    </dl>
    <details>
      <summary>Supplier breakdown ({payment.suppliers.length})</summary>
      {payment.suppliers.map((row,i) => <section className={review.supplier} key={row.id || i}>
        <h3>{row.store} · {label(row.status)}</h3>
        <p className={styles.meta}>Order {row.id || "unmatched"}{row.source && " · " + label(row.source)}</p>
        <dl>{[["Items",row.subtotal_cents],["Discount", -row.discount_cents || 0],["Tax",row.tax_cents],
          ["Delivery or shipping",row.delivery_cents],["Order total",row.total_cents],["Refunded",row.refunded_cents]]
          .map(([name,value]) => <div key={name}><dt>{name}</dt><dd>{amount(value)}</dd></div>)}</dl>
      </section>)}
    </details>
  </article>;
}

function Ledger() {
  const [result,setResult] = useState(null);
  const [query,setQuery] = useState({before:null});
  const [error,setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    if (!localStorage.getItem("x-auth-token")) {
      setError("Sign in as a platform administrator to review payments.");
      return;
    }
    api.get("/order/payment-review",{params:query,signal:controller.signal}).then(({data}) => {
      if (!controller.signal.aborted) setResult(data);
    }).catch(err => {
      if (!controller.signal.aborted) setError([401,403].includes(err.response?.status)
        ? "Platform administrator access required." : "Could not load payments. Try refreshing.");
    });
    return () => controller.abort();
  },[query]);
  function load(before) {
    setResult(null);
    setQuery({before});
  }
  return <>
    <div className={styles.heading}><h1>Payment review</h1>
      <button className={styles.secondary} onClick={() => load(null)}>Show latest</button>
    </div>
    <p>Recorded checkout amounts in USD. Remaining funds include taxes and fees. Payouts are excluded from this report.</p>
    {error ? <p role="alert" className={styles.error}>{error}</p> : !result ? <p role="status">Loading payments…</p> :
      <>
        {!result.payments.length && <p>No verified payments or refunds to show.</p>}
        {result.payments.map(payment => <Payment key={payment.id} payment={payment} />)}
        {result.next && <button className={styles.secondary} onClick={() => load(result.next)}>Older payments</button>}
      </>}
  </>;
}

export default function PaymentReview() {
  const userId = useSelector(state => state.Auth.authUser?._id);
  return <>
    <Head><title>Payment review · Chop Chow</title></Head>
    <Header /><Header2 />
    <main className={styles.page} data-hj-suppress=""><div className={styles.content}>
      <Link href="/admin">Back to admin</Link>
      <Ledger key={userId || "guest"} />
    </div></main>
  </>;
}
