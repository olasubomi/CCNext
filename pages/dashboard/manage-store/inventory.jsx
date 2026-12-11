import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import Header from "../../../src/components/Header/Header";
import api from "../../../src/util/Api";
import styles from "../../../src/components/dashboard/purchasingInventory.module.css";

const allowedCatalogTypes = ["Product", "Meal", "Utensil"];
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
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

function CatalogPicker({ value, onSelect }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const searchRequest = useRef(null);
  useEffect(() => () => searchRequest.current?.abort(), []);

  function changeQuery(event) {
    searchRequest.current?.abort();
    setQuery(event.target.value);
    setResults([]);
    setStatus("");
    setError("");
    onSelect("");
  }

  async function search() {
    const name = query.trim();
    if (!name) return;
    searchRequest.current?.abort();
    const controller = new AbortController();
    searchRequest.current = controller;
    onSelect("");
    setResults([]);
    setError("");
    setStatus("Searching public catalog…");
    try {
      const { data } = await api.get("/items/1", {
        params: {
          name: name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
          status: "Public",
          type: allowedCatalogTypes.join(","),
          limit: 25,
        },
        signal: controller.signal,
        timeout: 10000,
      });
      const items = data?.data?.items;
      if (!Array.isArray(items)) throw new Error("Unexpected catalog response");
      if (controller.signal.aborted) return;
      const eligible = items.filter(item => item._id && item.item_name &&
        allowedCatalogTypes.includes(item.item_type) &&
        item.item_status?.at(-1)?.status?.toLowerCase() === "public");
      setResults(eligible);
      setStatus(eligible.length ? "Select the catalog item you want to sell." : "No public catalog items matched. Try a different search.");
    } catch (error) {
      if (controller.signal.aborted) return;
      setStatus("");
      setError(requestError(error, "Catalog search failed. Try again."));
    }
  }

  return (
    <div className={styles.catalog}>
      <label htmlFor="catalog-search">Search the public catalog</label>
      <div className={styles.search}>
        <input
          id="catalog-search"
          type="search"
          maxLength={100}
          value={query}
          onChange={changeQuery}
          onKeyDown={event => {
            if (event.key === "Enter") {
              event.preventDefault();
              search();
            }
          }}
        />
        <button type="button" className={styles.secondary} disabled={!query.trim()} onClick={search}>Search</button>
      </div>
      <p role="status">{status}</p>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {results.length > 0 && (
        <label>
          Catalog item
          <select required value={value} onChange={event => onSelect(event.target.value)}>
            <option value="">Choose a catalog item</option>
            {results.map(item => {
              const duplicate = results.some(other => other._id !== item._id &&
                other.item_name === item.item_name && other.item_type === item.item_type);
              return (
                <option key={item._id} value={item._id}>
                  {item.item_name} · {item.item_type}{duplicate ? " · " + item._id.slice(-6) : ""}
                </option>
              );
            })}
          </select>
        </label>
      )}
    </div>
  );
}

