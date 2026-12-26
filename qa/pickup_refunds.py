"""Chromium with isolated browser state and intercepted local API routes only."""
from playwright.sync_api import sync_playwright, expect
from urllib.parse import urlparse

base = "http://127.0.0.1:3240"
order = "a" * 24
checkout = "b" * 24
store = "c" * 24


def exercise(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 920})
    page.set_default_timeout(30000)
    page.add_init_script("""localStorage.user=JSON.stringify({_id:'aaaaaaaaaaaaaaaaaaaaaaaa',first_name:'Test',super_app_admin:true,user_type:['supplier']});
    localStorage.setItem('persist:root',JSON.stringify({Auth:JSON.stringify({authUser:JSON.parse(localStorage.user),isAuthenticated:true,token:'fixture'})}));
    localStorage.setItem('x-auth-token','fixture');localStorage.setItem('in',String(Date.now()))""")
    page.on("dialog", lambda dialog: dialog.accept())
    state = {"status": "AWAITING_ACCEPTANCE", "enabled": True}
    submitted = []

    def intercept(route):
        req = route.request
        path = urlparse(req.url).path
        if not req.url.startswith(base + "/"):
            return route.abort()
        if not path.startswith("/api/"):
            return route.continue_() if req.method == "GET" else route.abort()
        data = {}
        values = dict(store=store, store_name="Pilot Store", total_cents=525, tax_cents=25, currency="USD")
        row = dict(**values, id=order, status=state["status"], method="PICKUP", items=[dict(name="Salt", quantity=1)])
        if path.endswith("/checkout/" + checkout):
            data = dict(id=checkout, fulfillment=dict(method="PICKUP", region="SAN_DIEGO_CA"),
                        suppliers=[dict(**values, line_items=[dict(item="salt",item_name="Salt",quantity=1,subtotal_cents=500)])],
                        status="PAYMENT_VERIFIED", orders=[dict(row,refund_cents=525)], total_cents=525,
                        pickup_refunds_enabled=state["enabled"], item_subtotal_cents=500, tax_cents=25, delivery_cents=0)
        elif path.endswith("/supplier-orders"):
            data = dict(assigned=True, orders=[row], pickup_refunds_enabled=state["enabled"])
        elif path.endswith("/pickup-refunds"):
            data = dict(orders=[dict(row,reason="SUPPLIER_UNAVAILABLE")] if state["status"]=="REFUND_PENDING" else [])
        elif path.endswith(("/cancel", "/approve")):
            assert req.method == "POST"
            if len(submitted) == 1:
                assert req.post_data_json == {"unavailable":[0]}
            else:
                assert not req.post_data
            submitted.append(path)
            state["status"] = "REFUNDED" if path.endswith("/approve") else "REFUND_PENDING"
            data = dict(id=order,status=state["status"])
        return route.fulfill(json=data)

    page.route("**/*", intercept)
    def visit(path):
        page.goto(base + path, wait_until="domcontentloaded", timeout=90000)

    receipt = "/checkout?purchase=" + checkout
    visit(receipt)
    cancel = page.get_by_role("button", name="Cancel pickup from Pilot Store")
    cancel.click()
    expect(page.get_by_text("Pickup cancelled.",exact=False)).to_be_visible()
    expect(cancel).to_have_count(0)
    state["status"] = "AWAITING_ACCEPTANCE"
    visit("/dashboard/orders/orders")
    page.get_by_role("button",name="Unable to fulfill").click()
    expect(page.get_by_text("Refund pending",exact=True)).to_be_visible()
    expect(page.get_by_role("button",name="Accept order")).to_have_count(0)
    visit("/admin")
    page.get_by_role("button",name="Approve refund · $5.25").click()
    expect(page.get_by_text("No pending pickup refunds.")).to_be_visible()
    visit(receipt)
    expect(page.get_by_text("Refund confirmed · $5.25")).to_be_visible()
    state.update(status="AWAITING_ACCEPTANCE",enabled=False)
    visit(receipt)
    expect(page.get_by_text("Pilot Store",exact=True)).to_be_visible()
    expect(cancel).to_have_count(0)
    assert submitted == ["/api/order/supplier-orders/"+order+"/cancel"]*2 + ["/api/order/pickup-refunds/"+order+"/approve"]
    print(width, "customer, supplier, admin, refund receipt and disabled gate passed")
    page.close()


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/chromium")
    for width in (1380, 390):
        exercise(browser,width)
    browser.close()
