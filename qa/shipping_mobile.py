"""Run with Python Playwright and Chromium. Build with NEXT_PUBLIC_API_URL=http://127.0.0.1:3217/api
and start the local production build on port 3217. All API requests are mocked.
"""

import json
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

origin = "https://staging.chopchow.app"
item = "a" * 24
store = "b" * 24
order = "c" * 24
checkout = "d" * 24
offer = {
    "item": item,
    "store": store,
    "store_name": "Chop Chow Market US",
    "item_name": "Demo item",
    "region": "DURHAM_NC",
    "unit_price_cents": 400,
    "currency": "USD",
    "shipping_enabled": True,
    "pickup_enabled": True,
    "delivery_enabled": False,
}
address = {
    "method": "SHIPPING",
    "recipient": "Demo Buyer",
    "city": "Durham",
    "address": "12 Example St",
    "state": "NC",
    "postal_code": "27701",
    "region": "DURHAM_NC",
}
row = {
    "id": order,
    "store_name": offer["store_name"],
    "method": "SHIPPING",
    "shipping_source": "SUPPLIER_DIRECT",
    "status": "AWAITING_ACCEPTANCE",
    "total_cents": 770,
    "items": [{"name": "Demo item", "quantity": 1}],
}
quote = {
    "currency": "USD",
    "item_subtotal_cents": 400,
    "tax_cents": 20,
    "discount_cents": 0,
    "total_cents": 770,
    "delivery_cents": 350,
    "quote_hash": "a" * 64,
    "fulfillment": address,
    "suppliers": [
        {
            "store_name": offer["store_name"],
            "store": store,
            "delivery_cents": 350,
            "total_cents": 770,
            "discount_cents": 0,
            "tax_cents": 20,
            "line_items": [
                {"item_name": "Demo item", "quantity": 1, "subtotal_cents": 400}
            ],
        }
    ],
}


def route(r):
    q = r.request
    url = urlparse(q.url)
    if url.netloc not in ["staging.chopchow.app", "chopchowserver2.onrender.com"]:
        return r.abort()
    path = url.path
    if not path.startswith("/api/"):
        return r.continue_() if url.netloc == "staging.chopchow.app" and q.method=="GET" else r.abort()
    headers={"access-control-allow-origin":origin, "access-control-allow-headers":"authorization,content-type", "access-control-allow-methods":"GET,POST,PATCH,OPTIONS"}
    if q.method=="OPTIONS": return r.fulfill(status=204,headers=headers)
    data = {}
    if path.endswith("/options"):
        data = [offer]
    if path.endswith("/quote"):
        body = q.post_data_json
        assert all(body[k] == v for k, v in address.items())
        assert body["items"] == [{"item": item, "store": store, "quantity": 1}]
        data = quote
    if path.endswith("/supplier-orders"):
        data = {"orders": [row], "assigned": True, "next": None}
    if path.endswith("/" + order):
        body = q.post_data_json
        row.update(body)
        if row["status"] == "ACCEPTED":
            row.update(ship_to=address)
        if row["status"] == "SHIPPED":
            row.pop("ship_to", None)
            assert row["tracking"] == {"number": "DEMO123456", "carrier": "UPS"}
        data = row
    if path.endswith("/" + checkout):
        data = dict(
            **quote,
            status="PAYMENT_VERIFIED",
            orders=[
                {
                    "id": order,
                    "store": store,
                    "status": row["status"],
                    "tracking": row.get("tracking"),
                }
            ],
        )
    return r.fulfill(json=data,headers=headers)


with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", args=["--no-sandbox"])
    page = b.new_page(viewport={"width": 390, "height": 844})
    page.route("**/*", route)
    page.set_default_timeout(9000)
    page.add_init_script(
        'localStorage.setItem("chopchow-cart-drafts",JSON.stringify('
        + json.dumps(
            {
                "guest": [
                    {"itemId": item, "storeId": store, "amount": 1, "name": "Demo item"}
                ]
            }
        )
        + "))"
    )

    def goto(path):
        page.goto(origin + path, wait_until="domcontentloaded")

    def check():
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")

    try:
        goto("/checkout")
        page.get_by_role("radio", name="Shipping").check()
        for label, value in [
            ("Recipient name", "Demo Buyer"),
            ("Street address", "12 Example St"),
            ("City", "Durham"),
            ("State", "nc"),
            ("ZIP code", "27701"),
        ]:
            page.get_by_label(label).fill(value)
        page.get_by_text("Review supplier totals").click()
        page.get_by_text("$7.70").first.wait_for()
        check()
        page.get_by_text("Save checkout and continue").click()
        page.wait_for_url("**/login**")
        draft = page.evaluate('sessionStorage.getItem("checkout-signin:basket")')
        assert (
            "SHIPPING" in draft
            and "Demo Buyer" not in draft
            and "Example St" not in draft
            and "27701" not in draft
        )
        print("Shipping quote and address privacy passed")
        page.evaluate('localStorage.setItem("x-auth-token","local-demo")')
        goto("/dashboard/orders/orders")
        page.get_by_text("Accept order", exact=True).click()
        page.get_by_text("Demo Buyer", exact=False).first.wait_for()
        page.get_by_role("combobox", name="Carrier").select_option("UPS")
        page.get_by_label("Tracking number").fill("DEMO123456")
        check()
        page.get_by_text("Mark shipped").click()
        page.get_by_text("DEMO123456").wait_for()
        assert page.get_by_text("Demo Buyer", exact=False).count() == 0
        print("Manager accepted and shipped")
        goto("/checkout?purchase=" + checkout)
        page.get_by_text("DEMO123456").wait_for()
        page.get_by_text("Your purchase is confirmed").wait_for()
        check()
        print("Receipt tracking passed")
    finally:
        b.close()
