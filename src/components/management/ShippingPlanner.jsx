import { useEffect, useState } from "react";
import api from "../../util/Api";
import styles from "./supplierDirectory.module.css";

const money = cents => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
const prices = ["cost", "freight", "handling", "processing", "fee", "threshold", "tax"];
const sample = {
  inventory: "sample", samplePrice:"14.99", source: "SUPPLIER_DIRECT", lead: "sample", sku: "DEMO-01",
  pack: "1", unit: "piece", quantity: "1", cost: "4.00", freight: "3.50",
  handling: "0", processing: "0.73", fee: "0", threshold: "", tax: "0",
  destinations: "NC-27701", preparation: "2", transit: "4",
};
function fields(plan) {
  const values = { ...plan, destinations: plan.destinations.join(", ") };
  for (const key of prices) values[key] = plan[key] === null ? "" : (plan[key] / 100).toFixed(2);
  values.samplePrice = ((plan.samplePrice ?? 1499) / 100).toFixed(2);
  return values;
}
function payload(values) {
  const plan = { ...values };
  for (const key of prices) plan[key] = values[key] === "" ? null : Math.round(Number(values[key]) * 100);
  for (const key of ["quantity", "pack", "preparation", "transit"]) plan[key] = Number(values[key]);
  plan.destinations = values.destinations.trim().toUpperCase().split(/[,\s]+/);
  if (values.inventory === "sample") plan.samplePrice = Math.round(Number(values.samplePrice) * 100);
  else delete plan.samplePrice;
  return plan;
}

