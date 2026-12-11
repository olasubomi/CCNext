import { toast } from "react-toastify";
import { CART_ADD_ITEM, CART_DELETE_ITEM, CART_EMPTY, CART_HAS_ITEM, CART_REMOVE_ITEM, CART_STATE, FETCH_CART } from "../constants/ActionTypes";
import axios from "../util/Api";

function signedIn() { return Boolean(localStorage.getItem("x-auth-token")); }
function signedInCustomer() {
  if (!signedIn()) return null;
  try { return JSON.parse(localStorage.getItem("user") || "{}")?._id || ""; }
  catch { return ""; }
}
function persist(getState) { localStorage.setItem("cartItems", JSON.stringify(getState().Cart.cartItems)); }
function storedLine(p) {
  return { name: p.itemName, image: p.item_image, price: p.item_price, itemId: p.itemId, userId: p.userId,
    storeName: p.store_name || p.storeName || "", currency: p.currency, amount: Number(p.quantity) || 1, storeId: p.storeId || "", itemType: p.item_type };
}
function cartPayload(p) {
  return { item: p.itemId, item_type: p.item_type, storeId: p.storeId, quantity: Number(p.quantity) || 1,
    item_price: p.item_price, item_Name: p.itemName, item_image: p.item_image };
}

async function readSavedCart() {
  const { data } = await axios.post("/cart/cart/");
  const rows = data?.data?.data;
  if (data?.data?.message === "Cart is empty") return [];
  if (!Array.isArray(rows)) throw new Error("Invalid saved cart response");
  return rows.filter(Boolean).map(line => {
    const store = Array.isArray(line.store) ? (line.store.length === 1 ? line.store[0] : null) : line.store;
    return { name: line.item_Name, image: line.item_image, price: line.item_price, itemId: line.item, lineId: line._id,
      storeName: store?.store_name || "", storeId: store?._id || "", amount: line.quantity_of_item, itemType: line.item_type };
  });
}

function lineQuantities(lines) {
  const quantities = new Map();
  for (const line of lines) {
    const key = `${line.itemId}/${line.storeId || ""}`;
    quantities.set(key, (quantities.get(key) || 0) + Number(line.amount));
  }
  return quantities;
}

function saveCartLines(dispatch, lines) {
  localStorage.setItem("cartItems", JSON.stringify(lines));
  dispatch({ type: FETCH_CART, payload: { data: lines } });
}

let lastAdd = Promise.resolve();
let addVersion = 0;

function addCartProducts(products, batch) {
  return async (dispatch, getState) => {
    if (!products.length) return false;
    const customer = signedInCustomer();
    const online = customer !== null;
    const checkSession = () => {
      if (signedInCustomer() !== customer) throw new Error("Cart session changed");
    };
    addVersion += 1;
    const add = async () => {
      checkSession();
      const previous = online ? await readSavedCart() : getState().Cart.cartItems;
      const lines = products.map(storedLine);
      if (online) {
        const expected = lineQuantities([...previous, ...lines]);
        const added = lineQuantities(lines);
        checkSession();
        try {
          if (batch) await axios.post("/cart/addMultipleItemsToCart", { items: products.map(cartPayload) });
          else await axios.post("/cart/addtocart", cartPayload(products[0]));
        } catch (error) {
          try {
            checkSession();
            const persisted = await readSavedCart();
            checkSession();
            saveCartLines(dispatch, persisted);
          } catch { /* Keep the existing display if readback also fails. */ }
          throw error;
        }
        checkSession();
        const persisted = await readSavedCart();
        checkSession();
        saveCartLines(dispatch, persisted);
        const actual = lineQuantities(persisted);
        if ([...added.keys()].some(key => !(actual.get(key) >= expected.get(key)))) {
          throw new Error("Cart quantities did not persist");
        }
      } else {
        try {
          lines.forEach(line => dispatch({ type: CART_ADD_ITEM, payload: line }));
          persist(getState);
        } catch (error) {
          dispatch({ type: FETCH_CART, payload: { data: previous } });
          throw error;
        }
      }
      toast.success(batch ? "Items added successfully" : "Item added successfully");
      return true;
    };
    const result = lastAdd.then(add);
    lastAdd = result.catch(() => {});
    try {
      return await result;
    } catch {
      toast.error("Could not confirm the cart update. Review your cart before trying again.");
      return false;
    }
  };
}
export const addToCart = product => addCartProducts([product], false);
export const addMultipleItemsToCart = products => addCartProducts(products, true);
function changeCart(type, path, itemId, storeId, lineId) {
  return async (dispatch, getState) => {
    try {
      if (signedIn()) await axios.post("/cart/" + path, { item: lineId || itemId, storeId });
      dispatch({ type, payload: { itemId, storeId, lineId } });
      persist(getState);
    } catch { toast.error("Your cart could not be updated."); }
  };
}
export const removeFromCart = (id, store, line) => changeCart(CART_REMOVE_ITEM, "removefromcart/", id, store, line);
export const deleteFromCart = (id, store, line) => changeCart(CART_DELETE_ITEM, "deletefromcart/", id, store, line);
export const IsItemPresent = () => ({ type: CART_HAS_ITEM });
export const EmptyCart = () => async (dispatch, getState) => {
  try {
    if (signedIn()) await axios.post("/cart/deletecart/");
    dispatch({ type: CART_EMPTY }); persist(getState);
  } catch { toast.error("Your cart could not be cleared."); }
};
export const FetchCart = () => async dispatch => {
  if (!signedIn()) { dispatch({ type: CART_STATE }); return; }
  try {
    const customer = signedInCustomer();
    await lastAdd;
    if (signedInCustomer() !== customer) return;
    const version = addVersion;
    const lines = await readSavedCart();
    if (signedInCustomer() === customer && version === addVersion) saveCartLines(dispatch, lines);
  } catch { toast.error("Could not refresh your saved cart."); }
};
