import { useEffect, useState } from "react";
import { useDispatch } from "react-redux";
import { addMultipleItemsToCart } from "../../actions/Cart";
import api from "../../util/Api";
import { CHECKOUT_REGIONS } from "../../util/checkoutRegions";
import styles from "./grocery.module.css";

const offerPrice = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export const groceryRowId = row => row?._id || row?.item?._id;

export default function GroceryCartSelection({ rows, onAdded }) {
  const dispatch = useDispatch();
  const [region, setRegion] = useState("");
  const [choices, setChoices] = useState({});
  const [lookup, setLookup] = useState(null);
  const [retry, setRetry] = useState(0);
  const [adding, setAdding] = useState(false);
  const itemKey = JSON.stringify([...new Set(rows.map(row => row.item._id))].sort());
  const lookupKey = JSON.stringify([region, itemKey, retry]);
  const current = lookup?.key === lookupKey ? lookup : null;

  useEffect(() => {
    const items = JSON.parse(itemKey);
    if (!region || !items.length) return;
    const controller = new AbortController();
    api.post("/order/checkout/options", { items, region }, { signal: controller.signal })
      .then(({ data }) => {
        if (!Array.isArray(data)) throw new Error("Invalid offer response");
        setLookup({ key: lookupKey, offers: data });
      })
      .catch(() => {
        if (!controller.signal.aborted) setLookup({ key: lookupKey, error: true });
      });
    return () => controller.abort();
  }, [itemKey, region, lookupKey]);

  function offersFor(row) {
    return (current?.offers || []).filter(offer => offer.item === row.item._id);
  }

  const selected = rows.flatMap(row => {
    const id = groceryRowId(row);
    const offer = offersFor(row).find(candidate => candidate.store === choices[id]);
    const quantity = Number(row.quantity || 1);
    if (!offer || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 999) return [];
    return [{ id, product: {
      itemId: row.item._id,
      storeId: offer.store,
      store_name: offer.store_name,
      itemName: offer.item_name,
      item_type: row.item.item_type || "",
      item_image: row.item.itemImage0,
      currency: "$",
      item_price: offer.unit_price_cents / 100,
      quantity,
    } }];
  });

  async function addOffers() {
    if (adding || !selected.length) return;
    setAdding(true);
    try {
      const saved = await dispatch(addMultipleItemsToCart(selected.map(line => line.product)));
      if (saved) onAdded(selected.map(line => line.id));
    } finally {
      setAdding(false);
    }
  }

  return (
    <fieldset className={styles.groceryOffers} disabled={adding}>
      <legend>Choose suppliers</legend>
      <label>
        Fulfillment region
        <select value={region} onChange={event => {
          setRegion(event.target.value);
          setChoices({});
        }}>
          <option value="">Choose your region</option>
          {Object.entries(CHECKOUT_REGIONS).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
      </label>
      {region && !current && <p role="status">Checking supplier offers…</p>}
      {current?.error && <p role="alert">Could not load offers. <button type="button" onClick={() => setRetry(value => value + 1)}>Retry</button></p>}
      {current?.offers && rows.map(row => {
        const id = groceryRowId(row);
        const offers = offersFor(row);
        const quantity = Number(row.quantity || 1);
        if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 999) {
          return <p key={id}>{row.item.item_name} needs a whole quantity from 1 to 999.</p>;
        }
        if (!offers.length) return <p key={id}>{row.item.item_name} has no purchasable offer in this region.</p>;
        return (
          <label key={id}>
            {row.item.item_name} × {quantity}
            <select value={choices[id] || ""} onChange={event => setChoices({ ...choices, [id]: event.target.value })}>
              <option value="">Choose a supplier</option>
              {offers.map(offer => <option key={offer.store} value={offer.store}>
                {offer.store_name} · {offerPrice.format(offer.unit_price_cents / 100)} each
              </option>)}
            </select>
          </label>
        );
      })}
      <button type="button" className={styles.cartbtn1} disabled={!selected.length} onClick={addOffers}>
        {adding ? "Saving to cart…" : `Add ${selected.length || "selected"} ${selected.length === 1 ? "offer" : "offers"} to cart`}
      </button>
    </fieldset>
  );
}