export default function ShippingPlanner({ storeId }) {
  const [open, setOpen] = useState(false);
  const [reload, setReload] = useState(0);
  const [context, setContext] = useState(null);
  const [values, setValues] = useState(sample);
  const [estimate, setEstimate] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const path = "/stores/manage/" + encodeURIComponent(storeId) + "/shipping-plan";
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setError("");
    setConflict(false);
    setEstimate(null);
    setContext(null);
    api.get(path, { signal: controller.signal }).then(({ data }) => {
      if (controller.signal.aborted) return;
      if (!data?.offers?.length || !data.leads?.length) throw Error();
      const draft = data.draft;
      setValues(draft ? fields(draft) : sample);
      setContext(data);
    }).catch(() => {
      if (!controller.signal.aborted) setError("Unable to load the planner. Check store setup and owner access.");
    });
    return () => controller.abort();
  }, [path, open, reload]);

  const offer = context?.offers.find(row => row.id === values.inventory);
  const direct = values.source === "SUPPLIER_DIRECT";
  const valid = offer && (!direct || context.leads.some(row => row.id === values.lead));
  function change(key, value) {
    const next = { ...values, [key]: value };
    if (key === "source") next.lead = value === "WAREHOUSE" ? "" : "sample";
    if (["inventory", "lead", "source"].includes(key)) {
      Object.assign(next, { sku:"", pack:"", unit:"", cost:"", freight:"", processing:"", handling:"" });
    }
    setValues(next);
    setEstimate(null);
    if (!conflict) setError("");
  }
  function input(key, label, type = "number", min = 0, max = 999999.99) {
    return <label>{label}
      <input type={type} required={key !== "threshold"} value={values[key]}
        {...(type === "number" ? { min, max, step:prices.includes(key) || key === "samplePrice" ? "0.01" : "1" } : { maxLength:key === "destinations" ? 1000 : 100 })}
        onChange={event => change(key, event.target.value)} />
    </label>;
  }
  async function calculate(save) {
    if (busy || !valid || conflict) return;
    setBusy(true);
    setError("");
    setEstimate(null);
    try {
      const { data } = await api[save ? "put" : "post"](path, { revision:context.revision, plan:payload(values) });
      if (save) setContext({ ...context, revision:data.revision, draft:data.plan });
      setEstimate(data);
    } catch (err) {
      const stale = err.response?.status === 409;
      setConflict(stale);
      setError(stale ? "Another version was saved. Reload to review it." :
        err.response?.status === 400 ? "Check costs, pack details and state–ZIP pairs." : "Could not confirm the result. Try again.");
    } finally { setBusy(false); }
  }
  return <details className={styles.directory} data-hj-suppress="" onToggle={e => { if (e.currentTarget.open) setOpen(true); }}>
    <summary>Product mapping &amp; shipping calculator</summary>
    <p>Private estimate in USD. Sample values and unverified leads cannot activate checkout or change stock.</p>
    {open && !context && !error && <p role="status">Loading offers…</p>}
    {context && <form className={styles.planner} onSubmit={e => { e.preventDefault(); calculate(false); }}>
      <fieldset disabled={busy || conflict}>
        <legend>1. Match an offer</legend>
        <label>Store inventory
          <select value={values.inventory} onChange={e => change("inventory", e.target.value)}>
            {!offer && <option value={values.inventory}>Previous inventory unavailable</option>}
            {context.offers.map(row => <option key={row.id} value={row.id}>{row.name} · {row.id === "sample" ? "USD" : money(row.price - row.discount) + " · " + row.id.slice(-6)}</option>)}
          </select>
        </label>
        {values.inventory === "sample" && input("samplePrice", "Sample price per pack ($)", "number", 0.01)}
        <label>Fulfillment source
          <select value={values.source} onChange={e => change("source", e.target.value)}>
            <option value="SUPPLIER_DIRECT">Vendor ships directly</option>
            <option value="WAREHOUSE">Chop Chow warehouse</option>
          </select>
        </label>
        {direct && <label>Supplier lead
          <select value={values.lead} onChange={e => change("lead", e.target.value)}>
            {!valid && <option disabled value="">Select a current lead</option>}
            {context.leads.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select>
        </label>}
        {input("sku", "Source SKU", "text")}
        {input("pack", "Units per pack", "number", 1, 10000)}
        {input("unit", "Unit (e.g. piece)", "text")}
        {input("quantity", "Packs per order", "number", 1, 1000)}
        {input("cost", "Cost per pack ($)")}
      </fieldset>
      <fieldset disabled={busy || conflict}>
        <legend>2. Set shipping assumptions</legend>
        {input("destinations", "Destinations (e.g. NC-27701, CA-92101)", "text")}
        {input("preparation", "Processing days", "number", 0, 365)}
        {input("transit", "Transit days", "number", 1, 365)}
        {input("fee", "Customer shipping ($)")}
        {input("threshold", "Free shipping from ($, optional)", "number", 0.01)}
        {input("tax", "Shipping tax (%)", "number", 0, 100)}
      </fieldset>
      <fieldset disabled={busy || conflict}>
        <legend>3. Costs per shipment</legend>
        {input("freight", "Outbound freight ($)")}
        {input("handling", "Pick and pack ($)")}
        {input("processing", "Payment processing ($)")}
      </fieldset>
      {!valid && <p role="alert">Select an available offer and source.</p>}
      <div><button disabled={busy || conflict || !valid}>{busy ? "Working…" : "Calculate margin"}</button>
      {context.editable && estimate && !estimate.revision &&
        <button type="button" onClick={() => calculate(true)}>Save private draft</button>}</div>
      {!context.editable && <small>Preview only. Changes are discarded when you leave.</small>}
      {estimate && <div className={styles.preview} role="status">
        <strong>Estimated contribution {money(estimate.contribution)} · {(estimate.margin / 100).toFixed(1)}%</strong>
        <p>Merchandise after discounts {money(estimate.merchandise)} · Shipping collected {money(estimate.shipping)}</p>
        <p>Shipping tax {money(estimate.shippingTax)} excluded from margin · Estimated delivery in {estimate.days} days</p>
        {estimate.contribution <= 0 && <strong>Review costs before selling this offer.</strong>}
        {estimate.revision && <p>Saved private draft version {estimate.revision}</p>}
      </div>}
    </form>}
    {error && <p role="alert">{error} {(!context || conflict) && <button onClick={() => setReload(n => n + 1)}>Reload</button>}</p>}
  </details>;
}
