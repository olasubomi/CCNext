import api from "../../util/Api";
import { useEffect, useState } from "react";
import { exportLeads, fileRows, keyFor, review } from "../../util/supplierLeads.mjs";
import styles from "./supplierDirectory.module.css";

export default function SupplierDirectory({ storeId, storage }) {
  const [leads, setLeads] = useState([]);
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [reload, setReload] = useState(0);
  const [saved, setSaved] = useState(null);
  const [conflict, setConflict] = useState(false);
  const [denied, setDenied] = useState(false);
  const endpoint = "/stores/manage/" + encodeURIComponent(storeId) + "/supplier-leads";
  const dirty = storage && saved && saved.leads !== leads;
  const locked = busy || !!pending || (storage && !saved);

  useEffect(() => {
    if (!storage) return;
    const controller = new AbortController();
    const { signal } = controller;
    setBusy(true);
    setError("");
    api.get(endpoint, { signal }).then(({ data }) => {
      if (signal.aborted) return;
      if (!Array.isArray(data?.leads) || !Number.isSafeInteger(data.revision)) throw new Error();
      setSaved(data);
      setLeads(data.leads);
      setConflict(false);
      setQuery("");
    }).catch(e => {
      if (signal.aborted) return;
      if ([401, 403, 404].includes(e.response?.status)) setDenied(true);
      else setError("Could not load the saved list. Try again.");
    }).finally(() => { if (!signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [endpoint, storage, reload]);

  useEffect(() => {
    if (!dirty) return;
    function warn(event) { event.preventDefault(); event.returnValue = ""; }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function save() {
    setBusy(true);
    setError("");
    try {
      const { data } = await api.put(endpoint, { revision: saved.revision, leads });
      if (data?.revision !== saved.revision + 1) throw new Error();
      setSaved({ revision: data.revision, leads });
    } catch (e) {
      const status = e.response?.status;
      if ([401, 403, 404].includes(status)) setDenied(true);
      else if (status === 409) {
        setConflict(true);
        setError("The saved list changed. Download your edits before loading the latest version.");
      } else setError(status === 400 ? "Check field values and list size before saving." : "Save not confirmed. Your edits are still here.");
    } finally { setBusy(false); }
  }

  function loadLatest() {
    if (dirty && !window.confirm("Discard unsaved changes and reload the saved list?")) return;
    setPending(null);
    setReload(value => value + 1);
  }

  if (denied) return <p role="alert">Supplier directory access is unavailable. Reopen the store to check access.</p>;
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
    <section className={styles.directory} data-hj-suppress="">
      <h3>Supplier directory{(!storage || saved) && " · " + leads.length + " leads"}</h3>
      <p>These private leads are unverified. Adding a lead does not contact a supplier or create inventory. Use Inventory → Add offer to set price and stock. On an eligible offer, choose Estimate shipping to try a saved lead in a shipping estimate.</p>
      {storage ? (
        <div>
          <p role="status">{busy ? "Working…" : !saved ? "Saved list unavailable" :
            dirty ? "Unsaved changes" : saved.revision ? "Saved version " + saved.revision : "No saved leads yet"}</p>
          <button type="button" disabled={locked || !dirty || conflict} onClick={save}>Save private list</button>
          {(!saved || conflict || dirty) && <button type="button" disabled={busy || !!pending} onClick={loadLatest}>Reload saved list</button>}
        </div>
      ) : <p>Local preview only. Download a CSV before leaving this store or refreshing.</p>}
      <fieldset disabled={locked || conflict}>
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
      {busy && !storage && <p role="status">Reading file…</p>}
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
          <button type="button" disabled={locked || conflict} onClick={() => setLeads(leads.filter(item => item !== r))}>Remove from list</button>
        </li>)}</ul>
      </>}
    </section>
  );
}
