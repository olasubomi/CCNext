import { loginRole } from "../../util/dashboardRole.mjs";
import Link from "next/link";
import { useSelector } from "react-redux";
import styles from "./overview.module.css";

export const views = {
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
      ["/dashboard/manage-store/inventory", "Inventory", "Review prices and stock at assigned stores."],
      ["/dashboard/orders/orders", "Supplier orders", "Review paid orders and update fulfillment."],
      ["/dashboard/suggestedmeals", "Suggestions", "Review your contributions to the marketplace."],
    ],
  },
  driver: {
    title: "Driver", heading: "Prepare for deliveries",
    links: [
      ["/dashboard/userprofile", "Driver profile", "Review your vehicle and availability."],
      ["/marketplace", "Marketplace", "Browse stores in your area."],
    ],
  },
  admin: {
    title: "Admin", heading: "Review marketplace activity",
    links: [
      ["/dashboard/suggestedmeals", "Store review and permissions", "Choose Store to review listings or manage supplier permissions."],
      ["/admin/payments", "Review payments and refunds", "Check supplier allocations and payment exceptions."],
      ["/dashboard/management", "Store management", "Review store information and staff."],
    ],
  },
};

// Navigation only. Server authorization still governs each protected action.
export function useDashboardRole() {
  const user = useSelector(state => state.Auth.authUser);
  const selected = useSelector(state => state.userType?.selectedUserType);
  const roles = [...new Set([user?.user_type].flat().filter(key =>
    typeof key === "string" && Object.hasOwn(views, key)))];
  if (user?.super_app_admin === true && !roles.includes("admin")) roles.unshift("admin");
  if (user?._id && !roles.length) roles.push("customer");
  return { user, roles, role: roles.includes(selected) ? selected : roles.length ? loginRole(user) : undefined };
}

export function HomeTools() {
  const { user, roles, role } = useDashboardRole();
  if (!user?._id || !role) return null;
  return <nav className={styles.quick} aria-label="Dashboard shortcuts">
    <Link href="/dashboard">Dashboard</Link>
    {roles.includes("admin") && <Link href="/admin">Admin</Link>}
    {views[role].links.slice(0, 3).map(([href, label]) =>
      <Link href={href} key={href}>{label}</Link>)}
    {role !== "driver" && <Link href="/dashboard/userprofile">My profile</Link>}
  </nav>;
}
