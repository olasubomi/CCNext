import { useEffect, useState } from "react";
import { DropDownSelect } from "./select";
import CatalogOption from "../management/CatalogOption";
import api from "../../util/Api";
import styles from "../dashboard/purchasingInventory.module.css";

export const allowedCatalogTypes = ["Product", "Meal", "Utensil"];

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
    stores: item.stores,
    catalogPrice: item.catalogPrice,
    type: item.type,
    title: item.name + (counts.get(labels[index]) > 1 ? " · " + item.id.slice(-6) : ""),
    label: labels[index] + (counts.get(labels[index]) > 1 ? " · " + item.id.slice(-6) : ""),
  })).sort((a, b) => a.label.localeCompare(b.label));
}

export default function CatalogSearch({
  offers = [], path, value, onSelect, query, setQuery, autoFocus, saving,
  grocery = false, renderMissing, requestError,
}) {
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
        const { data } = await api.get(path, { publicAuth: grocery, params: { after }, signal, timeout: 15000 });
        if (signal.aborted) return;
        if (!Array.isArray(data?.items) || (data.next && (typeof data.next !== "string" || data.next <= (after || "")))) {
          throw Error("Unexpected catalog response");
        }
        items.push(...data.items.filter(row => row.id && row.name && (grocery || allowedCatalogTypes.includes(row.type))));
        after = data.next;
      } while (after);
      setOptions(catalogOptions(items));
      setLoading(false);
    }
    load().catch(err => {
      if (signal.aborted) return;
      setError(requestError?.(err, "Could not load the public catalog.") || "Could not load the public catalog.");
      setLoading(false);
    });
    return () => controller.abort();
  }, [path, retry, grocery, requestError]);

  const listed = new Set(offers.map(offer => offer.item));
  const term = normalizeName(query);
  const singular = term.length > 3 && term.endsWith("s") && !term.endsWith("ss") ? term.slice(0, -1) : term;
  const matches = options.filter(option => option.name.includes(singular));
  const missing = !loading && !error && !matches.length;
  const exact = option => option.name === term || option.name === singular;
  return <div className={grocery ? styles.catalog + " " + styles.groceryCatalog : styles.catalog}>
    {!grocery && <label htmlFor="catalog-search">Search the public catalog</label>}
    <DropDownSelect
      placeholder="Browse or type an item name"
      disabled={saving || !!error}
      inputValue={query}
      onChange={text => { setQuery(text); onSelect(""); }}
      onSelect={option => { setQuery(""); onSelect(option?.value || ""); }}
      options={term ? matches.sort((a, b) => Number(exact(b)) - Number(exact(a))) : options}
      formatOptionLabel={(option, { context }) => context === "value" ? option.label :
        <CatalogOption grocery={grocery} option={option} offer={listed.has(option.value)} />}
      noOptionsMessage={() => options.length ? "No matching public items." : "No public items available."}
      selectProps={{
        "aria-label": grocery ? "Search grocery items" : undefined,
        inputId: "catalog-search",
        instanceId: "catalog-search",
        value: options.find(option => option.value === value) || null,
        filterOption: null,
        menuIsOpen: missing ? false : undefined,
        isClearable: true,
        isLoading: loading,
        openMenuOnFocus: true,
        autoFocus,
        maxMenuHeight: 260,
        classNamePrefix: "catalog",
        styles: {},
        theme: theme => ({ ...theme, colors: { ...theme.colors, primary: "#186438", primary25: "#ecf7ef" } }),
      }}
    />
    {missing && renderMissing({ term, refresh: () => setRetry(n => n + 1) })}
    {error && <p role="alert" className={styles.error}>{error} <button type="button"
      onClick={() => setRetry(n => n + 1)}>Retry</button></p>}
  </div>;
}
