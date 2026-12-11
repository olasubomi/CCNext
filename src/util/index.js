export function textCapitalized(text) {
  if (text) {
    return text.charAt(0).toUpperCase() + text.slice(1);
  } else return "";
}

export function isInvoledAtCart(cartList, id) {
  if (cartList.length) {
    for (let i = 0; i < cartList.length; i++) {
      if (cartList[i].id === id) return true;
    }
    return false;
  }
  return false;
}

export function getLocalGroceryList() {
  return JSON.parse(localStorage.getItem("grocery-list") || "[]");
}

export function getOneGroceryList(id) {
  const groceryList = getLocalGroceryList();
  const grocery = groceryList.find((grocery) => grocery?._id === id) || {};
  return grocery;
}

export function addItemToLocalGroceryList(
  id,
  item,
  quantity = null,
  measurement = null
) {
  const items = getLocalGroceryList();
  const list = items.find(entry => entry?._id === id);
  if (!list || !item?._id || list.groceryItems?.some(row => row?.item?._id === item._id)) return false;
  const updated = items.map(entry => entry === list ? {
    ...entry,
    groceryItems: [...(entry.groceryItems || []), { item, quantity, measurement }],
  } : entry);
  localStorage.setItem("grocery-list", JSON.stringify(updated));
  return true;
}

export function removeItemFromLocalGroceryList(listId, id) {
  let items = getLocalGroceryList();
  console.log(items, listId, id)
  items = items.map((element) => {
    if (element?._id === listId) {
      element?.groceryItems?.splice(
        element?.groceryItems?.findIndex((ele) => ele?.item?._id === id),
        1
      );
      return element;
    } else {
      return element;
    }
  });
  localStorage.setItem("grocery-list", JSON.stringify(items));
}
