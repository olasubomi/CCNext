import { toast } from "react-toastify";
import { CART_HAS_ITEM, FETCH_CART } from "../constants/ActionTypes";
import axios from "../util/Api";
import {
  addDraftCartLines, cacheCartLines, cachedCartLines, cartCustomer, cartDraftLines,
  cartLineKey, cartReviewRequired, claimGuestCart, isDraftCartLine, putCartDraftLines, setCartReviewRequired,
} from "../util/cartStorage";

function storedLine(product) {
  return {
    name: product.itemName, image: product.item_image, price: product.item_price, itemId: product.itemId,
    storeName: product.store_name || product.storeName || "", currency: product.currency,
    amount: Number(product.quantity) || 1, storeId: product.storeId || "", itemType: product.item_type,
  };
}

function cartPayload(product) {
  return {
    item: product.itemId, item_type: product.item_type, storeId: product.storeId, quantity: Number(product.quantity) || 1,
    item_price: product.item_price, item_Name: product.itemName, item_image: product.item_image,
  };
}

async function readSavedCart() {
  const { data } = await axios.post("/cart/cart/");
  const rows = data?.data?.data;
  if (data?.data?.message === "Cart is empty") return [];
  if (!Array.isArray(rows)) throw new Error("Invalid saved cart response");
  return rows.filter(Boolean).map(line => {
    const store = Array.isArray(line.store) ? (line.store.length === 1 ? line.store[0] : null) : line.store;
    return {
      name: line.item_Name, image: line.item_image, price: line.item_price, itemId: line.item, lineId: line._id,
      storeName: store?.store_name || "", storeId: store?._id || "", amount: line.quantity_of_item, itemType: line.item_type,
    };
  });
}

function lineQuantities(lines) {
  const quantities = new Map();
  for (const line of lines) {
    const key = cartLineKey(line);
    quantities.set(key, (quantities.get(key) || 0) + Number(line.amount));
  }
  return quantities;
}

function confirmedAdds(previous, persisted, requested) {
  const before = lineQuantities(previous);
  const after = lineQuantities(persisted);
  const remaining = new Map();
  const confirmed = [];
  let uncertain = false;
  requested.forEach((line, index) => {
    const key = cartLineKey(line);
    const available = remaining.has(key) ? remaining.get(key) : (after.get(key) || 0) - (before.get(key) || 0);
    if (available >= line.amount) {
      confirmed.push(index);
      remaining.set(key, available - line.amount);
    } else {
      if (available !== 0) uncertain = true;
      remaining.set(key, 0);
    }
  });
  return { confirmed, uncertain };
}

function showCart(dispatch, customer, saved) {
  const lines = [...saved, ...cartDraftLines(customer)];
  cacheCartLines(customer, lines);
  dispatch({ type: FETCH_CART, payload: { customer, data: lines } });
}

function cachedServerLines(customer) {
  return cachedCartLines(customer).filter(line => !isDraftCartLine(line.lineId));
}

function requireSameCustomer(customer) {
  if (cartCustomer() !== customer) throw new Error("Cart session changed");
}

let lastChange = Promise.resolve();
function queueChange(work) {
  const result = lastChange.then(() => {
    // Keep guest claims and saved-cart readback ordered across tabs where supported.
    return typeof navigator !== "undefined" && navigator.locks ? navigator.locks.request("chopchow-cart", work) : work();
  });
  lastChange = result.catch(() => {});
  return result;
}

const noAdds = { confirmed: [], uncertain: false };

