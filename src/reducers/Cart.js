import { CART_ADD_ITEM, CART_DELETE_ITEM, CART_EMPTY, CART_REMOVE_ITEM, FETCH_CART, SIGNOUT_USER_SUCCESS, USER_DATA } from "../constants/ActionTypes";
import { cachedCartLines, cartCustomer, cartDraftLines } from "../util/cartStorage";

function currentCart() {
  const customer = cartCustomer();
  return { customer, cartItems: cachedCartLines(customer) };
}
const initial = currentCart();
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
      return { customer: line.customer, cartItems: line.data };
    case USER_DATA: {
      const customer = cartCustomer();
      if (state.customer === customer) return state;
      const guest = state.customer === null && customer !== null ? cartDraftLines(null) : [];
      return { customer, cartItems: guest.length ? guest : cachedCartLines(customer) };
    }
    case "persist/REHYDRATE":
    case SIGNOUT_USER_SUCCESS:
      return currentCart();
    case CART_EMPTY:
      return { ...state, cartItems: [] };
    default:
      return state;
  }
}
