import StoreMenu from "./StoreMenu";
import CatalogSearch, { allowedCatalogTypes } from "../select/CatalogSearch";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import api from "../../util/Api";
import styles from "../dashboard/purchasingInventory.module.css";

const newOffer = {
  price: "",
  tax: "0",
  stockPolicy: "TRACKED",
  quantity: "",
  availability: "UNAVAILABLE",
};

function hundredths(value) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value);
  return match ? Number(match[1] + (match[2] || "").padEnd(2, "0")) : NaN;
}

function requestError(error, fallback) {
  const status = error.response?.status;
  if (status === 401) return "Your session has expired. Sign in and try again.";
  if (status === 403) return "Your account cannot manage purchasing inventory for this store.";
  const message = error.response?.data?.message;
  return typeof message === "string" && message ? message : fallback;
}

function useInventoryList(path, field, failureMessage) {
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState({ loading: true });

  useEffect(() => {
    const controller = new AbortController();
    setResult({ loading: true });
    api.get(path, { signal: controller.signal })
      .then(({ data }) => {
        if (!Array.isArray(data?.[field])) throw new Error("Unexpected inventory response");
        if (!controller.signal.aborted) setResult({ rows: data[field] });
      })
      .catch(error => {
        if (!controller.signal.aborted) {
          setResult({
            error: requestError(error, failureMessage),
            signedOut: error.response?.status === 401,
          });
        }
      });
    return () => controller.abort();
  }, [path, field, failureMessage, version]);

  return {
    ...result,
    reload: () => setVersion(current => current + 1),
    update: update => setResult(current => ({ rows: update(current.rows || []) })),
  };
}

function CatalogPicker({ offers, path, value, onSelect, initialQuery = "", saving }) {
  const [query, setQuery] = useState(initialQuery);
  return <CatalogSearch offers={offers} path={path + "/catalog"} value={value}
    onSelect={onSelect} query={query} setQuery={setQuery} autoFocus={!!initialQuery}
    saving={saving} requestError={requestError} renderMissing={({ term, refresh }) =>
    <div className={styles.suggestMissing}>
      <p role="status">{term ? "No public items match this name." : "No public items available."}</p>
      <div className={styles.actions}>
        {allowedCatalogTypes.map(type => <a key={type} target="_blank" rel="noopener noreferrer"
          href={"/suggest" + type.toLowerCase() + "#suggest=" + encodeURIComponent(query.trim().slice(0, 100))}>
          Suggest {type.toLowerCase()}
        </a>)}
      </div>
      <p>Suggestions open in a new tab. Once the item is public, refresh the catalog to add it here.</p>
      <button type="button" className={styles.secondary} onClick={refresh}>Refresh catalog</button>
    </div>
    }
  />;
}

