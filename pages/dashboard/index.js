import Head from "next/head";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import Header from "../../src/components/Header/Header";
import SideNav from "../../src/components/Header/sidenav";
import Sidenav2 from "../../src/components/Header/sidenav2";
import { setSelectedUserType } from "../../src/reducers/userSlice";
import api from "../../src/util/Api";
import shell from "../../src/components/dashboard/dashboard.module.css";
import styles from "../../src/components/dashboard/overview.module.css";

const views = {
  customer: {
    title: "Customer", heading: "Plan your next shop",
    links: [
      ["/groceries", "Grocery lists", "Build a list or pick up where you left off."],
      ["/marketplace", "Marketplace", "Find products, meals and stores."],
      ["/cart", "Shopping cart", "Review quantities and the store for each item."],
    ],
  },
  supplier: {
    title: "Supplier", heading: "Run your stores",
    links: [
      ["/dashboard/manage-store", "Manage stores", "Update store profiles and review staff."],
      ["/dashboard/manage-store/inventory", "Purchasing inventory", "Review prices and stock at assigned stores."],
      ["/dashboard/orders/orders", "Supplier orders", "Review paid orders and update fulfillment."],
      ["/dashboard/suggestedmeals", "Suggestions", "Review your contributions to the marketplace."],
    ],
  },
  driver: {
    title: "Driver", heading: "Prepare for deliveries",
    links: [
      ["/dashboard/userprofile", "Driver profile", "Review your vehicle and availability."],
      ["/support", "Get help", "Ask about delivery setup or a change in your schedule."],
    ],
  },
  admin: {
    title: "Admin", heading: "Review marketplace activity",
    links: [
      ["/dashboard/suggestedmeals", "Store review and permissions", "Choose Store to review listings or manage supplier permissions."],
      ["/dashboard/suggestedmeals", "Content review", "Review suggested meals and products."],
      ["/dashboard/blog/create", "Create a post", "Share an update with the community."],
    ],
  },
};

function count(value, singular, plural) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error();
  return value + " " + (value === 1 ? singular : plural);
}

async function snapshot(role, user, signal) {
  const get = async path => (await api.get(path, { signal })).data;
  if (role === "customer") {
    const lists = (await get("/groceries/list")).data.data;
    if (!Array.isArray(lists)) throw new Error();
    return [count(lists.length, "grocery list", "grocery lists"),
      count(lists.reduce((n, list) => n + list.groceryItems.length, 0), "list entry", "list entries")];
  }
  if (role === "supplier") {
    const [profiles, inventory, orders] = await Promise.all([
      get("/stores/user/" + encodeURIComponent(user._id)),
      get("/stores/inventory-v2/managed-stores"), get("/order/supplier-orders"),
    ]);
    if (!Array.isArray(profiles.data) || !Array.isArray(inventory.stores) || typeof orders.assigned !== "boolean") throw new Error();
    return [count(profiles.data.length, "store profile", "store profiles"),
      count(inventory.stores.length, "inventory assignment", "inventory assignments"),
      orders.assigned ? "Order fulfillment assigned" : "No order fulfillment assigned"];
  }
  if (role === "admin") {
    const stores = await get("/stores/moderation/list/1");
    return [count(stores.data.count, "store in the review list", "stores in the review list")];
  }
  return [user.driver_car_model ? "Vehicle model added" : "Vehicle model missing",
    user.driver_car_plate_number ? "License plate added" : "License plate missing",
    user.driver_hours?.length ? "Availability on file" : "No availability on file"];
}

function Overview({ role, user }) {
  const [summary, setSummary] = useState(null);
  const [retry, setRetry] = useState(0);
  const view = views[role];
  useEffect(() => {
    const controller = new AbortController();
    snapshot(role, user, controller.signal).then(values => {
      if (!controller.signal.aborted) setSummary({ values });
    }).catch(error => {
      if (!controller.signal.aborted) setSummary({ error: error.response?.status || true });
    });
    return () => controller.abort();
  }, [user, role, retry]);

  return <>
    <h2>{view.heading}</h2>
    <div className={styles.summary} role="status">
      {!summary && "Loading your overview…"}
      {summary?.values?.map(value => <span key={value}>{value}</span>)}
      {summary?.error === 401 ? <Link href="/login">Sign in again to refresh your overview</Link>
        : summary?.error === 403 ? "Your account does not have access to this summary."
        : summary?.error ? <>Could not load your summary.
          <button onClick={() => { setSummary(null); setRetry(n => n + 1); }}>Retry</button></> : null}
    </div>
    <nav className={styles.cards} aria-label={view.title + " tools"}>
      {view.links.map(([href, title, detail]) => <Link href={href} key={title}>
        <strong>{title}<span aria-hidden="true"> →</span></strong>
        <span>{detail}</span>
      </Link>)}
    </nav>
  </>;
}

export default function Dashboard() {
  const dispatch = useDispatch();
  const user = useSelector(state => state.Auth.authUser);
  const selected = useSelector(state => state.userType.selectedUserType);
  const roles = [...new Set([user?.user_type].flat().filter(role =>
    typeof role === "string" && Object.hasOwn(views, role)))];
  const role = roles.includes(selected) ? selected : roles[0];
  useEffect(() => {
    if (role && role !== selected) dispatch(setSelectedUserType(role));
  }, [dispatch, role, selected]);

  return <div className={shell.container + " " + shell.col2}>
    <Head><title>Chop Chow Dashboard</title></Head>
    <Header />
    <SideNav />
    <div className={shell.left}><Sidenav2 showBottom={false} /></div>
    <div className={shell.empty} />
    <main className={shell.center + " " + styles.page}>
      <h1>{user?.first_name ? "Welcome, " + user.first_name : "Dashboard"}</h1>
      {!user?._id ? <Link href="/login">Sign in to see your dashboard</Link>
        : !role ? <Link href="/dashboard/userprofile">Review your account profile</Link>
        : <>
          <div className={styles.roles} role="group" aria-label="Dashboard view">
            {roles.map(key => <button key={key} aria-pressed={key === role}
              onClick={() => dispatch(setSelectedUserType(key))}>{views[key].title}</button>)}
          </div>
          <Overview key={user._id + role} user={user} role={role} />
        </>}
    </main>
  </div>;
}
