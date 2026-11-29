import { useRouter } from "next/router";
import { useEffect, useRef, useState } from "react";
import { GoTriangleUp, GoSearch } from "react-icons/go";
import { IoIosSearch } from "react-icons/io";
import styles from "../public-market/public-market.module.css";
import axios from "../../util/Api";

const categories = ["All", "Stores", "Meals", "Products", "Kitchen Utensils"];
const types = { Meals: "Meal", Products: "Product", "Kitchen Utensils": "Utensil" };

export function openMarketplaceResult(router, result) {
  const name = result.label;
  if (result.category === "Stores") {
    return router.push({ pathname: "/store/[name]", query: { name, id: result.id } });
  }
  const kind = result.category === "Meals" ? "meal" : "product";
  return router.push({ pathname: "/" + kind + "/[chef_name]/[name]", query: {
    chef_name: result.creator || "item", name, id: result.id
  } });
}

export const MobileSearch = ({ category = "All", onCategoryChange, onResults }) => {
  const router = useRouter();
  const ref = useRef(null);
  const [value, setValue] = useState("");
  const [show, setShow] = useState(false);
  const [showCategory, setShowCategory] = useState(false);
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [resolvedQuery, setResolvedQuery] = useState("");
  const query = value.trim();
  const visible = results.filter(r => category === "All" || r.category === category);

  useEffect(() => {
    const close = e => {
      if (ref.current && !ref.current.contains(e.target)) {
        setShow(false); setShowCategory(false);
      }
    };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, []);

  useEffect(() => {
    let active = true;
    setResults([]); setError(false); setResolvedQuery("");
    if (!query) { setLoading(false); return; }
    setLoading(true);
    const timer = setTimeout(async () => {
      const [items, stores] = await Promise.allSettled([
        axios.get("/items/filter/" + encodeURIComponent(query)),
        axios.get("/stores/store/" + encodeURIComponent(query))
      ]);
      if (!active) return;
      const itemRows = items.status === "fulfilled" ? items.value.data?.data : [];
      const storeRows = stores.status === "fulfilled" ? stores.value.data?.data?.supplier : [];
      const mapped = (Array.isArray(itemRows) ? itemRows : []).filter(i => i._id && i.item_name).map(i => ({
        id: i._id, label: i.item_name, image: i.itemImage0,
        category: Object.keys(types).find(k => types[k] === i.item_type || (k === "Kitchen Utensils" && i.item_type === "Utensils")),
        creator: i.meal_chef || [i.user?.first_name, i.user?.last_name].filter(Boolean).join(" ")
      })).filter(i => i.category);
      setResults([...mapped, ...(Array.isArray(storeRows) ? storeRows : []).filter(s => s._id && s.store_name).map(s => ({
        id: s._id, label: s.store_name, category: "Stores", image: s.background_picture
      }))]);
      setError(items.status === "rejected" || stores.status === "rejected");
      setResolvedQuery(query); setLoading(false);
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [query]);

  const submit = e => {
    e.preventDefault();
    if (!query) { onResults?.(null); return; }
    if (loading || resolvedQuery !== query) return;
    onResults?.({ query, results, error });
    setShow(false); setShowCategory(false);
  };

  return (
    <form className={`${styles.two3} ${styles.marketSearch}`} ref={ref} onSubmit={submit} onKeyDown={e => { if (e.key === "Escape") { setShow(false); setShowCategory(false); } }}>
      <div>
        <button type="button" className={styles.cats} aria-expanded={showCategory}
          onClick={() => { setShow(false); setShowCategory(v => !v); }}>
          {category}<GoTriangleUp className={!showCategory ? styles.rotate : styles.nonrotate} size={15}/>
        </button>
        {showCategory && <div className={styles.categories}>
          {categories.map(c => <p key={c}><button type="button" onClick={() => {
            onCategoryChange?.(c); setShowCategory(false);
          }}>{c}</button></p>)}
        </div>}
      </div>
      <div className={styles.searchflex}>
        <div className={styles.searchboxfield}>
          <GoSearch size={12} color="#949494"/>
          <input aria-label="Search Marketplace" placeholder="Search Marketplace" autoComplete="off" type="search" value={value}
            onFocus={() => { setShowCategory(false); setShow(true); }} onChange={e => {
              setValue(e.target.value); setShowCategory(false); setShow(true); onResults?.(null);
            }}/>
          {show && query && <div className={styles.searchDropdown}>
            {loading || resolvedQuery !== query ? <p>Searching…</p> : <>
              {error && <p>Some results could not be loaded. Try again.</p>}
              {categories.slice(1).filter(c => category === "All" || c === category).map(c => {
                const rows = visible.filter(r => r.category === c);
                return <div key={c}>
                  <h4 className={styles.storeTitle}>{c} ({rows.length})</h4>
                  <div className={styles.bord}/>
                  <div className={styles.list}>{rows.length ? rows.slice(0,4).map(r =>
                    <p key={r.id}><button type="button" onClick={() => openMarketplaceResult(router,r)}>{r.label}</button></p>
                  ) : <div className={styles.result}><p>No Result Found</p><button type="button" onClick={() => router.push(c === "Stores" ? "/suggest-store/" + encodeURIComponent(query) : c === "Meals" ? "/suggestmeal" : c === "Products" ? "/suggestproduct" : "/suggestutensil")}>Suggest {c === "Stores" ? "Store" : c === "Meals" ? "Meal" : c === "Products" ? "Product" : "Utensil"}</button></div>}</div>
                </div>;
              })}
            </>}
          </div>}
        </div>
        <button type="submit" className={styles.searchbtn} aria-label="Search marketplace" disabled={!!query && (loading || resolvedQuery !== query)}><IoIosSearch size={15}/></button>
      </div>
    </form>
  );
};
