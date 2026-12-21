"""Read-only staging QA. Guest storage is isolated and checkout stops at the quote."""
import json
import os
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

base = os.getenv("PURCHASE_BASE", "https://staging.chopchow.app")
api = "https://chopchowserver2.onrender.com"
assert base == "https://staging.chopchow.app" or base.startswith("http://127.0.0.1:")
rice, plantains = ["cc481000000000000000000" + str(i) for i in [1, 2]]
pantry, produce = ["cc481000000000000000001" + str(i) for i in [1, 2]]


def exercise(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 900})
    page.set_default_timeout(18000)
    quotes, blocked = [], []

    def guard(route):
        req = route.request
        path = urlparse(req.url).path
        if req.url.startswith(base + "/") and req.method == "GET":
            return route.continue_()
        if not req.url.startswith(api + "/api/"):
            return route.abort()
        headers = {"access-control-allow-origin": base, "access-control-allow-headers": "authorization,content-type",
                   "access-control-allow-methods": "GET,POST,OPTIONS"}
        if req.method == "OPTIONS":
            return route.fulfill(status=204, headers=headers)
        if req.method != "GET" and not (req.method == "POST" and path in (
                "/api/order/checkout/options", "/api/order/checkout/quote")):
            blocked.append(path)
            return route.abort()
        if path == "/api/user/notifications":
            return route.fulfill(json={}, headers=headers)
        try:
            response = urlopen(Request(req.url, data=req.post_data_buffer,
                                       headers={"Content-Type": "application/json"}, method=req.method), timeout=20)
        except HTTPError as exc:
            response = exc
        body = response.read()
        if path == "/api/order/checkout/quote" and response.status == 200:
            quotes.append(json.loads(body))
        return route.fulfill(status=response.status, body=body, content_type="application/json", headers=headers)

    page.route("**/*", guard)
    page.goto(base + "/marketplace", wait_until="domcontentloaded", timeout=90000)
    search = page.get_by_placeholder("Search Marketplace").filter(visible=True).first
    search.fill("Test rice")
    page.get_by_role("button", name="Test rice", exact=True).first.click()
    page.get_by_role("button", name="Add to Cart", exact=True).first.click()
    modal = page.get_by_role("dialog", name="Choose a store")
    add = modal.get_by_role("button", name="Add to cart", exact=True)
    expect(add).to_be_disabled()
    modal.locator("select").select_option(pantry)
    modal.get_by_role("spinbutton").fill("0")
    expect(add).to_be_disabled()
    modal.get_by_role("spinbutton").fill("1")
    add.click()
    expect(modal).not_to_be_visible()
    saved = [{"_id": 1, "listName": "Pickup", "groceryItems": [
        {"item": {"_id": plantains, "item_name": "Test plantains", "item_type": "Product"},
         "quantity": "1", "measurement": {"_id": "unit", "measurement_name": "Bag"}}]}]
    page.evaluate("list => localStorage.setItem('grocery-list',JSON.stringify(list))", saved)
    page.goto(base + "/grocerylist/1", wait_until="domcontentloaded", timeout=90000)
    page.get_by_label("Select Test plantains", exact=True).check()
    page.get_by_text("Add Selection to Cart", exact=True).click()
    page.locator("fieldset select").select_option(produce)
    page.get_by_text("Add 1 offer to cart", exact=True).click()
    page.wait_for_function("JSON.parse(localStorage.getItem('chopchow-cart-drafts'))?.guest?.length === 2")
    lines = page.evaluate("JSON.parse(localStorage.getItem('chopchow-cart-drafts')).guest")
    assert sorted((l["itemId"], l["storeId"], l["amount"], l["price"]) for l in lines) == [
        (rice, pantry, 1, 6), (plantains, produce, 1, 4)]
    page.goto(base + "/cart", wait_until="domcontentloaded", timeout=90000)
    page.reload(wait_until="domcontentloaded")
    for store in ["Test Pantry", "Test Produce"]:
        expect(page.get_by_text(store, exact=True).first).to_be_visible()
    page.goto(base + "/checkout", wait_until="domcontentloaded", timeout=90000)
    page.get_by_role("button", name="Review supplier totals").click()
    expect(page.get_by_role("button", name="Save checkout and continue")).to_be_visible(timeout=20000)
    quote = quotes[-1]
    assert quote["total_cents"] == 1050 and quote["tax_cents"] == 50
    assert {s["store"]: s["total_cents"] for s in quote["suppliers"]} == {pantry: 630, produce: 420}
    assert not blocked, blocked
    print(width, "Marketplace, grocery buttons, cart reload and two-store pickup quote passed")
    page.close()


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.getenv("CHROME", "/usr/bin/chromium"))
    for width in [1380, 390]:
        exercise(browser, width)
    browser.close()
