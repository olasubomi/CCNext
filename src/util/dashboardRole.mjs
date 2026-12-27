// A display preference only. Always check membership against the signed-in account.
const key = id => "chopchow.dashboardRole." + id;

export function rememberRole(user, role) {
  if (!user?._id) return;
  try { localStorage.setItem(key(user._id), role); } catch { /* Private browsing */ }
}

export function loginRole(user) {
  const roles = [user?.user_type].flat().filter(role =>
    ["customer", "supplier", "driver", "admin"].includes(role));
  if (user?.super_app_admin === true) roles.unshift("admin");
  try {
    const saved = user?._id && localStorage.getItem(key(user._id));
    if (roles.includes(saved)) return saved;
  } catch { /* Continue with the default for this account. */ }
  if (user?.super_app_admin === true) return "admin";
  return roles.includes("supplier") ? "supplier" : roles[0] || "customer";
}
