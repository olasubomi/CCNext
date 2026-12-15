import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import Head from "next/head";
import Link from "next/link";
import moment from "moment";
import api from "../../../src/util/Api";
import { storeRequestMessage } from "../../../src/util/storeManagement";
import Header from "../../../src/components/Header/Header";
import SideNav from "../../../src/components/Header/sidenav";
import Sidenav2 from "../../../src/components/Header/sidenav2";
import styles from "../../../src/components/dashboard/management.module.css";
import {
  container,
  col2,
  left,
  empty,
  center,
} from "../../../src/components/dashboard/dashboard.module.css";

const fallbackImage = "/assets/store_pics/no-image-store.png";

function StoreList({ userId }) {
  const [result, setResult] = useState({ loading: true });
  const [search, setSearch] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setResult({ loading: true });
    let id = userId;
    if (!id) {
      try {
        id = JSON.parse(localStorage.getItem("user") || "null")?._id;
      } catch {
        setResult({ signedOut: true });
        return;
      }
    }
    if (!id || !localStorage.getItem("x-auth-token")) {
      setResult({ signedOut: true });
      return;
    }
    api.get(`/stores/user/${encodeURIComponent(id)}`, { signal: controller.signal })
      .then(({ data }) => {
        if (!Array.isArray(data?.data)) throw new Error("Unexpected stores response");
        if (!controller.signal.aborted) setResult({ stores: data.data });
      })
      .catch(error => {
        if (!controller.signal.aborted) {
          setResult({
            error: storeRequestMessage(error, "Unable to load your stores. Try again."),
            signedOut: error.response?.status === 401,
          });
        }
      });
    return () => controller.abort();
  }, [retry, userId]);

  const query = search.trim().toLowerCase();
  const matching = result.stores?.filter(store => store.store_name?.toLowerCase().includes(query));

  return (
    <>
      <div className={styles.searchStores}>
        <input
          type="search"
          placeholder="Search for store"
          aria-label="Search for store"
          value={search}
          onChange={event => setSearch(event.target.value)}
        />
      </div>
      <section className={styles.choose_store} aria-labelledby="managed-stores-heading">
        <h3 id="managed-stores-heading">Stores</h3>
        {result.loading && <p role="status">Loading stores…</p>}
        {result.error && <p role="alert">{result.error}</p>}
        {result.signedOut && <Link href="/login">Sign in to manage stores</Link>}
        {result.error && !result.signedOut && <button onClick={() => setRetry(current => current + 1)}>Retry loading stores</button>}
        {result.stores?.length === 0 && <p>No storefronts available for profile management.</p>}
        {result.stores?.length > 0 && matching.length === 0 && <p>No stores match your search.</p>}
        {matching?.length > 0 && (
          <>
            <p>Choose a store to manage.</p>
            <div className={styles.allStores}>
              {matching.map(store => (
                <Link
                  key={store._id}
                  href={{ pathname: "/dashboard/management", query: { storeId: store._id } }}
                  className={styles.one_store}
                >
                  <img
                    src={store.background_picture || fallbackImage}
                    alt=""
                    onError={event => {
                      if (event.currentTarget.getAttribute("src") !== fallbackImage) {
                        event.currentTarget.src = fallbackImage;
                      }
                    }}
                  />
                  <p className={styles.storeName}>{store.store_name || "Unnamed store"}</p>
                  {store.createdAt && <p className={styles.createdAt}>Created on {moment(store.createdAt).format("Do MMM, YYYY")}</p>}
                </Link>
              ))}
            </div>
          </>
        )}
      </section>
    </>
  );
}

export default function ManageStores() {
  const userId = useSelector(state => state.Auth.authUser?._id);

  return (
    <div className={container + " " + col2}>
      <Head>
        <title>Chop Chow Management</title>
        <meta
          key="title"
          name="viewport"
          content="initial-scale=1.0, width=device-width"
        />
      </Head>
      <Header />
      <SideNav />
      <div className={left}>
        <Sidenav2 showBottom={false} />
      </div>
      <div className={empty}></div>
      <div className={center + " " + styles.storePage}>
        <div>
          <h2>Manage Stores</h2>
          <nav className={styles.storeActions} aria-label="Store operations">
            <Link className={styles.inventoryLink} href="/dashboard/manage-store/inventory">Purchasing inventory</Link>
            <Link className={styles.inventoryLink} href="/dashboard/orders/orders">Supplier orders</Link>
          </nav>
        </div>
        <StoreList key={userId || "current-session"} userId={userId} />
      </div>
    </div>
  );
}
