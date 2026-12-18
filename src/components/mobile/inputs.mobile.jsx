import styles from "../grocery/grocery.module.css";
import { DropDownSelect } from "../select/select";

export const MobileInputs = ({
  grocerySearch,
  selectionReset,
  setItemsToAdd,
  addItemToGrocery,
  itemsToAdd,
  measurements,
  savingItem,
}) => {
  return (
    <div className={styles.grid2}>
      {grocerySearch}
      <div className={styles.subgrid}>
        <input
          placeholder="Quantity"
          value={itemsToAdd.quantity}
          disabled={savingItem}
          onChange={(e) =>
            setItemsToAdd({ ...itemsToAdd, quantity: e.target.value })
          }
          className={styles.inputbg}
        />
        <DropDownSelect
          key={selectionReset}
          onChange={() => {}}
          disabled={savingItem}
          onSelect={(option) =>
            setItemsToAdd({ ...itemsToAdd, measurement: option.value })
          }
          options={measurements}
          placeholder="Measurement"
        />
      </div>
      <button className={styles.btn2} onClick={addItemToGrocery} disabled={savingItem || !itemsToAdd.itemId}>
        Add New Item
      </button>
    </div>
  );
};
