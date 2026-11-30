import { usePrefetchPagination } from "../../hooks/usePrefetchPagination";
import { useState, useEffect, useRef, useCallback } from "react";
import axios from "../../util/Api";
import styles from "./stores.module.css";
import { GoStarFill } from "react-icons/go";
import { useRouter } from "next/router";
import { Element } from "react-scroll";
import "react-responsive-carousel/lib/styles/carousel.min.css";
import { toast } from "react-toastify";
import { UtensilModal } from "../modal/individual-meal-product";
import { addToCart } from "../../actions";
import { useDispatch } from "react-redux";
import { canItemBeAddedToCart } from "../../util/canAddToCart";
import { convertCurrency } from "../../actions/utils";
import { BiSolidDownArrow } from "react-icons/bi";

export const SuggestedUtensils = () => {
  const [selectedItem, setSelectedItem] = useState({});
  const [selectGrocery, setSelectGrocery] = useState([]);
  const [openModal, setOpenModal] = useState(false);
  const [show, setShow] = useState(false);
  const [openList, setOpenList] = useState(false);
  const [quantity, setQuantity] = useState(0);
  const [quantities, setQuantities] = useState({});
  const [saleType, setSaleType] = useState("For sale");
  const ref = useRef(null);
  const [isOpen, setIsOpen] = useState(false);
  const handleQuantityChange = (id, value) => {
    setQuantities((prev) => ({
      ...prev,
      [id]: value,
    }));
  };

  const dispatch = useDispatch();

  const router = useRouter();
  const [itemToAdd, setItemAdd] = useState({
    listName: "",
  });

  const addItemToGrocery = async (listName) => {
    const user = JSON.parse(localStorage.getItem("user"));
    const payload = {
      userId: user._id,
      groceryList: {
        listName: itemToAdd.listName || listName,
        groceryItems: {
          itemId: selectedItem._id,
          quantity: quantity.toString(),
        },
      },
    };

    try {
      const response = await axios(`/groceries`, {
        method: "post",
        data: payload,
      });
      toast.success("Item added successfully");
      setOpenList(false);
      setShow(false);
    } catch (error) {
      console.log(error);
    }
  };

  const addItemToCart = (item, qty) => {
    const user = JSON.parse(localStorage.getItem("user"));
    let canAddToCart = canItemBeAddedToCart(item);

    if (qty == 0) {
      toast.error("Add a quantity");
    } else {
      if (canAddToCart) {
        const payload = {
          userId: user && user._id ? user._id : "",
          storeId: "",
          store_name: "",
          itemId: item._id,
          quantity: qty,
          item_price: item.item_price,
          currency: "",
          item_image: item.itemImage0,
          itemName: item.item_name,
          item_type: item.item_type ? item.item_type : "Product",
        };
        try {
          dispatch(addToCart(payload));
          setOpenList(false);
          setShow(false);
          setOpenModal(false);
        } catch (error) {
          console.log(error);
        }
      }
    }
  };
  const [details, setDetails] = useState({
    listName: "",
    description: "",
    id: "",
    status: "",
  });
  const [appliedFilter, setAppliedFilter] = useState("For sale");
  const fetchPage = useCallback(async (page, filter) => {
    const response = await axios.get(`/items/${page}`, {
      params: {
        type: "Utensil",
        status: "Public",
        limit: 8,
        ...(filter === "Show all" ? {} : { item_price: filter === "For sale" ? 1 : 0 }),
      },
    });
    const { items, count } = response.data.data;
    return { items, hasMore: count > page * 8 };
  }, []);
  const { items: meals, hasMore: hasMoreData, loading, error, sectionRef, loadMore, retry } =
    usePrefetchPagination(fetchPage, appliedFilter);

  const fetchGroceryList = async () => {
    try {
      const response = await axios(`/groceries/list`, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
        },
      });
      setSelectGrocery(Array.isArray(response.data.data.data) ? response.data.data.data : []);
    } catch (error) { }
  };
  useEffect(() => {
    if (openList) fetchGroceryList();
  }, [openList]);

  useEffect(() => {
    // Get the hash value from the URL
    const hash = window.location.hash;

    // Use the hash value as the target ID for scrolling
    const targetId = hash ? hash.substring(1) : "utensils";

    // Scroll to the target section
    if (targetId) {
      const element = document.getElementById(targetId);
      if (element) {
        element.scrollIntoView({ behavior: "smooth" });
      }
    }
  }, []);

  const handleAdd = (type) => {
    setSaleType(type);
  };

  useEffect(() => {
    document.addEventListener(
      "click",
      (e) => {
        if (ref.current && !ref.current.contains(e.target)) {
          setIsOpen(false);
        }
      },
      true
    );
  }, []);

  return (
    <div ref={sectionRef} className={styles.mealContainer}>
      <div className={styles.topcontainer1}>
        <Element
          name="utensils"
          id="utensils"
          style={{ fontSize: "2rem", marginBottom: "1rem" }}
        >
          Suggested Utensils for you
        </Element>
        <div className={styles.filter}>
          <div
            style={{
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
              gap: "10px",
              cursor: "pointer",
            }}
            onClick={() => setIsOpen(true)}
          >
            <p>Filter by: {saleType.toString()}</p>
            <BiSolidDownArrow color="rgba(109, 109, 109, 0.5)" size={15} />
          </div>
          {isOpen && (
            <div ref={ref} className={styles.saleType}>
              <div className={styles.flexer}>
                <input
                  checked={saleType === "For sale"}
                  onChange={() => handleAdd("For sale")}
                  id="for_sale"
                  name="sale"
                  type="radio"
                />
                <label htmlFor="for_sale">For sale</label>
              </div>
              <div className={styles.flexer} style={{ paddingTop: "15px" }}>
                <input
                  onChange={() => handleAdd("Not for sale")}
                  checked={saleType.includes("Not for sale")}
                  id="not_for_sale"
                  name="sale"
                  type="radio"
                />
                <label htmlFor="not_for_sale">Not for sale</label>
              </div>
              <div className={styles.flexer} style={{ paddingTop: "15px" }}>
                <input
                  onChange={() => {
                    handleAdd("Show all");
                  }}
                  id="show_all"
                  name="sale"
                  type="radio"
                />
                <label htmlFor="show_all">Show all</label>
              </div>
              <button
                onClick={() => {
                  setAppliedFilter(saleType);
                  setIsOpen(false);
                }}
                className={styles.saleBtn}
              >
                Apply filter
              </button>
            </div>
          )}
        </div>
      </div>
      <div className={styles.stores2}>
        {loading && !meals.length && Array.from({ length: 4 }, (_, index) => (
          <div key={`loading-${index}`} className={styles.loadingCard} aria-hidden="true" />
        ))}
        {meals.map((utensil, idx) => {
          return (
            <div
              className={styles.card1}
              key={idx}
              onClick={() => {
                setSelectedItem(utensil);
                setOpenModal(true);
              }}
            >
              {
                <div className={styles.box}>
                  <img
                    loading="lazy"
                  src={
                      utensil?.itemImage0
                        ? utensil?.itemImage0
                        : "/assets/store_pics/no-image-utensil.png"
                    }
                    className={`${styles.storeImg1} ${styles.containImage}`}
                  alt={utensil.item_name || "utensil"}
                  onError={(event) => {
                    const image = event.currentTarget;
                    const fallback = "/assets/store_pics/no-image-utensil.png";
                    if (!image.src.endsWith(fallback)) {
                      image.classList.add(styles.containImage);
                      image.src = fallback;
                    }
                  }}
                  />
                  <div className={styles.flex}>
                    <p className={styles.name2}>{utensil.item_name}</p>
                    <p>
                      {
                        utensil?.inventories?.[0]?.meal_price?.find(
                          (ele) => ele.price === utensil.item_price
                        )?.currency || '$'
                      }{utensil.item_price ? utensil.item_price : 0}
                    </p>
                  </div>
                  <p className={styles.storeName}>Chop Chow Official Store</p>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "flex-start",
                      marginTop: ".7rem",
                      alignItems: "flex-start",
                    }}
                  >
                    <div>
                      {Array(5)
                        .fill("_")
                        .map((_, idx) => (
                          <GoStarFill
                            key={idx + _}
                            color={
                              utensil.average_rating > idx
                                ? "#04D505"
                                : "rgba(0,0,0,0.5)"
                            }
                            style={{ marginLeft: ".2rem" }}
                          />
                        ))}
                    </div>
                  </div>
                </div>
              }
            </div>
          );
        })}
        <UtensilModal
          openList={openList}
          openModal={openModal}
          selectGrocery={selectGrocery}
          selectedItem={selectedItem}
          setOpenList={setOpenList}
          setOpenModal={setOpenModal}
          show={show}
          details={details}
          setDetails={setDetails}
          addItemToGrocery={addItemToGrocery}
          setItemAdd={setItemAdd}
          setQuantity={(qty) => {
            handleQuantityChange(selectedItem._id, qty);
          }}
          quantity={quantities[selectedItem?._id] || 0}
          setShow={setShow}
          addToCart={addItemToCart}
        />
      </div>
      {loading && !meals.length && <p role="status">Loading utensils…</p>}
      {error && <p role="alert">{error} <button type="button" onClick={retry}>Retry</button></p>}
      {hasMoreData && !error && (
        <button type="button" className={styles.view} disabled={loading} onClick={loadMore}>
          {loading ? "Loading…" : "View More"}
        </button>
      )}
    </div>
  );
};
