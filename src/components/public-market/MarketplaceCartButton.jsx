import { useRef, useState } from "react";
import GroceryCartSelection from "../grocery/GroceryCartSelection";
import styles from "./marketplaceCart.module.css";

export default function MarketplaceCartButton({ item, quantity, className, onAdded }) {
  const dialog = useRef(null);
  const [count, setCount] = useState(null);
  const [saving, setSaving] = useState(false);

  function open() {
    setCount(Number(quantity) > 0 ? quantity : 1);
    dialog.current.showModal();
  }

  function finish() {
    dialog.current.close();
    onAdded?.();
  }

  return <>
    <button type="button" className={className} disabled={!item?._id} onClick={open}>Add to Cart</button>
    <dialog ref={dialog} className={styles.panel} aria-label="Choose a store"
      onCancel={event => { if (saving) event.preventDefault(); }}
      onClose={() => setCount(null)}>
      <header>
        <h2>{item?.item_name}</h2>
        <button type="button" disabled={saving} onClick={() => dialog.current.close()}>Close</button>
      </header>
      <label className={styles.quantity}>Quantity
        <input type="number" min="1" max="999" step="1" value={count ?? ""}
          disabled={saving} onChange={event => setCount(event.target.value)} />
      </label>
      {count !== null && <GroceryCartSelection key={item._id} single rows={[{ item, quantity: Number(count) }]}
        onSaving={setSaving} onAdded={finish} />}
    </dialog>
  </>;
}
