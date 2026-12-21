import { useEffect, useState } from "react";
import { useDispatch } from "react-redux";
import Link from "next/link";
import { addMultipleItemsToCart, addToCart } from "../../actions/Cart";
import api from "../../util/Api";
import { cartReviewRequired } from "../../util/cartStorage";
import styles from "./grocery.module.css";

const offerPrice = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export const groceryRowId = row => row?._id || row?.item?._id;

function regionLabel(region) {
  const words = region.split("_");
  const state = words.length > 1 && /^[A-Z]{2}$/.test(words.at(-1)) ? words.pop() : "";
  const name = words.map(word => word[0] + word.slice(1).toLowerCase()).join(" ");
  return state ? `${name}, ${state}` : name;
}

function quantityFor(row) {
  return row.quantity == null || row.quantity === "" ? 1 : Number(row.quantity);
}

export default function GroceryCartSelection({ rows, onAdded, single = false, onSaving }) {
  const dispatch = useDispatch();
  const [choices, setChoices] = useState({});
  const [lookup, setLookup] = useState(null);
  const [retry, setRetry] = useState(0);
  const [adding, setAdding] = useState(false);
  const [reviewRequired, setReviewRequired] = useState(false);
  const itemKey = JSON.stringify([...new Set(rows.map(row => row.item._id))].sort());
  const lookupKey = JSON.stringify([itemKey, retry]);
  const current = lookup?.key === lookupKey ? lookup : null;

  useEffect(() => { setReviewRequired(cartReviewRequired()); }, []);

  useEffect(() => {
    const items = JSON.parse(itemKey);
    if (!items.length) return;
    const controller = new AbortController();
    api.post("/order/checkout/options", { items }, { signal: controller.signal })
      .then(({ data }) => {
        if (!Array.isArray(data)) throw new Error("Invalid offer response");
        const eligible = data.filter(offer => typeof offer?.region === "string" && offer.region.length <= 64 && /^[A-Z0-9]+(?:_[A-Z0-9]+)*$/.test(offer.region) &&
          (offer.pickup_enabled === true || offer.delivery_enabled === true || offer.shipping_enabled === true));
        setLookup({ key: lookupKey, offers: eligible });
      })
      .catch(() => {
        if (!controller.signal.aborted) setLookup({ key: lookupKey, error: true });
      });
    return () => controller.abort();
  }, [itemKey, lookupKey]);

  function offersFor(row) {
    return (current?.offers || []).filter(offer => offer.item === row.item._id);
  }

  const selected = rows.flatMap(row => {
    const id = groceryRowId(row);
    const offer = offersFor(row).find(candidate => candidate.store === choices[id]);
    const quantity = quantityFor(row);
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
    if (adding || reviewRequired || !selected.length) return;
    setAdding(true);
    onSaving?.(true);
    try {
      const result = await dispatch(single ? addToCart(selected[0].product) : addMultipleItemsToCart(selected.map(line => line.product)));
      if (result.confirmed.length) onAdded(result.confirmed.map(index => selected[index].id));
      if (result.uncertain) setReviewRequired(true);
    } finally {
      setAdding(false);
      onSaving?.(false);
    }
  }

  return (
    <fieldset className={styles.groceryOffers} disabled={adding}>
      <legend>{single ? "Choose a supplier" : "Choose suppliers"}</legend>
      {!current && <p role="status">Checking supplier offers…</p>}
      {current?.error && <p role="alert">Could not load offers. <button type="button" onClick={() => setRetry(value => value + 1)}>Retry</button></p>}
      {current?.offers && rows.map(row => {
        const id = groceryRowId(row);
        const offers = offersFor(row);
        const quantity = quantityFor(row);
        if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 999) {
          return <p key={id}>{row.item.item_name} needs a whole quantity from 1 to 999.</p>;
        }
        if (!offers.length) return <p key={id}>{row.item.item_name} has no purchasable offer.</p>;
        return (
          <label key={id}>
            {row.item.item_name} × {quantity}
            <select value={choices[id] || ""} onChange={event => setChoices({ ...choices, [id]: event.target.value })}>
              <option value="">Choose a supplier</option>
              {offers.map(offer => <option key={offer.store} value={offer.store}>
                {offer.store_name} · {regionLabel(offer.region)} · {offerPrice.format(offer.unit_price_cents / 100)} each
                {offer.shipping_enabled && !offer.pickup_enabled && !offer.delivery_enabled ? " · Shipping only" : ""}
              </option>)}
            </select>
          </label>
        );
      })}
      {reviewRequired && <p role="alert">Some additions could not be verified. <Link href="/cart">Review your cart</Link> before adding more.</p>}
      <button type="button" className={styles.cartbtn1} disabled={!selected.length || reviewRequired} onClick={addOffers}>
        {adding ? "Saving to cart…" : single ? "Add to cart" : `Add ${selected.length || "selected"} ${selected.length === 1 ? "offer" : "offers"} to cart`}
      </button>
    </fieldset>
  );
}
