import { Fragment, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import Image from "next/image";
import Link from "next/link";
import { IoIosCloseCircle } from "react-icons/io";
import { toast } from "react-toastify";
import api from "../../util/Api";
import styles from "../dashboard/management.module.css";
import ShippingPlanner from "./ShippingPlanner";

const categories = { Meal: "Meals", Product: "Products", Utensil: "Kitchen Utensils" };
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

function menuRows(inventory, offers, storeId) {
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
  for (const offer of offers) {
    if (!offer.itemId || !offer.name) continue;
    rows.set(offer.itemId, {
      ...rows.get(offer.itemId), id: offer.itemId, label: offer.name, type: offer.type,
      price: usd.format((offer.price - offer.discount) / 100), offer,
    });
  }
  return Array.from(rows.values());
}

export default function StoreMenu({ storeId, overview, onAdd }) {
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
      else if (path) setError("Product mapping is unavailable.");
      setLoading(false);
    }
    load().catch(() => {
      if (!signal.aborted) { setLoading(false); setError("Could not load the store menu."); }
    });
    return () => controller.abort();
  }, [account, storeId, path, version]);

  async function remove(row) {
    try {
      const res = await api.delete("/inventory/delete-inventory/" + row.legacyId + "?item_id=" + row.id);
      if (res.status !== 202) throw Error();
      setInventory(current => current.filter(item => item._id !== row.legacyId));
      toast.success("Menu item removed");
    } catch { toast.error("Could not remove this menu item."); }
  }

  const rows = menuRows(inventory, context?.offers || [], storeId);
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
  function planner(offer) {
    return <ShippingPlanner key={offer.id} {...{ path, context, setContext, offer, reload }} />;
  }
  function action(offer, title) {
    return <button type="button" className={styles.mapAction} aria-expanded={mapping === offer.id}
      onClick={() => setMapping(mapping === offer.id ? "" : offer.id)}>
      {mapping === offer.id ? "Close mapping" : title}
    </button>;
  }
  return <div className={styles.storeInfo} data-hj-suppress="">
    <div className={styles.flexend2}>
      <form className={styles.searchflex} onSubmit={e => { e.preventDefault(); setSuggest(false); }}
        onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setSuggest(false); }}
        onKeyDown={e => { if (e.key === "Escape") setSuggest(false); }}>
        <div className={styles.search}>
          <input placeholder="Search" aria-label="Search meals and products" autoComplete="off"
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
        <button className={styles.searchbtn}>Search</button>
      </form>
      <div className={styles.flexend}>
        <label className={styles.filter} htmlFor="menu-category">Filter</label>
        <select id="menu-category" aria-label="Filter category" className={styles.searchbox} value={category}
          onChange={e => { setCategory(e.target.value); setSelected(""); setMapping(""); }}>
          <option value="">All categories</option>
          {Object.entries(categories).map(([type, title]) => <option key={type} value={type}>{title}</option>)}
        </select>
        <Link className={styles.suggestbtn} href="/suggestmeal">+ New Suggestion</Link>
      </div>
    </div>
    <p className={styles.menuHelp}>Search this store’s items above. To add an item from the public catalog, choose{" "}
      <button type="button" className={styles.mapAction} onClick={() => onAdd(query)}>Add from public catalog</button>.
    </p>
    {loading && <p role="status">Loading menu…</p>}
    {error && <p role="alert">{error} <button onClick={reload}>Retry</button></p>}
    {!loading && !error && !groups.length && <p>{query || category ? "No matching items." : "No items in this store yet."}</p>}
    {groups.map(({ title, items }) => <div key={title}>
      <div className={styles.span}><p>{title}</p></div>
      <table className={styles.table}>
        <thead><tr className={styles.menuRow}><th>Name</th><th>Price</th><th>Action</th></tr></thead>
        <tbody>{items.map(row => <Fragment key={row.id}>
          <tr className={styles.menuRow}>
            <td>{row.image && <Image src={row.image} alt="" width={40} height={40} />}
              {row.label}
              {counts.get(row.label) > 1 && <small> · {row.id.slice(-6)}</small>}
            </td>
            <td>{row.price}</td>
            <td>{row.offer ? action(row.offer, "Map product") :
              <button type="button" className={styles.mapAction} onClick={() => onAdd(row.label)}>Find in catalog</button>}
              {row.legacyId && <button className={styles.menuRemove} aria-label={"Remove " + row.label + " from menu"}
                onClick={() => remove(row)}><IoIosCloseCircle color="#949494" size={20} /></button>}
            </td>
          </tr>
          {row.offer && mapping === row.offer.id && <tr><td colSpan={3}>{planner(row.offer)}</td></tr>}
        </Fragment>)}</tbody>
      </table>
    </div>)}
    {sample && !query && !category && <>
      {action(sample, "Try mapping a sample product")}
      {mapping === sample.id && planner(sample)}
    </>}
  </div>;
}
