"use client";
import axios from "../../../src/util/Api";
import { useState, useEffect } from "react";
import { useRouter } from "next/router";
import Head from "next/head";
import Link from "next/link";
import styles from "../../../src/components/dashboard/management.module.css";
import Sidenav2 from "../../../src/components/Header/sidenav2";
import Header from "../../../src/components/Header/Header";
import SideNav from "../../../src/components/Header/sidenav";
import {
  container,
  col2,
  left,
  empty,
  center,
} from "../../../src/components/dashboard/dashboard.module.css";
import moment from "moment";

const ManageStores = () => {
  const [allStores, setAllStores] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const router = useRouter();
  const fetchOneUserStore = async () => {
    try {
      const user = JSON.parse(localStorage.getItem("user"))?._id;
      const response = await axios(`/stores/user/${user}`, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
        },
      });
      console.log(response.data.data, "one store");
      setAllStores(Array.isArray(response.data.data) ? response.data.data : []);
    } catch (error) {
      setError("Unable to load your stores. Please sign in again or retry.");
    } finally { setLoading(false); }
  };
  useEffect(() => {
    fetchOneUserStore();
  }, []);
  console.log(allStores, 'ALL')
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
      <div className={center}>
        <div>
          <h2>Manage Stores</h2>
          <Link className={styles.inventoryLink} href="/dashboard/manage-store/inventory">Purchasing inventory</Link>
        </div>
        <div className={styles.searchStores}>
          <input type="search" name="search" placeholder="Search for store" aria-label="Search for store" value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <h5 className={styles.title}>Stores</h5>
        <div className={styles.choose_store}>
          <p>Choose a Store to manage</p>
          <div className={styles.allStores}>
            {loading && <p>Loading stores…</p>}
            {error && <p role="alert">{error}</p>}
            {!loading && !error && !allStores.length && <p>No stores assigned to your account.</p>}
            {allStores.filter(elem => (elem.store_name || "").toLowerCase().includes(search.trim().toLowerCase())).map((elem) => (
              <div
                key={elem._id}
                className={styles.one_store}
                onClick={() =>
                  router.push(`/dashboard/management?storeId=${elem._id}`)
                }
              >
                <img
                  alt={elem.store_name || "Store"}
                  onError={event => { const image = event.currentTarget; if (!image.dataset.fallback) { image.dataset.fallback = "true"; image.src = "/assets/store_pics/no-image-store.png"; } }}
                  src={
                    elem.background_picture
                      ? elem.background_picture
                      : "/assets/store_pics/no-image-store.png"
                  }
                />
                <p className={styles.storeName}>{elem?.store_name}</p>
                <p className={styles.createdAt}>
                  Created on {moment(elem?.createdAt).format("Do MMM, YYYY")}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
export default ManageStores;
