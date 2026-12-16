import CatalogOption from "./CatalogOption";
import { DropDownSelect } from "../select/select";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import api from "../../util/Api";
import styles from "../dashboard/purchasingInventory.module.css";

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

function normalizeName(name) {
  return name.toLowerCase().trim().replace(/\s+/g, " ");
}

function catalogOptions(items) {
  const labels = items.map(item => item.name + " · " + item.type);
  const counts = new Map();
  for (const label of labels) counts.set(label, (counts.get(label) || 0) + 1);
  return items.map((item, index) => ({
    value: item.id,
    name: normalizeName(item.name),
    image: item.image,
    type: item.type,
    title: item.name + (counts.get(labels[index]) > 1 ? " · " + item.id.slice(-6) : ""),
    label: labels[index] + (counts.get(labels[index]) > 1 ? " · " + item.id.slice(-6) : ""),
  })).sort((a, b) => a.label.localeCompare(b.label));
}

function CatalogPicker({ offers, path, value, onSelect, initialQuery = "", saving }) {
  const [query, setQuery] = useState(initialQuery);
  const [options, setOptions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      setLoading(true);
      setError("");
      const items = [];
      let after;
      do {
        const { data } = await api.get(path + "/catalog", { params: { after }, signal, timeout: 15000 });
        if (signal.aborted) return;
        if (!Array.isArray(data?.items) || (data.next && (typeof data.next !== "string" || data.next <= (after || "")))) {
          throw Error("Unexpected catalog response");
        }
        items.push(...data.items.filter(row => row.id && row.name && allowedCatalogTypes.includes(row.type)));
        after = data.next;
      } while (after);
      setOptions(catalogOptions(items));
      setLoading(false);
    }
    load().catch(err => {
      if (signal.aborted) return;
      setError(requestError(err, "Could not load the public catalog."));
      setLoading(false);
    });
    return () => controller.abort();
  }, [path, retry]);

  const listed = new Set(offers.map(offer => offer.item));
  const term = normalizeName(query);
  const singular = term.length > 3 && term.endsWith("s") && !term.endsWith("ss") ? term.slice(0, -1) : term;
  const matches = options.filter(option => option.name.includes(singular));
  const missing = !loading && !error && !matches.length;
  const exact = option => option.name === term || option.name === singular;
  return <div className={styles.catalog}>
    <label htmlFor="catalog-search">Search the public catalog</label>
    <DropDownSelect
      placeholder="Browse or type an item name"
      disabled={saving || !!error}
      inputValue={query}
      onChange={text => { setQuery(text); onSelect(""); }}
      onSelect={option => { setQuery(""); onSelect(option?.value || ""); }}
      options={term ? matches.sort((a, b) => Number(exact(b)) - Number(exact(a))) : options}
      formatOptionLabel={(option, { context }) => context === "value" ? option.label :
        <CatalogOption option={option} offer={listed.has(option.value)} />}
      noOptionsMessage={() => options.length ? "No matching public items." : "No public items available."}
      selectProps={{
        inputId: "catalog-search",
        instanceId: "catalog-search",
        value: options.find(option => option.value === value) || null,
        filterOption: null,
        menuIsOpen: missing ? false : undefined,
        isClearable: true,
        isLoading: loading,
        openMenuOnFocus: true,
        autoFocus: !!initialQuery,
        maxMenuHeight: 260,
        classNamePrefix: "catalog",
        styles: {},
        theme: theme => ({ ...theme, colors: { ...theme.colors, primary: "#186438", primary25: "#ecf7ef" } }),
      }}
    />
    {missing && <div className={styles.suggestMissing}>
      <p role="status">{term ? "No public items match this name." : "No public items available."}</p>
      <div className={styles.actions}>
        {allowedCatalogTypes.map(type => <a key={type} target="_blank" rel="noopener noreferrer"
          href={"/suggest" + type.toLowerCase() + "#suggest=" + encodeURIComponent(query.trim().slice(0, 100))}>
          Suggest {type.toLowerCase()}
        </a>)}
      </div>
      <p>Suggestions open in a new tab. Once the item is public, refresh the catalog to add it here.</p>
      <button type="button" className={styles.secondary} onClick={() => setRetry(n => n + 1)}>Refresh catalog</button>
    </div>}
    {error && <p role="alert" className={styles.error}>{error} <button type="button"
      onClick={() => setRetry(n => n + 1)}>Retry</button></p>}
  </div>;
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
        {offer ? <p>Catalog item: <strong>{offer.item_name}</strong></p> : <CatalogPicker offers={offers} path={path} saving={saving} initialQuery={catalogQuery} value={item} onSelect={setItem} />}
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

function InventoryOffers({ store, saving, setSaving, catalogQuery }) {
  const path = `/stores/${encodeURIComponent(store.id)}/inventory-v2`;
  const offers = useInventoryList(path, "offers", "Purchasing inventory could not load. Try again.");
  const [editing, setEditing] = useState(catalogQuery === undefined ? undefined : null);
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
          offers={offers.rows}
          path={path}
          key={editing ? editing.id + "/" + editing.revision : "new"}
          catalogQuery={catalogQuery}
          offer={editing}
          saving={saving}
          onSave={payload => writeOffer(payload)}
          onCancel={() => openOffer(undefined)}
        />
      )}
      {offers.rows?.length === 0 && editing === undefined && <p>No offers yet. Choose Add offer to find a public product, meal or utensil and set this store’s price and stock.</p>}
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

export default function InventoryManager({ requestedStoreId, catalogQuery }) {
  const managed = useInventoryList("/stores/inventory-v2/managed-stores", "stores", "Managed stores could not load. Try again.");
  const [storeId, setStoreId] = useState("");
  const [saving, setSaving] = useState(false);
  const stores = managed.rows || [];
  const selectedStore = requestedStoreId
    ? stores.find(store => store.id.toLowerCase() === requestedStoreId.toLowerCase())
    : stores.length === 1 ? stores[0] : stores.find(store => store.id === storeId);

  return (
    <>
      <p>Each offer sets the price and availability for one catalog item at this store. You can use public items suggested by others.</p>
      {managed.loading && <p role="status">Loading managed stores…</p>}
      {managed.error && <p role="alert" className={styles.error}>{managed.error}</p>}
      {managed.signedOut ? <SignInLink /> : managed.error &&
        <button type="button" className={styles.secondary} onClick={managed.reload}>Retry loading stores</button>}
      {requestedStoreId && managed.rows && !selectedStore && (
        <p role="status">You don’t have inventory access for this store. Ask a platform administrator to check the store’s checkout setup and your Inventory permission under Supplier permissions.</p>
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
      {selectedStore && <InventoryOffers key={selectedStore.id} store={selectedStore} saving={saving} setSaving={setSaving} catalogQuery={catalogQuery} />}
    </>
  );
}
