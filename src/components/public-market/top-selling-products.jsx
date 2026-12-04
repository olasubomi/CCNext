import { usePrefetchPagination } from "../../hooks/usePrefetchPagination";
import { useState, useEffect, useRef, useCallback } from "react";
import axios from "../../util/Api";
import styles from "./stores.module.css";
import { GoStarFill } from "react-icons/go";
import { useRouter } from "next/router";
import { toast } from "react-toastify";
import { ProductModal } from "../modal/individual-meal-product";
import { Element } from "react-scroll";
import { useDispatch } from "react-redux";
import { addToCart } from "../../actions";
import { canItemBeAddedToCart } from "../../util/canAddToCart";
import { convertCurrency } from "../../actions/utils";
import { BiSolidDownArrow } from "react-icons/bi";

export const TopSellingProducts = () => {
  const [visibleProducts, setVisibleProducts] = useState(5);
  const [openModal, setOpenModal] = useState(false);
  const [selectedItem, setSelectedItem] = useState({});
  const [selectGrocery, setSelectGrocery] = useState([]);
  const [openList, setOpenList] = useState(false);
  const [show, setShow] = useState(false);
  const router = useRouter();
  const [quantity, setQuantity] = useState(0);
  const [saleType, setSaleType] = useState("For sale");
  const ref = useRef(null);
  const [isOpen, setIsOpen] = useState(false);
  const dispatch = useDispatch();
  const [previousSaleType, setPreviousSaleType] = useState("");

  //items to add
  const [itemToAdd, setItemAdd] = useState({
    listName: "",
  });

  // const loadMore = () => {
  //   setVisibleProducts(visibleProducts + 5);
  // };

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

  // Generate a random integer between a specified range
  function getRandomInt(min, max) {
    min = Math.ceil(min);
    max = Math.floor(max);
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  // Example usage to generate an ID between 1 and 1000
  let randomId = getRandomInt(1, 1000);

  const addItemToCart = (item, qty) => {
    const user = JSON.parse(localStorage.getItem("user"));

    let canAddToCart = canItemBeAddedToCart(item);

    if (qty == 0) {
      toast.error("Pls add a quantity");
    } else {
      if (canAddToCart) {
        const payload = {
          userId: user && user._id ? user._id : "",
          storeId: "",
          store_name: "",
          itemId: item._id,
          quantity: qty,
          item_price: item.item_price,
          currency: "$",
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
        type: "Product",
        status: "Public",
        limit: 8,
        ...(filter === "Show all" ? {} : { item_price: filter === "For sale" ? 1 : 0 }),
      },
    });
    const { items, count } = response.data.data;
    return { items, hasMore: count > page * 8 };
  }, []);
  const { items: products, hasMore: hasMoreData, loading, error, sectionRef, loadMore, retry } =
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
    const targetId = hash ? hash.substring(1) : "product";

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
    <div ref={sectionRef} className={styles.mealContainer1}>
      <div className={styles.topcontainer1}>
        <Element
          name="product"
          style={{ fontSize: "2rem", marginBottom: "1rem" }}
        >
          Top Selling Products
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
                  type="radio"
                  name="for_sale_product"
                  onChange={() => handleAdd("For sale")}
                  id="for_sale_product"
                />
                <label htmlFor="for_sale_product">For sale</label>
              </div>
              <div className={styles.flexer} style={{ paddingTop: "15px" }}>
                <input
                  checked={saleType.includes("Not for sale")}
                  id="for_not_sale_product"
                  type="radio"
                  name="for_not_sale_product"
                  onChange={() => handleAdd("Not for sale")}
                />
                <label htmlFor="for_not_sale_product">Not for sale</label>
              </div>
              <div className={styles.flexer} style={{ paddingTop: "15px" }}>
                <input
                  id="for_show_all_sale_product"
                  onChange={() => handleAdd("Show all")}
                  type="radio"
                  name="for_show_all_sale_product"
                  checked={saleType.includes("Show all")}
                />
                <label htmlFor="for_show_all_sale_product">Show all</label>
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
      <div className={styles.stores3}>
        {loading && !products.length && Array.from({ length: 4 }, (_, index) => (
          <div key={`loading-${index}`} className={styles.loadingCard} aria-hidden="true" />
        ))}
        {products?.map((product, idx) => {
          return (
            <div
              className={styles.card1}
              key={idx}
              onClick={() => {
                setSelectedItem(product);
                setOpenModal(true);
              }}
            >
              <div className={styles.box}>
                <img
                  loading="lazy"
                  src={
                    product?.itemImage0
                      ? product?.itemImage0
                      : "/assets/store_pics/no-image-product.png"
                  }
                  className={`${styles.storeImg2} ${styles.containImage}`}
                  alt={product.item_name || "product"}
                  onError={(event) => {
                    const image = event.currentTarget;
                    const fallback = "/assets/store_pics/no-image-product.png";
                    if (!image.src.endsWith(fallback)) {
                      image.classList.add(styles.containImage);
                      image.src = fallback;
                    }
                  }}
                />
                <div className={styles.flex}>
                  <p className={styles.name2}>{product.item_name}</p>
                  <p>
                    {
                      product?.inventories?.[0]?.meal_price?.find(
                        (ele) => ele.price === product.item_price
                      )?.currency || '$'
                    }{product.item_price ? product.item_price : 0}
                  </p>
                </div>
                <p className={styles.storeName}>Chop Chow Official Store</p>
                <div className={styles.flex}>
                  <div>
                    {Array(5)
                      .fill("_")
                      .map((_, idx) => (
                        <GoStarFill
                          key={idx + _}
                          color={
                            product.average_rating > idx
                              ? "#04D505"
                              : "rgba(0,0,0,0.5)"
                          }
                          style={{ marginLeft: ".2rem" }}
                        />
                      ))}
                  </div>
                  <p className={styles.prep}> 23 mins </p>
                </div>
              </div>
            </div>
          );
        })}
        <ProductModal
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
          setShow={setShow}
          quantity={quantity}
          setQuantity={setQuantity}
          addToCart={addItemToCart}
        />
      </div>
      {loading && !products.length && <p role="status">Loading products…</p>}
      {error && <p role="alert">{error} <button type="button" onClick={retry}>Retry</button></p>}
      {hasMoreData && !error && (
        <button type="button" className={styles.view} disabled={loading} onClick={loadMore}>
          {loading ? "Loading…" : "View More"}
        </button>
      )}
      <div className={styles.border} />
    </div>
  );
};
