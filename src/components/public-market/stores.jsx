import { useState, useEffect, useRef, useCallback } from "react";
import axios from "../../util/Api";
import styles from "./stores.module.css";
import { MealDropDown } from "./dropdown";
import Image from "next/image";
import { Element } from "react-scroll";
import baseAxios from "axios";
import { BiSolidDownArrow } from "react-icons/bi";

export const Stores = () => {
  const [stores, setStores] = useState([]);
  const [visibleCount, setVisibleCount] = useState(10);
  const [appliedFilter, setAppliedFilter] = useState("My Location");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const countryRef = useRef(null);
  const [isShow, setIsShow] = useState(false);
  const [selected, setSelected] = useState(null);
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef(null);
  const [saleType, setSaleType] = useState("My Location");
  const [storeInfo, setStoreInfo] = useState({
    id: 0,
    name: "",
    image: "",
    description: "",
    address: "",
    rating: 0,
  });
  const [selectedStore, setSelectedStore] = useState({
    items: [],
    supplier: {},
  });
  const fetchOneStore = async (Id) => {
    try {
      const response = await axios.get(`/inventory/get-store-inventory/${Id}`);
      setSelectedStore(response.data.data);
      console.log(response.data.data, "response.data.data");
      setIsShow(true);
    } catch (error) {
      console.error("Error fetching store inventory:", error);
    }
  };

  // The current inventory endpoint returns every matching supplier, not pages.
  // Reveal the already-fetched results locally until server pagination is available.
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setStores([]);
    setVisibleCount(10);
    setIsShow(false);
    const load = async () => {
      try {
        const params = {};
        if (appliedFilter === "My Location") {
          if (!countryRef.current) {
            const res = await baseAxios.get("https://ipapi.co/json/");
            countryRef.current = res.data?.country_name;
          }
          params.country = countryRef.current;
        }
        if (!active) return;
        const response = await axios.get("/inventory/get-all-inentories/1", { params });
        const items = response.data.data.inventory;
        if (!Array.isArray(items)) throw new Error("Invalid store response");
        if (active) setStores(items);
      } catch {
        if (active) setError("Unable to load stores. Please retry.");
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [appliedFilter, attempt]);

  useEffect(() => {
    const hash = window.location.hash;
    const targetId = hash ? hash.substring(1) : "store";

    const element = document.getElementById(targetId);
    if (element) {
      element.scrollIntoView({ behavior: "smooth" });
    }
  }, []);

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
  const handleAdd = (type) => {
    setSaleType(type);
  };

  return (
    <div className={styles.storeContainer1}>
      <div className={styles.topcontainer1}>
        <Element id="store" style={{ fontSize: "2rem", marginBottom: "1rem" }}>
          Stores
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
                  checked={saleType.includes("My Location")}
                  type="radio"
                  name="sale"
                  onChange={() => handleAdd("My Location")}
                  id="My_Location"
                />
                <label htmlFor="My_Location">My Location</label>
              </div>
              <div className={styles.flexer} style={{ paddingTop: "15px" }}>
                <input
                  type="radio"
                  name="sale"
                  onChange={() => handleAdd("Show all")}
                  checked={saleType.includes("Show all")}
                  id="Show_all"
                />
                <label htmlFor="Show_all">Show all</label>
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
      <div className={styles.stores}>
        {loading && !stores.length && Array.from({ length: 4 }, (_, index) => (
          <div key={`loading-${index}`} className={styles.loadingCard} aria-hidden="true" />
        ))}
        {stores.slice(0, visibleCount).map((store, id) => (
          <div key={id} style={{ display: "flex", flexDirection: "column" }}>
            <div className={`${styles.cardWrapper}`}>
              <div
                className={styles.card}
                onClick={() => {
                  fetchOneStore(store._id);
                  setSelected(id);
                  setStoreInfo({
                    id: store._id,
                    name: store?.store_name,
                    image: store?.profile_picture,
                    description: store?.description,
                    address: `${store?.supplier_address?.address}, ${store?.supplier_address?.city} - ${store?.supplier_address?.country}`,
                    rating: store?.average_rating,
                  });
                }}
              >
                <Image
                  src={
                    store?.profile_picture ||
                    "/assets/store_pics/no-image-store.png"
                  }
                  className={styles.storeImg}
                  width={200}
                  height={200}
                  objectFit="cover"
                  objectPosition="center"
                />
                <p className={styles.name}>{store?.store_name}</p>
                <p className={styles.storeName} style={{ marginTop: ".4rem" }}>
                  {store?.supplier_address
                    ? `${store?.supplier_address?.city} - ${store?.supplier_address?.country}`
                    : ""}
                </p>
              </div>
            </div>
            {isShow && selected === id && (
              <MealDropDown
                isShow={isShow}
                storeInfo={storeInfo}
                setIsShow={setIsShow}
                selectedStore={selectedStore}
                id={storeInfo?.id}
                name={storeInfo?.name}
              />
            )}
          </div>
        ))}
      </div>

      {loading && <p role="status">Loading stores…</p>}
      {error && <p role="alert">{error} <button type="button" onClick={() => setAttempt((value) => value + 1)}>Retry</button></p>}
      {!loading && stores.length > visibleCount && (
        <button type="button" className={styles.view} onClick={() => setVisibleCount((value) => value + 10)}>View More</button>
      )}
      <div className={styles.border} />
    </div>
  );
};
