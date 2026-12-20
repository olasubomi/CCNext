import { useEffect, useRef, useState } from "react";
import api from "../../util/Api";
import styles from "./supplierPermissions.module.css";

const capabilities = [
  ["inventory", "Manage inventory", "Manage store offers, stock and pricing."],
  ["fulfillment", "Fulfill orders", "View paid orders and update fulfillment status."],
];

export default function SupplierPermissions({ store, onClose }) {
  const dialog = useRef(null);
  const [result, setResult] = useState(null);
  const [draft, setDraft] = useState(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);
  const path = "/stores/moderation/" + store._id + "/permissions";

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    api.get(path, { signal: controller.signal }).then(({ data }) => {
      if (controller.signal.aborted) return;
      setResult(data);
      setDraft(data.accounts?.[0] || null);
    }).catch(err => {
      if (!controller.signal.aborted) setError(err.response?.status === 403
        ? "Verified platform administrator access required." : "Could not load supplier permissions.");
    });
    return () => controller.abort();
  }, [path, reload]);

  const original = result?.accounts?.find(account => account.id === draft?.id);
  const changed = original && capabilities.some(([key]) => original[key] !== draft[key]);

  async function save(event) {
    event.preventDefault();
    if (saving || !changed || !reason.trim() || error) return;
    setSaving(true);
    setSaved("");
    try {
      const { data } = await api.patch(path, {
        user: draft.id, inventory: draft.inventory, fulfillment: draft.fulfillment,
        reason: reason.trim(), revision: result.revision,
      });
      setResult({ ...result, revision: data.revision,
        accounts: result.accounts.map(account => account.id === draft.id ? draft : account) });
      setSaved("Permissions saved for " + (draft.email || draft.name) + ".");
      setReason("");
    } catch (err) {
      setError(err.response?.status === 409 ? "Permissions changed. Reload to review the latest access."
        : "Save could not be confirmed. Reload before trying again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog className={styles.panel} ref={dialog} aria-labelledby="permission-title"
      onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}>
      <header>
        <div><small>{store.store_name}</small><h2 id="permission-title">Supplier permissions</h2></div>
        <button type="button" disabled={saving} onClick={onClose} aria-label="Close permissions">×</button>
      </header>
      {error && <div role="alert">{error} <button type="button" onClick={() => {
        setError(""); setDraft(null); setResult(null); setReason(""); setReload(reload + 1);
      }}>Reload</button></div>}
      {!result && !error && <p role="status">Loading permissions…</p>}
      {result && !result.configured && <p>Set up checkout for this store before assigning inventory or fulfillment.</p>}
      {result?.configured && !draft && <p>No eligible users. Add a verified supplier to this store first.</p>}
      {draft && <form onSubmit={save}>
        <label>Supplier user
          <select value={draft.id} disabled={saving || !!error} onChange={event => {
            setDraft(result.accounts.find(account => account.id === event.target.value));
            setReason(""); setSaved("");
          }}>
            {result.accounts.map(account => <option key={account.id} value={account.id}>
              {account.name} · {account.email || account.id}{account.owner ? " (owner)" : ""}
            </option>)}
          </select>
        </label>
        {draft.inherited && <p>Verified store owners automatically manage inventory and fulfill orders for this store.</p>}
        {draft.inactive && <p>These saved permissions are inactive. Clear them before restoring staff access.</p>}
        {!draft.inactive && !draft.inherited && !draft.eligible && <p>This account can only have existing access removed.</p>}
        {capabilities.map(([key, title, detail]) => (
          <label key={key} className={styles.choice}>
            <input type="checkbox" checked={draft[key]} disabled={saving || !!error || draft.inherited || (!draft.eligible && !original[key])}
              onChange={event => { setDraft({ ...draft, [key]: event.target.checked }); setSaved(""); }} />
            <span><strong>{title}</strong><small>{detail}</small></span>
          </label>
        ))}
        <p>Changes apply only to this store. Ownership, staff, supplier leads and shipping settings stay unchanged.</p>
        {!draft.inherited && <>
        <label>Reason for change
          <textarea required maxLength={240} rows={2} value={reason} disabled={saving || !!error}
            onChange={event => setReason(event.target.value)} />
        </label>
        <button className={styles.primary} disabled={saving || !!error || !changed || !reason.trim()}>
          {saving ? "Saving…" : "Save permissions"}
        </button>
        </>}
        {saved && <strong role="status">{saved}</strong>}
      </form>}
    </dialog>
  );
}
