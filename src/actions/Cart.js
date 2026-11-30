import { toast } from "react-toastify";
import { CART_ADD_ITEM, CART_DELETE_ITEM, CART_EMPTY, CART_HAS_ITEM, CART_REMOVE_ITEM, CART_STATE, FETCH_CART } from "../constants/ActionTypes";
import axios from "../util/Api";

function signedIn() { return Boolean(localStorage.getItem("x-auth-token")); }
function persist(getState) { localStorage.setItem("cartItems", JSON.stringify(getState().Cart.cartItems)); }
function storedLine(p) {
  return { name: p.itemName, image: p.item_image, price: p.item_price, itemId: p.itemId, userId: p.userId,
    storeName: p.store_name || p.storeName || "", currency: p.currency, amount: Number(p.quantity) || 1, storeId: p.storeId || "", itemType: p.item_type };
}
function cartPayload(p) {
  return { item: p.itemId, item_type: p.item_type, storeId: p.storeId, quantity: Number(p.quantity) || 1,
    item_price: p.item_price, item_Name: p.itemName, item_image: p.item_image };
}
export const addToCart = product => async (dispatch, getState) => {
  try {
    if (signedIn()) await axios.post("/cart/addtocart", cartPayload(product));
    dispatch({ type: CART_ADD_ITEM, payload: storedLine(product) });
    persist(getState); toast.success("Item added successfully");
  } catch { toast.error("Could not add the item. Try again."); }
};
export const addMultipleItemsToCart = products => async (dispatch, getState) => {
  try {
    if (signedIn()) await axios.post("/cart/addMultipleItemsToCart", { items: products.map(cartPayload) });
    products.forEach(p => dispatch({ type: CART_ADD_ITEM, payload: storedLine(p) }));
    persist(getState); toast.success("Items added successfully");
  } catch { toast.error("Could not add all items. Refresh your basket and try again."); }
};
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
export const FetchCart = () => async (dispatch, getState) => {
  if (!signedIn()) { dispatch({ type: CART_STATE }); return; }
  try {
    const { data } = await axios.post("/cart/cart/");
    const rows = data?.data?.data;
    if (Array.isArray(rows)) {
      const lines = rows.filter(Boolean).map(line => {
        const store = Array.isArray(line.store) ? (line.store.length === 1 ? line.store[0] : null) : line.store;
        return { name: line.item_Name, image: line.item_image, price: line.item_price, itemId: line.item, lineId: line._id,
          storeName: store?.store_name || "", storeId: store?._id || "", amount: line.quantity_of_item, itemType: line.item_type };
      });
      dispatch({ type: FETCH_CART, payload: { data: lines } }); persist(getState);
    }
  } catch { toast.error("Could not refresh your saved cart."); }
};