function OfferForm({ offers, path, offer, saving, onSave, onCancel, catalogQuery }) {
  const [item, setItem] = useState("");
  const [draft, setDraft] = useState(() => offer ? {
    price: Number.isSafeInteger(offer.price_cents) ? (offer.price_cents / 100).toFixed(2) : "",
    tax: Number.isSafeInteger(offer.tax_bps) ? (offer.tax_bps / 100).toFixed(2) : "",
    stockPolicy: offer.stock_policy === "UNCONFIRMED" ? "" : offer.stock_policy,
    quantity: offer.quantity_in_stock ?? "",
    availability: offer.availability,
  } : newOffer);
  const [error, setError] = useState("");
  const tracked = draft.stockPolicy === "TRACKED";
  const fixedStockPolicy = offer && offer.stock_policy !== "UNCONFIRMED";

  function change(field) {
    return event => setDraft(current => ({ ...current, [field]: event.target.value }));
  }

  function submit(event) {
    event.preventDefault();
    const price = hundredths(draft.price);
    const tax = hundredths(draft.tax);
    const quantity = tracked && draft.quantity !== "" ? Number(draft.quantity) : null;
    if (!offer && !item) {
      setError("Search and select the exact catalog item first.");
    } else if (!Number.isSafeInteger(price) || price < 0) {
      setError("Enter a valid USD price with at most two decimal places.");
    } else if (!Number.isSafeInteger(tax) || tax < 0 || tax > 10000) {
      setError("Enter a tax rate between 0% and 100% with at most two decimal places.");
    } else if (tracked && (!Number.isSafeInteger(quantity) || quantity < 0)) {
      setError("Enter a nonnegative whole number for stock.");
    } else if (tracked && quantity === 0 && draft.availability === "AVAILABLE") {
      setError("Mark the offer unavailable until tracked stock is greater than zero.");
    } else {
      setError("");
      const review = offer?.stock_review_required && draft.availability === "AVAILABLE";
      if (review && !window.confirm(tracked
        ? "Confirm that you counted " + quantity + " available units before relisting."
        : "Confirm that you can prepare this item again before relisting.")) return;
      onSave({
        ...(review && { confirm_stock: true }),
        ...(offer ? { revision: offer.revision } : { item }),
        currency: "USD",
        price_cents: price,
        tax_bps: tax,
        stock_policy: draft.stockPolicy,
        quantity_in_stock: quantity,
        availability: draft.availability,
      });
    }
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <fieldset disabled={saving}>
        {offer ? <p>Catalog item: <strong>{offer.item_name}</strong></p> : <CatalogPicker offers={offers} path={path} saving={saving} initialQuery={catalogQuery} value={item} onSelect={setItem} />}
        {offer?.stock_review_required && <p role="status">A supplier reported this item unavailable. After the refund, verify availability before relisting.</p>}
        <div className={styles.fields}>
          <label>
            Unit price (USD)
            <input value={draft.price} onChange={change("price")} inputMode="decimal" required />
          </label>
          <label>
            Tax rate (%)
            <input value={draft.tax} onChange={change("tax")} inputMode="decimal" required />
          </label>
          <label>
            Stock policy
            <select required disabled={fixedStockPolicy} value={draft.stockPolicy} onChange={change("stockPolicy")}>
              {!draft.stockPolicy && <option value="">Choose a stock policy</option>}
              <option value="TRACKED">Tracked stock</option>
              <option value="MADE_TO_ORDER">Made to order</option>
            </select>
          </label>
          {tracked && (
            <label>
              Units in stock
              <input type="number" min="0" step="1" required value={draft.quantity} onChange={change("quantity")} />
            </label>
          )}
          <label>
            Availability
            <select value={draft.availability} onChange={change("availability")}>
              <option value="UNAVAILABLE">Unavailable</option>
              <option value="AVAILABLE">Available</option>
            </select>
          </label>
        </div>
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <div className={styles.actions}>
          <button type="submit" className={styles.primary}>{saving ? "Saving…" : "Save offer"}</button>
          <button type="button" className={styles.secondary} onClick={onCancel}>Cancel</button>
        </div>
      </fieldset>
    </form>
  );
}