function OfferForm({ offer, saving, onSave, onCancel }) {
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
      onSave({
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
        {offer ? <p>Catalog item: <strong>{offer.item_name}</strong></p> : <CatalogPicker value={item} onSelect={setItem} />}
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

function InventoryOffers({ store, saving, setSaving }) {
  const path = `/stores/${encodeURIComponent(store.id)}/inventory-v2`;
  const offers = useInventoryList(path, "offers", "Purchasing inventory could not load. Try again.");
  const [editing, setEditing] = useState(undefined);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const writeInProgress = useRef(false);
  const readOnly = offers.loading || !!offers.error;
  const locked = readOnly || saving;

  function openOffer(offer) {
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

  return (
    <section className={styles.section} aria-labelledby="offers-heading">
      <div className={styles.heading}>
        <h2 id="offers-heading">{store.name} offers</h2>
        <div className={styles.actions}>
          <button type="button" className={styles.secondary} disabled={saving || offers.loading} onClick={offers.reload}>Refresh offers</button>
          <button type="button" className={styles.primary} disabled={locked} onClick={() => openOffer(null)}>Add offer</button>
        </div>
      </div>
      {offers.loading && <p role="status">Loading offers…</p>}
      {offers.error && <p role="alert" className={styles.error}>{offers.error}</p>}
      {offers.signedOut && <SignInLink />}
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {status && <p role="status">{status}</p>}
      {!readOnly && editing !== undefined && (
        <OfferForm
          key={editing ? editing.id + "/" + editing.revision : "new"}
          offer={editing}
          saving={saving}
          onSave={payload => writeOffer(payload)}
          onCancel={() => openOffer(undefined)}
        />
      )}
      {offers.rows?.length === 0 && <p>This store has no purchasing offers.</p>}
      {offers.rows?.length > 0 && (
        <ul className={styles.offers}>
          {offers.rows.map(offer => (
            <li key={offer.id} className={styles.offer}>
              <h3>{offer.item_name || "Catalog item unavailable"}</h3>
              <p>{offer.availability === "AVAILABLE" ? "Available" : "Unavailable"}</p>
              <dl>
                <div><dt>Unit price</dt><dd>{Number.isSafeInteger(offer.price_cents) ? usd.format(offer.price_cents / 100) : "—"}</dd></div>
                <div><dt>Tax rate</dt><dd>{Number.isSafeInteger(offer.tax_bps) ? `${offer.tax_bps / 100}%` : "—"}</dd></div>
                <div><dt>Stock</dt><dd>{offer.stock_policy === "TRACKED" ? `${offer.quantity_in_stock} units` :
                  offer.stock_policy === "MADE_TO_ORDER" ? "Made to order" : "Unconfirmed"}</dd></div>
              </dl>
              <div className={styles.actions}>
                <button type="button" className={styles.secondary} disabled={locked} onClick={() => openOffer(offer)}>Edit offer</button>
                {offer.availability === "AVAILABLE" && (
                  <button type="button" className={styles.secondary} disabled={locked} onClick={() => writeOffer(null, offer)}>Remove from sale</button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function SignInLink() {
  return <Link href="/login">Sign in to manage inventory</Link>;
}

function InventoryManager({ requestedStoreId }) {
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
        <p role="status">Purchasing inventory access is unavailable for this store. Ask your administrator to confirm the store setup and your purchasing assignment.</p>
      )}
      {!requestedStoreId && managed.rows?.length === 0 && <p>This account has no stores assigned for managing purchasing inventory.</p>}
      {!requestedStoreId && stores.length > 0 && (
        <label className={styles.store}>
          Store
          <select disabled={saving} value={selectedStore?.id || ""} onChange={event => setStoreId(event.target.value)}>
            <option value="" disabled>Choose a managed store</option>
            {stores.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}
          </select>
        </label>
      )}
      {selectedStore && <InventoryOffers key={selectedStore.id} store={selectedStore} saving={saving} setSaving={setSaving} />}
    </>
  );
}

export default function PurchasingInventory() {
  const router = useRouter();
  const requestedStoreId = typeof router.query.storeId === "string" ? router.query.storeId : "";
  const invalidStoreSelection = Array.isArray(router.query.storeId);
  const userId = useSelector(state => state.Auth.authUser?._id);
  return (
    <>
      <Head><title>Purchasing inventory · Chop Chow</title></Head>
      <Header />
      <main className={styles.page}>
        {requestedStoreId
          ? <Link href={{ pathname: "/dashboard/management", query: { storeId: requestedStoreId } }}>Back to store management</Link>
          : <Link href="/dashboard/manage-store">Back to Manage Stores</Link>}
        <h1>Purchasing inventory</h1>
        <p>Manage the products, meals, and utensils customers can buy from each store.</p>
        {invalidStoreSelection && <p role="alert">Choose a single store from Manage Stores.</p>}
        {router.isReady && !invalidStoreSelection && (
          <InventoryManager key={`${userId || "current-session"}/${requestedStoreId}`} requestedStoreId={requestedStoreId} />
        )}
      </main>
    </>
  );
}
