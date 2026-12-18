"""Browser regression with isolated guest storage and intercepted API calls."""
import json
import os
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

base = os.getenv("GROCERY_BASE", "https://staging.chopchow.app")
local = urlparse(base).hostname == "127.0.0.1"
api = urlparse(base).netloc if local else "chopchowserver2.onrender.com"
headers = {"access-control-allow-origin": base, "access-control-allow-methods": "GET,POST,OPTIONS",
           "access-control-allow-headers": "authorization,content-type"}
measure = dict(_id="unit", measurement_name="Bag", status="Public")
salt = dict(_id="salt", item_name="Salt", item_type="Product", item_status=[dict(status="Public")])


def exercise(browser, width, signed):
    page = browser.new_page(viewport=dict(width=width, height=880))
    page.set_default_timeout(10000)
    grocery = dict(_id=1, listName="Demo", groceryItems=[])
    reads, writes, errors, cart = [], [], [], []
    page.on("pageerror", lambda e: errors.append(str(e)))

    def intercept(route):
        req = route.request
        url = urlparse(req.url)
        if url.netloc == urlparse(base).netloc and not url.path.startswith("/api/") and req.method == "GET":
            return route.continue_()
        if url.netloc != api:
            return route.abort()
        if req.method == "OPTIONS":
            return route.fulfill(status=204, headers=headers)
        path = url.path
        data = {}
        if path.endswith("/items/catalog/grocery"):
            reads.append(url.query)
            assert "authorization" not in req.headers
            data = (dict(items=[dict(id="pepper", name="Red Bell Pepper", type="Product")], next=None)
                    if url.query else dict(items=[dict(id="salt", name="Salt", type="Product",
                    stores=[dict(name="Market", cents=245)])], next="second"))
        elif "/items/filter/" in path:
            reads.append("legacy")
        elif path.endswith("/order/checkout/options"):
            assert req.post_data_json == {"items": ["salt"]}
            data = [dict(item="salt", item_name="Salt", region="DURHAM_NC", store="market",
                         store_name="Market", shipping_enabled=True, unit_price_cents=245),
                    dict(item="salt", item_name="Salt", region="DURHAM_NC", store="closed",
                         store_name="Unavailable", shipping_enabled=False, unit_price_cents=100)]
        elif path.endswith("/cart/cart/"):
            data = dict(data=dict(data=cart))
        elif path.endswith("/cart/addMultipleItemsToCart"):
            row, = req.post_data_json["items"]
            assert (row["item"], row["storeId"], row["quantity"], row["item_price"]) == ("salt", "market", 2, 2.45)
            cart.append(dict(row, _id="line", store=dict(_id="market", store_name="Market"), quantity_of_item=2))
        elif path.endswith("/items/item/salt"):
            data = dict(data=[salt])
        elif path.endswith("/measurement/1"):
            data = dict(data=dict(measurement=[measure]))
        elif path.endswith("/groceries/list/1"):
            data = dict(data=dict(data=dict(groceryList=grocery, similar=[])))
        elif path.endswith("/groceries"):
            writes.append(req.post_data_json["groceryList"]["groceryItems"])
            if len(writes) == 1:
                return route.fulfill(status=503, json={}, headers=headers)
            grocery["groceryItems"].append(dict(item=salt, quantity="2", measurement=measure))
        elif path.endswith("/groceries/grocery-item"):
            grocery["groceryItems"].append(dict(itemData=req.post_data_json))
        return route.fulfill(json=data, headers=headers)

    page.route("**/*", intercept)
    page.add_init_script("localStorage.setItem('grocery-list', JSON.stringify(" + json.dumps([grocery]) + "))")
    if signed:
        page.add_init_script("""localStorage.user=JSON.stringify({_id:'aaaaaaaaaaaaaaaaaaaaaaaa', first_name:'Test'});
            localStorage.setItem('x-auth-token','fixture');""")
    page.goto(base + "/grocerylist/1", wait_until="domcontentloaded", timeout=60000)
    search = page.locator("#catalog-search")
    search.click()
    search.press_sequentially("red bell peppers")
    expect(page.locator(".catalog__option")).to_contain_text("No store offer")
    quantity = page.get_by_placeholder("Quantity")
    search.press("Escape")
    quantity.click()
    expect(search).to_have_value("red bell peppers")
    initial = reads.copy()
    assert initial[-1] == "after=second" and "legacy" not in initial
    search.fill("New variety")
    expect(page.get_by_text("Suggest Item", exact=True)).to_be_visible()
    search.fill("salt")
    page.locator(".catalog__option").filter(has_text="Market · $2.45").click()
    quantity.fill("2")
    quantity.press("Tab")
    page.keyboard.press("ArrowDown")
    page.get_by_text("Bag", exact=True).first.click()
    add = page.get_by_role("button", name="Add New Item", exact=True)
    add.click()
    if signed:
        expect(add).to_be_enabled()
        expect(quantity).to_have_value("2")
        expect(page.locator(".catalog__single-value")).to_contain_text("Salt")
        add.click()
    expect(quantity).to_have_value("")
    expect(page.locator(".catalog__single-value")).to_have_count(0)
    if signed:
        assert writes == [dict(itemId="salt", quantity="2", measurement="unit")] * 2
        search.fill("New variety")
        page.get_by_text("Add Item to List", exact=True).click()
        expect(search).to_have_value("")
        assert grocery["groceryItems"][-1]["itemData"]["item_name"] == "New variety"
    else:
        saved = page.evaluate("JSON.parse(localStorage['grocery-list'])[0].groceryItems")
        assert saved == [dict(item=salt, quantity="2", measurement=measure)]
    page.get_by_label("Select Salt", exact=True).check()
    page.get_by_text("Add Selection to Cart", exact=True).click()
    picker = page.locator("fieldset select")
    expect(picker.locator("option")).to_have_count(2)
    expect(picker).to_contain_text("Shipping only")
    picker.select_option("market")
    page.get_by_text("Add 1 offer to cart", exact=True).click()
    expect(picker).to_have_count(0)
    if signed:
        assert len(cart) == 1
    else:
        page.wait_for_function("JSON.parse(localStorage.getItem('chopchow-cart-drafts'))?.guest?.length === 1")
        line = page.evaluate("JSON.parse(localStorage.getItem('chopchow-cart-drafts')).guest[0]")
        assert (line["itemId"], line["storeId"], line["amount"], line["price"]) == ("salt", "market", 2, 2.45)
    assert initial == reads, reads
    assert not errors, errors
    page.close()
    print("Grocery search passed", width, "signed" if signed else "guest")


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(**({"executable_path": "/usr/bin/chromium"} if local else {"channel": "chrome"}))
    exercise(browser, 1380, True)
    exercise(browser, 390, False)
    browser.close()
