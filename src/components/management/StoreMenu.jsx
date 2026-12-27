import { Fragment, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import Image from "next/image";
import Link from "next/link";
import { toast } from "react-toastify";
import api from "../../util/Api";
import styles from "../dashboard/management.module.css";
import ShippingPlanner from "./ShippingPlanner";

const categories = { Meal: "Meals", Product: "Products", Utensil: "Kitchen Utensils", Other: "Other items" };
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

function menuRows(inventory, plans, offers, storeId) {
  const rows = new Map();
  for (const record of inventory) {
    if (!record.item?._id || !record.item.item_name ||
        !record.storeId?.some(store => (store?._id ?? store) === storeId)) continue;
    const price = record.meal_price?.find(entry => entry.store_id === storeId);
    rows.set(record.item._id, {
      id: record.item._id, legacyId: record._id, label: record.item.item_name,
      image: record.item.itemImage0, type: record.item_type === "Utensils" ? "Utensil" : record.item_type,
      price: price ? (price.currency || "") + price.price : "—",
    });
  }
  // Names can repeat. Only a catalog ID can link a menu row to a store offer.
  for (const offer of plans) {
    if (!offer.itemId || !offer.name) continue;
    rows.set(offer.itemId, {
      ...rows.get(offer.itemId), id: offer.itemId, label: offer.name, type: offer.type,
      price: usd.format((offer.price - offer.discount) / 100), offer,
    });
  }
  for (const sale of offers) {
    if (sale.store !== storeId || !sale.item) continue;
    const existing = rows.get(sale.item);
    const offer = existing?.offer?.id === sale.id ? existing.offer : undefined;
    rows.set(sale.item, {
      ...existing, id: sale.item, sale, offer, label: sale.item_name || existing?.label || "Catalog item unavailable",
      type: sale.item_type || existing?.type,
      price: Number.isSafeInteger(sale.price_cents) ? usd.format(sale.price_cents / 100) : "—",
    });
  }
  return Array.from(rows.values(), row => ({
    ...row, type: Object.hasOwn(categories, row.type) ? row.type : "Other",
  }));
}

export default function StoreMenu({ storeId, overview, profile, offers = [], actions, editing, editor }) {
  const account = useSelector(state => state.Auth.authUser?._id);
  const path = overview?.store === storeId.toLowerCase() && overview.leadStorage === true
    ? "/stores/manage/" + encodeURIComponent(storeId) + "/shipping-plan" : null;
  const [inventory, setInventory] = useState([]);
  const [context, setContext] = useState(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [suggest, setSuggest] = useState(false);
  const [selected, setSelected] = useState("");
  const [mapping, setMapping] = useState("");
  const [version, setVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!profile) { setLoading(false); return; }
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      setLoading(true);
      setError("");
      setContext(null);
      setInventory([]);
      const user = account || JSON.parse(localStorage.getItem("user") || "{}")?._id;
      const [menu, plan] = await Promise.allSettled([
        user && api.get("/inventory/user-inventory/" + encodeURIComponent(user), { signal }),
        path && api.get(path, { signal }),
      ]);
      if (signal.aborted) return;
      const records = menu.value?.data?.data?.inventoryItems;
      if (Array.isArray(records)) setInventory(records);
      else setError("Could not load the store menu.");
      const data = plan.value?.data;
      if (path && data?.offers?.length && data.leads?.length) setContext(data);
      else if (path) setError("Shipping estimates are unavailable.");
      setLoading(false);
    }
    load().catch(() => {
      if (!signal.aborted) { setLoading(false); setError("Could not load the store menu."); }
    });
    return () => controller.abort();
  }, [account, storeId, path, version, profile]);

  async function remove(row) {
    if (!window.confirm("Remove the menu listing for " + row.label + "? This won’t remove any purchasing offer from sale.")) return;
    try {
      const res = await api.delete("/inventory/delete-inventory/" + row.legacyId + "?item_id=" + row.id);
      if (res.status !== 202) throw Error();
      setInventory(current => current.filter(item => item._id !== row.legacyId));
      toast.success("Menu item removed");
    } catch { toast.error("Could not remove this menu item."); }
  }

  const rows = menuRows(inventory, context?.offers || [], offers, storeId);
  const counts = new Map();
  for (const row of rows) counts.set(row.label, (counts.get(row.label) || 0) + 1);
  const groups = Object.entries(categories).filter(([type]) => !category || type === category)
    .map(([type, title]) => ({
      title, items: rows.filter(row => row.type === type &&
        (selected ? row.id === selected : row.label.toLowerCase().includes(query.trim().toLowerCase()))),
    })).filter(group => group.items.length);
  const sample = context?.offers.find(offer => offer.id === "sample");
  const reload = () => setVersion(v => v + 1);
  function choose(text, id = "") {
    setSelected(id);
    setQuery(text);
    setSuggest(!id);
    setMapping("");
  }
  function add(text) {
    setMapping("");
    setSuggest(false);
    actions.add(text);
  }
  function planner(offer) {
    return <ShippingPlanner key={offer.id} {...{ path, context, setContext, offer, reload }} />;
  }
  function action(offer, title) {
    return <button type="button" className={styles.mapAction} disabled={actions?.locked} aria-expanded={mapping === offer.id}
      onClick={() => setMapping(mapping === offer.id ? "" : offer.id)}>
      {mapping === offer.id ? "Close estimate" : title}
    </button>;
  }
  return <div className={styles.storeInfo} data-hj-suppress="">
    <div className={styles.flexend2}>
      <form className={styles.searchflex} onSubmit={e => { e.preventDefault(); setSuggest(false); }}
        onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setSuggest(false); }}
        onKeyDown={e => { if (e.key === "Escape") setSuggest(false); }}>
        <div className={styles.search}>
          <input disabled={editing !== undefined} placeholder="Search inventory" aria-label="Search meals and products" autoComplete="off"
            onFocus={() => setSuggest(true)} value={query} onChange={e => choose(e.target.value)}
            type="search" name="search" />
          {suggest && groups.length > 0 && <div className={styles.searchDropdown}>
            {groups.map(({ title, items }) => <div key={title}>
              <h4 className={styles.storeTitle}>{title} ({items.length})</h4>
              <div className={styles.bord} />
              {items.slice(0, 4).map(row => <button type="button" key={row.id} className={styles.menuSuggestion}
                onClick={() => choose(row.label, row.id)}>{row.label} · {row.price}
                {counts.get(row.label) > 1 && " · " + row.id.slice(-6)}
              </button>)}
            </div>)}
          </div>}
        </div>
        <button disabled={editing !== undefined} className={styles.searchbtn}>Search</button>
      </form>
      <div className={styles.flexend}>
        <label className={styles.filter} htmlFor="menu-category">Filter</label>
        <select disabled={editing !== undefined} id="menu-category" aria-label="Filter category" className={styles.searchbox} value={category}
          onChange={e => { setCategory(e.target.value); setSelected(""); setMapping(""); }}>
          <option value="">All categories</option>
          {Object.entries(categories).map(([type, title]) => <option key={type} value={type}>{title}</option>)}
        </select>
        <Link className={styles.suggestbtn} href="/suggestmeal">+ New Suggestion</Link>
      </div>
    </div>
    {actions && <div className={styles.inventoryTools}>
      <button type="button" disabled={actions.locked} onClick={() => add(query)}>Add offer</button>
      <button type="button" disabled={actions.locked} onClick={actions.refresh}>Refresh offers</button>
    </div>}
    {editing === null && editor}
    {actions && <p className={styles.menuHelp}>Remove listing deletes a menu entry only. Remove from sale stops purchases of an available offer. Use Edit offer to change price, stock or availability.</p>}
    {context && <p className={styles.menuHelp}>Estimate shipping compares an offer with a supplier lead privately. It won’t change stock, assign a supplier or place an order.</p>}
    {loading && <p role="status">Loading menu…</p>}
    {error && <p role="alert">{error} <button onClick={reload}>Retry</button></p>}
    {!loading && !error && !groups.length && <p>{query || category ? "No matching items." : "No items in this store yet."}</p>}
    {groups.map(({ title, items }) => <div key={title}>
      <div className={styles.span}><p>{title}</p></div>
      <table className={styles.table}>
        <thead><tr className={styles.menuRow}><th>Name</th><th>Price &amp; stock</th><th>Actions</th></tr></thead>
        <tbody>{items.map(row => <Fragment key={row.id}>
          <tr className={styles.menuRow}>
            <td>{row.image && <Image src={row.image} alt="" width={40} height={40} />}
              {row.label}
              {counts.get(row.label) > 1 && <small> · {row.id.slice(-6)}</small>}
            </td>
            <td>{row.price}
              {row.sale && <>
                <small>{row.sale.availability === "AVAILABLE" ? "Available" : "Unavailable"}</small>
                <small>{row.sale.stock_policy === "TRACKED" ? row.sale.quantity_in_stock + " units" :
                  row.sale.stock_policy === "MADE_TO_ORDER" ? "Made to order" : "Stock unconfirmed"}</small>
                <small>{Number.isSafeInteger(row.sale.tax_bps) ? row.sale.tax_bps / 100 + "% tax" : "Tax unset"}</small>
              </>}
              {actions && !row.sale && !row.offer && <small>Listing only</small>}
            </td>
            <td>
              {row.sale && <>
                <button type="button" className={styles.mapAction} disabled={actions.locked}
                  onClick={() => { setMapping(""); actions.edit(row.sale); }}>Edit offer</button>
                {row.sale.availability === "AVAILABLE" && <button type="button" className={styles.mapAction}
                  disabled={actions.locked} onClick={() => actions.unlist(row.sale)}>Remove from sale</button>}
              </>}
              {row.offer && action(row.offer, "Estimate shipping")}
              {actions && !row.sale && !row.offer && <button type="button" className={styles.mapAction}
                disabled={actions.locked} onClick={() => add(row.label)}>Find in catalog</button>}
              {row.legacyId && <button disabled={actions?.locked} className={styles.menuRemove} aria-label={"Remove " + row.label + " from menu"}
                onClick={() => remove(row)}>Remove listing</button>}
            </td>
          </tr>
          {editing && editing.id === row.sale?.id && <tr><td colSpan={3}>{editor}</td></tr>}
          {row.offer && mapping === row.offer.id && <tr><td colSpan={3}>{planner(row.offer)}</td></tr>}
        </Fragment>)}</tbody>
      </table>
    </div>)}
    {sample && !query && !category && <>
      {action(sample, "Try a sample shipping estimate")}
      {mapping === sample.id && planner(sample)}
    </>}
  </div>;
}