function InventoryOffers({ store, saving, setSaving, profile, overview }) {
  const path = `/stores/${encodeURIComponent(store.id)}/inventory-v2`;
  const offers = useInventoryList(path, "offers", "Inventory could not load. Try again.");
  const [editing, setEditing] = useState();
  const [catalogQuery, setCatalogQuery] = useState("");
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const writeInProgress = useRef(false);
  const readOnly = offers.loading || !!offers.error;
  const locked = readOnly || saving;

  function openOffer(offer, query = "") {
    setCatalogQuery(query.trim());
    setEditing(offer);
    setError("");
    setStatus("");
  }

  async function writeOffer(payload, removeOffer) {
    if (locked || writeInProgress.current) return;
    const offer = removeOffer || editing;
    const offerPath = offer && `${path}/${encodeURIComponent(offer.id)}`;
    writeInProgress.current = true;
    setSaving(true);
    setError("");
    setStatus("");
    try {
      const { data } = removeOffer
        ? await api.delete(offerPath, { data: { revision: offer.revision } })
        : offer ? await api.patch(offerPath, payload) : await api.post(path, payload);
      const saved = data?.offer;
      if (!saved?.id || saved.store !== store.id || !Number.isSafeInteger(saved.revision) ||
          saved.item !== (offer?.item || payload.item) ||
          (offer && (saved.id !== offer.id || saved.revision <= offer.revision)) ||
          (removeOffer && saved.availability !== "UNAVAILABLE")) {
        throw new Error("Unexpected saved offer response");
      }
      offers.update(rows => rows.some(row => row.id === saved.id)
        ? rows.map(row => row.id === saved.id ? saved : row)
        : [...rows, saved]);
      if (offer === editing || !removeOffer) setEditing(undefined);
      setVersion(v => v + 1);
      setStatus(removeOffer ? "Offer removed from sale." : "Offer saved.");
    } catch (error) {
      const fallback = error.response?.status === 409 && offer
        ? "The offer conflicted with the current inventory. Refresh the list before retrying."
        : "The change could not be confirmed. Refresh inventory before retrying.";
      setError(requestError(error, fallback));
    } finally {
      writeInProgress.current = false;
      setSaving(false);
    }
  }

  const editor = !readOnly && editing !== undefined && (
    <div className={styles.page}>
      <OfferForm offers={offers.rows} path={path} catalogQuery={catalogQuery} offer={editing}
        saving={saving} onSave={payload => writeOffer(payload)} onCancel={() => openOffer(undefined)} />
    </div>
  );
  const actions = {
    locked: locked || editing !== undefined,
    add: query => openOffer(null, query),
    edit: offer => openOffer(offer),
    unlist: offer => writeOffer(null, offer),
    refresh: () => { offers.reload(); setVersion(v => v + 1); },
  };
  return (
    <section className={styles.section} aria-label="Store inventory">
      <h2>{profile ? "Inventory" : store.name}</h2>
      {offers.loading && <p role="status">Loading offers…</p>}
      {offers.error && <p role="alert" className={styles.error}>{offers.error} <button onClick={actions.refresh}>Retry</button></p>}
      {offers.signedOut && <SignInLink />}
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {status && <p role="status">{status}</p>}
      <StoreMenu key={version} storeId={store.id} profile={profile} overview={overview}
        offers={offers.rows || []} actions={actions} editing={editing} editor={editor} />
    </section>
  );
}

function SignInLink() {
  return <Link href="/login">Sign in to manage inventory</Link>;
}

export default function InventoryManager({ requestedStoreId, profile = false, overview }) {
  const managed = useInventoryList("/stores/inventory-v2/managed-stores", "stores", "Managed stores could not load. Try again.");
  const [storeId, setStoreId] = useState("");
  const [saving, setSaving] = useState(false);
  const stores = managed.rows || [];
  const selectedStore = requestedStoreId
    ? stores.find(store => store.id.toLowerCase() === requestedStoreId.toLowerCase())
    : stores.length === 1 ? stores[0] : stores.find(store => store.id === storeId);

  return (
    <>
      {managed.loading && <p role="status">Loading managed stores…</p>}
      {managed.error && <p role="alert" className={styles.error}>{managed.error}</p>}
      {managed.signedOut ? <SignInLink /> : managed.error &&
        <button type="button" className={styles.secondary} onClick={managed.reload}>Retry loading stores</button>}
      {requestedStoreId && managed.rows && !selectedStore && (
        <p role="status">You don’t have inventory access for this store. Ask a platform administrator to check the store’s checkout setup and your Inventory permission under Supplier permissions.</p>
      )}
      {!requestedStoreId && managed.rows?.length === 0 && <p>This account has no stores assigned for managing inventory.</p>}
      {!requestedStoreId && stores.length > 0 && (
        <label className={styles.store}>
          Store
          <select disabled={saving} value={selectedStore?.id || ""} onChange={event => setStoreId(event.target.value)}>
            <option value="" disabled>Choose a managed store</option>
            {stores.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}
          </select>
        </label>
      )}
      {profile && !managed.loading && !selectedStore && <StoreMenu storeId={requestedStoreId} profile overview={overview} />}
      {selectedStore && <InventoryOffers key={selectedStore.id} store={selectedStore} saving={saving} setSaving={setSaving} profile={profile} overview={overview} />}
    </>
  );
}
