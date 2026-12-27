"""Run with the local frontend port. Only local assets and synthetic data are used."""
import dashboard_home as home
from playwright.sync_api import sync_playwright, expect
from urllib.parse import urlparse

store = "a" * 24
fallback = home.guard

def fixture(route):
    path = urlparse(route.request.url).path
    if path.startswith("/api/"):
        assert route.request.method == "GET"
        if path.endswith("/manage/" + store):
            return route.fulfill(json=dict(data=dict(
                supplier=dict(_id=store, store_name="Demo", supplier_address={},
                              hours=dict(sunday=dict(open=True, **{"from": "09:15", "to": "17:30"}))),
                access=dict(canEditProfile=True, canManageStaff=True,
                            shippingOverview=dict(store=store, state="UNSET", leadStorage=True)))))
        if path.endswith("/inventory-v2/managed-stores"):
            return route.fulfill(json=dict(stores=[dict(id=store, name="Demo")]))
        if path.endswith("/inventory-v2"):
            return route.fulfill(json=dict(offers=[dict(store=store, id="offer", item="pan",
                item_name="13 inch Cast Iron Pan", item_type="Product", availability="UNAVAILABLE",
                stock_policy="TRACKED", quantity_in_stock=5, price_cents=5000, tax_bps=1000)]))
        if "/inventory/user-inventory/" in path:
            return route.fulfill(json=dict(data=dict(inventoryItems=[
                dict(_id="legacy", item=dict(_id="fryer",item_name="Airfryer"),storeId=[store])])))
        if path.endswith("/shipping-plan"):
            return route.fulfill(json=dict(offers=[dict(id="offer",itemId="pan",name="13 inch Cast Iron Pan",
                price=5000,discount=0,type="Product")],leads=[dict(id="lead",name="Demo supplier")],revision=0,editable=False))
    return fallback(route)

home.guard = fixture
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/chromium")
    page = home.visit(browser,375,"/marketplace",["supplier"])
    menu = page.get_by_role("button",name="Marketplace",exact=True)
    expect(menu).to_have_attribute("aria-expanded","false")
    expect(page.locator("#openIcon")).to_have_count(1)
    menu.click()
    expect(menu).to_have_attribute("aria-expanded","true")
    menu.click()
    expect(menu).to_have_attribute("aria-expanded","false")
    page.close()
    page = home.visit(browser,375,"/dashboard/management?storeId="+store,["supplier"])
    for tab, target in [("Set Hours","Set store hours"),("Payment method","Payment method"),
                        ("Inventory","13 inch Cast Iron Pan")]:
        page.get_by_role("button",name=tab,exact=True).click()
        item = page.get_by_text(target,exact=True).last
        expect(item).to_be_visible()
        if tab=="Set Hours":
            field=page.get_by_label("sunday Opens",exact=True)
            expect(field).to_have_value("09:15")
            field.fill("10:30")
            expect(field).to_have_value("10:30")
        if tab=="Inventory":
            expect(page.get_by_text("Estimate shipping",exact=True)).to_be_visible()
            expect(page.get_by_text("Remove listing",exact=True)).to_be_visible()
            expect(page.get_by_text("Remove from sale",exact=True)).to_have_count(0)
        for width in (320,375,430,768,1440):
            page.set_viewport_size({"width":width,"height":840})
            page.wait_for_timeout(300)
            home.fits(page,width)
            if width==375:
                item.evaluate("el => el.scrollIntoView({block:'center'})")
                page.wait_for_timeout(400)
                page.screenshot(path=home.screens/(tab+".png"))
        page.set_viewport_size({"width":375,"height":840})
        print(tab,"passed")
    browser.close()
