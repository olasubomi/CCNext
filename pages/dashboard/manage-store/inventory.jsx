import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import InventoryManager from "../../../src/components/management/InventoryManager";
import { useSelector } from "react-redux";
import Header from "../../../src/components/Header/Header";
import styles from "../../../src/components/dashboard/purchasingInventory.module.css";

export default function PurchasingInventory() {
  const router = useRouter();
  const requestedStoreId = typeof router.query.storeId === "string" ? router.query.storeId : "";
  const invalidStoreSelection = Array.isArray(router.query.storeId);
  const userId = useSelector(state => state.Auth.authUser?._id);
  return (
    <>
      <Head><title>Purchasing inventory · Chop Chow</title></Head>
      <Header />
      <main className={styles.page}>
        {requestedStoreId
          ? <Link href={{ pathname: "/dashboard/management", query: { storeId: requestedStoreId } }}>Back to store management</Link>
          : <Link href="/dashboard/manage-store">Back to Manage Stores</Link>}
        <h1>Purchasing inventory</h1>
        <p>Manage the products, meals, and utensils customers can buy from each store.</p>
        {invalidStoreSelection && <p role="alert">Choose a single store from Manage Stores.</p>}
        {router.isReady && !invalidStoreSelection && (
          <InventoryManager key={`${userId || "current-session"}/${requestedStoreId}`} requestedStoreId={requestedStoreId} />
        )}
      </main>
    </>
  );
}
