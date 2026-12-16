import dynamic from "next/dynamic";
import styles from "../dashboard/purchasingInventory.module.css";
import management from "../dashboard/management.module.css";

const ShippingPlanner = dynamic(() => import("./ShippingPlanner"), { ssr: false });
const SupplierDirectory = dynamic(() => import("./SupplierDirectory"), { ssr: false });
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const sources = new Map([
  ["SUPPLIER_DIRECT", "Vendor ships directly"],
  ["WAREHOUSE", "Chop Chow warehouse"],
]);

export default function ShippingOverview({ storeId, overview }) {
  if (!storeId || overview?.store !== storeId.toLowerCase()) return null;
  const configured = overview.state === "CONFIGURED" && sources.has(overview.source) &&
    [overview.offers, overview.destinations].every(n => Number.isSafeInteger(n) && n > 0) &&
    [overview.feeCents, overview.taxBps].every(n => Number.isSafeInteger(n) && n >= 0) &&
    overview.taxBps <= 10000;
  return (
    <>
    <section className={`${styles.offer} ${management.shippingOverview}`} aria-labelledby="shipping-overview">
      <h3 id="shipping-overview">Shipping &amp; fulfillment</h3>
      {configured ? (
        <>
          <dl>
            <div><dt>Fulfillment</dt><dd>{sources.get(overview.source)}</dd></div>
            <div><dt>Selected offers</dt><dd>{overview.offers}</dd></div>
            <div><dt>ZIP codes</dt><dd>{overview.destinations}</dd></div>
            <div><dt>Flat shipping fee</dt><dd>{usd.format(overview.feeCents / 100)}</dd></div>
            <div><dt>Shipping tax rate</dt><dd>{overview.taxBps / 100}%</dd></div>
          </dl>
          <p>Checkout also checks stock and the delivery address.</p>
        </>
      ) : (
        <p>{overview.state === "UNSET" ? "Shipping has not been set up." : "Shipping settings need review."}
          {" "}Confirm the fulfillment source, offers, ZIP codes, fee and tax rate with your administrator.</p>
      )}
    </section>
    {overview.leadStorage === true && <ShippingPlanner key={storeId} storeId={storeId} />}
    <SupplierDirectory key={storeId + ":" + overview.leadStorage} storeId={storeId} storage={overview.leadStorage === true} />
    </>
  );
}
