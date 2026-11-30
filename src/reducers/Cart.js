import { CART_ADD_ITEM, CART_DELETE_ITEM, CART_EMPTY, CART_REMOVE_ITEM, FETCH_CART } from "../constants/ActionTypes";

const initial = { cartItems: typeof window !== "undefined" ? JSON.parse(localStorage.getItem("cartItems") || "[]") : [] };
function sameLine(a, b) {
  if (a.lineId && b.lineId) return a.lineId === b.lineId;
  return a.itemId === b.itemId && (a.storeId || "") === (b.storeId || "");
}
export default function cart(state = initial, action) {
  const line = action.payload;
  switch (action.type) {
    case CART_ADD_ITEM: {
      const exists = state.cartItems.some(x => sameLine(x, line));
      return { ...state, cartItems: exists ? state.cartItems.map(x =>
        sameLine(x, line) ? { ...x, amount: Number(x.amount) + Number(line.amount) } : x) : [...state.cartItems, line] };
    }
    case CART_REMOVE_ITEM:
      return { ...state, cartItems: state.cartItems.flatMap(x => sameLine(x, line) ? (x.amount > 1 ? [{ ...x, amount: x.amount - 1 }] : []) : [x]) };
    case CART_DELETE_ITEM:
      return { ...state, cartItems: state.cartItems.filter(x => !sameLine(x, line)) };
    case FETCH_CART:
      return { ...state, cartItems: line.data };
    case CART_EMPTY:
      return { ...state, cartItems: [] };
    default:
      return state;
  }
}
