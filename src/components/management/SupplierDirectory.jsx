import { useState } from "react";
import { exportLeads, fileRows, keyFor, review } from "../../util/supplierLeads.mjs";
import styles from "./supplierDirectory.module.css";

export default function SupplierDirectory() {
  const [leads, setLeads] = useState([]);
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const visible = leads.filter(row => [row.supplier, row.product, row.platform].join(" ").toLowerCase().includes(query.trim().toLowerCase()));

  function add(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const lead = Object.fromEntries(Array.from(new FormData(form), ([key, value]) => [key, value.trim()]));
    try {
      const result = review([{ lead, row: 1 }], leads);
      if (result.issues.length) return setError(result.issues[0].reason);
      setLeads([...leads, lead]);
      setError("");
      setQuery("");
      form.reset();
    } catch (e) { setError(e.message); }
  }

  async function preview(event) {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = "";
    setError("");
    setBusy(true);
    try { setPending(review(await fileRows(file), leads)); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  function download() {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([exportLeads(leads)], { type: "text/csv;charset=utf-8" }));
    link.download = "supplier-leads.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  return (
    <details className={styles.directory} data-hj-suppress="">
      <summary>Supplier directory · {leads.length} leads</summary>
      <p>Private working list. Download a CSV before leaving this store or refreshing. Leads stay unverified and cannot publish products.</p>
      <fieldset disabled={busy || !!pending}>
        <legend>Add a supplier product</legend>
        <form onSubmit={add}>
          <label>Supplier<input required name="supplier" /></label>
          <label>Product<input required name="product" /></label>
          <label>Platform<input name="platform" /></label>
          <label>Supplier email<input type="email" name="email" /></label>
          <label>Listing URL<input type="url" name="url" /></label>
          <button type="submit">Add lead</button>
        </form>
        <label>Import CSV or Excel<input type="file" accept=".csv,.xlsx" onChange={preview} /></label>
        <p>Use Supplier and Product columns on the first sheet. Platform, Email and URL are optional. Prices and approval flags are ignored. Up to 500 rows and 3 MB.</p>
      </fieldset>
      {busy && <p role="status">Reading file…</p>}
      {error && <p role="alert">{error}</p>}
      {pending && <div className={styles.preview}>
        <strong role="status">{pending.accepted.length} ready · {pending.issues.length} skipped</strong>
        <ul>
          {pending.issues.map(({ row, reason }) => <li key={row}>Row {row} — {reason}</li>)}
          {pending.accepted.map(r => <li key={keyFor(r)}>{r.supplier} · {r.product} · {r.platform}</li>)}
        </ul>
        <button type="button" disabled={!pending.accepted.length} onClick={() => {
          setLeads([...leads, ...pending.accepted]); setQuery(""); setPending(null);
        }}>Import valid leads</button>
        <button type="button" onClick={() => setPending(null)}>Cancel</button>
      </div>}
      {!!leads.length && <>
        <label>Search leads<input type="search" value={query} onChange={e => setQuery(e.target.value)} /></label>
        <button type="button" onClick={download}>Download all leads as CSV</button>
        {!visible.length && <p>No matching leads.</p>}
        <ul>{visible.map(r => <li key={keyFor(r)}>
          <strong>{r.supplier}</strong> · {r.product} {r.platform && " · " + r.platform}
          <div>{r.email}</div><div>{r.url}</div>
          <button type="button" disabled={busy || !!pending} onClick={() => setLeads(leads.filter(item => item !== r))}>Remove from list</button>
        </li>)}</ul>
      </>}
    </details>
  );
}
