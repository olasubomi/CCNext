"""Use the shipping_mobile.py build with the web server on port 3218. All API responses are mocked."""

from playwright.sync_api import sync_playwright
from urllib.parse import urlparse

store = "a" * 24
access = dict(canEditProfile=True, canManageStaff=True)


def mock(r):
    u = urlparse(r.request.url)
    if u.netloc not in ("127.0.0.1:3217", "127.0.0.1:3218"):
        return r.abort()
    if not u.path.startswith("/api/"):
        return r.continue_()
    if u.path.endswith("/manage/" + store):
        return r.fulfill(
            json={
                "data": {
                    "supplier": {
                        "_id": store,
                        "store_name": "Demo market",
                        "supplier_address": {},
                    },
                    "access": access,
                }
            }
        )
    return r.fulfill(json={})


with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
    page = b.new_page()
    page.route("**/*", mock)
    page.add_init_script('localStorage.setItem("x-auth-token","local-demo")')
    page.on("pageerror", lambda e: print(str(e)[:110]))
    for w in [390, 1440]:
        page.set_viewport_size(dict(width=w, height=844))
        for enabled in [True, False]:
            if enabled:
                access["shippingOverview"] = dict(
                    store=store,
                    state="CONFIGURED",
                    source="SUPPLIER_DIRECT",
                    feeCents=350,
                    taxBps=525,
                    offers=1,
                    destinations=3,
                )
            else:
                access.pop("shippingOverview")
            page.goto(
                "http://127.0.0.1:3218/dashboard/management?storeId=" + store,
                wait_until="networkidle",
            )
            print(w, enabled)
            assert page.get_by_text("Demo market", exact=True).first.is_visible()
            panel = page.locator('section[aria-labelledby="shipping-overview"]')
            assert panel.count() == int(enabled)
            if enabled:
                assert "$3.50" in panel.inner_text()
                assert panel.is_visible()
                assert panel.evaluate(
                    'e=>[...e.querySelectorAll("h3,p,dt,dd")].every(x=>parseFloat(getComputedStyle(x).fontSize)>=16)'
                )
                assert panel.evaluate(
                    "e=>e.scrollWidth<=e.clientWidth && e.getBoundingClientRect().right<=innerWidth"
                )
    b.close()