function addCartProducts(products, batch) {
  return async dispatch => {
    if (!products.length) return noAdds;
    const customer = cartCustomer();
    if (batch && cartReviewRequired(customer)) return { confirmed: [], uncertain: true };
    let submitted = false;
    try {
      const added = await queueChange(async () => {
        requireSameCustomer(customer);
        if (batch && cartReviewRequired(customer)) return { confirmed: [], uncertain: true };
        const lines = products.map(storedLine);
        if (customer === null || (!batch && isDraftCartLine(products[0].lineId))) {
          putCartDraftLines(customer, addDraftCartLines(cartDraftLines(customer), lines));
          showCart(dispatch, customer, cachedServerLines(customer));
          return { confirmed: lines.map((_, index) => index), uncertain: false };
        }
        const previous = await readSavedCart();
        requireSameCustomer(customer);
        claimGuestCart(customer);
        let interrupted = false;
        submitted = true;
        try {
          if (batch) await axios.post("/cart/addMultipleItemsToCart", { items: products.map(cartPayload) });
          else await axios.post("/cart/addtocart", cartPayload(products[0]));
        } catch (error) {
          interrupted = !error.response;
        }
        requireSameCustomer(customer);
        const persisted = await readSavedCart();
        requireSameCustomer(customer);
        showCart(dispatch, customer, persisted);
        const result = confirmedAdds(previous, persisted, lines);
        const outcome = {
          ...result,
          uncertain: result.uncertain || (interrupted && result.confirmed.length < lines.length),
        };
        if (batch && outcome.uncertain) setCartReviewRequired(customer, true);
        return outcome;
      });
      if (added.confirmed.length === products.length) toast.success(batch ? "Items added successfully" : "Item added successfully");
      else if (added.uncertain) toast.error("The cart update could not be fully verified. Review your cart before adding more.");
      else if (added.confirmed.length) toast.info("Some offers were saved. Only the remaining offers are still selected.");
      else toast.error("Could not confirm the cart update. Review your cart before trying again.");
      return added;
    } catch {
      if (batch && submitted) setCartReviewRequired(customer, true);
      toast.error("Could not confirm the cart update. Review your cart before trying again.");
      return { confirmed: [], uncertain: submitted };
    }
  };
}

export const addToCart = product => addCartProducts([product], false);
export const addMultipleItemsToCart = products => addCartProducts(products, true);

function changeCart(path, itemId, storeId, lineId) {
  return async dispatch => {
    const customer = cartCustomer();
    try {
      await queueChange(async () => {
        requireSameCustomer(customer);
        if (customer === null || isDraftCartLine(lineId)) {
          const key = cartLineKey({ itemId, storeId });
          const remaining = cartDraftLines(customer).flatMap(line => {
            if (cartLineKey(line) !== key) return [line];
            return path === "removefromcart/" && line.amount > 1 ? [{ ...line, amount: line.amount - 1 }] : [];
          });
          putCartDraftLines(customer, remaining);
          showCart(dispatch, customer, cachedServerLines(customer));
        } else {
          await axios.post("/cart/" + path, { item: lineId || itemId, storeId });
          const saved = await readSavedCart();
          requireSameCustomer(customer);
          showCart(dispatch, customer, saved);
        }
      });
    } catch { toast.error("Your cart could not be updated."); }
  };
}

export const removeFromCart = (id, store, line) => changeCart("removefromcart/", id, store, line);
export const deleteFromCart = (id, store, line) => changeCart("deletefromcart/", id, store, line);
export const IsItemPresent = () => ({ type: CART_HAS_ITEM });

export const EmptyCart = () => async dispatch => {
  const customer = cartCustomer();
  try {
    await queueChange(async () => {
      requireSameCustomer(customer);
      if (customer !== null) {
        await axios.post("/cart/deletecart/");
        if ((await readSavedCart()).length) throw new Error("The saved cart was not cleared");
        requireSameCustomer(customer);
      }
      putCartDraftLines(customer, []);
      showCart(dispatch, customer, []);
    });
  } catch { toast.error("Your cart could not be cleared."); }
};

export const FetchCart = ({ review = false } = {}) => async dispatch => {
  const customer = cartCustomer();
  try {
    await queueChange(async () => {
      requireSameCustomer(customer);
      const saved = customer === null ? [] : await readSavedCart();
      requireSameCustomer(customer);
      claimGuestCart(customer);
      showCart(dispatch, customer, saved);
      if (review) setCartReviewRequired(customer, false);
    });
  } catch { toast.error("Could not refresh your saved cart."); }
};
