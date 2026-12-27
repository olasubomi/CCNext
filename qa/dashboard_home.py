"""Local-only mobile and desktop regression. Pass the local Next server port."""
from playwright.sync_api import sync_playwright, expect
from urllib.parse import urlparse
from pathlib import Path
import json
import sys

port = int(sys.argv[1])
base = f"http://127.0.0.1:{port}"
staging = Path("pages/admin/payments.js").exists()
screens = Path(f"/tmp/cc524-{port}")
screens.mkdir(exist_ok=True)


def guard(route):
    r = route.request
    path = urlparse(r.url).path
    if path == "/missing-avatar.jpg":
        return route.fulfill(status=404)
    if path.startswith("/api/"):
        data = {"/api/groceries/list": {"data": {"data": [{"groceryItems": ["rice"]}]}},
                "/api/stores/moderation/list/1": {"data": {"count": 7}},
                "/api/order/pickup-refunds": {"orders": []},
                "/api/stores/inventory-v2/managed-stores": {"stores": [{}]},
                "/api/order/supplier-orders": {"assigned": True}}
        return route.fulfill(json=data.get(path, {"data": [{}] if "/stores/user/" in path else []}))
    if r.method == "GET" and r.url.startswith(base + "/") and not r.url.startswith(base + "/_next/image?url=http"):
        return route.continue_()
    return route.abort()


def visit(browser, width, path, role=None, admin=False, valid=False):
    page = browser.new_page(viewport={"width": width, "height": 840}, is_mobile=width < 800,
                            has_touch=width < 800, service_workers="block")
    page.set_default_timeout(15000)
    page.route("**/*", guard)
    if role:
        user = dict(_id="a"*24, username="Avery", first_name="Avery", user_type=role,
                    super_app_admin=admin, profile_picture="/assets/logos/CC_Logo_no_bg.png" if valid else "/missing-avatar.jpg")
        page.add_init_script("""const user = """ + json.dumps(user) + """;
          localStorage.user=JSON.stringify(user);
          localStorage.setItem('in',Date.now());
          localStorage.setItem('x-auth-token','fixture');
          localStorage.setItem('persist:root',JSON.stringify({
            Auth:JSON.stringify({authUser:user,isAuthenticated:true,token:'fixture'}),
            userType:JSON.stringify({selectedUserType:'customer'})}));""")
    page.goto(base+path,wait_until="domcontentloaded",timeout=120000)
    return page


def fits(page, width):
    dimensions = page.evaluate("() => [innerWidth,document.documentElement.scrollWidth]")
    assert dimensions == [width,width], (page.url, dimensions)
    assert not any(v in page.locator("body").inner_text() for v in ("2142","Dfdsf","Safa","dfdsf"))


def suite(browser):
    for w in (320, 375, 390, 430, 768, 1440):
        page = visit(browser,w,"/")
        group = page.locator(".user-types")
        group.scroll_into_view_if_needed()
        page.add_style_tag(content=".user-types button {font:16px Arial!important}")
        for i in (1,2,0):
            tab = group.get_by_role("button").nth(i)
            tab.click()
            expect(tab).to_have_attribute("aria-pressed","true")
            fits(page,w)
            assert group.evaluate("""g => [...g.children].every(b=>
                b.getBoundingClientRect().right <= g.getBoundingClientRect().right + 1 &&
                b.scrollWidth <= b.clientWidth + 1)""")
        if w <= 430:
            assert page.locator(".home-slides").bounding_box()["width"] == w
        if w == 375:
            page.screenshot(path=screens/"signup.png")
        print("signup",w)
        page.close()

    for role, label in [("customer","1 grocery list"),("supplier","1 store profile"),("driver","Vehicle model missing")]:
        page = visit(browser,375,"/dashboard",role)
        expect(page.get_by_text(label,exact=True)).to_be_visible()
        expect(page.get_by_role("navigation",name=role.title()+" tools")).to_be_visible()
        expect(page.get_by_role("button",name="Admin",exact=True)).to_have_count(0)
        fits(page,375)
        page.screenshot(path=screens/(role+".png"))
        page.close()
        print("dashboard",role)
    for w in (375,1440):
        page = visit(browser,w,"/admin",["customer"],True)
        expect(page.get_by_role("navigation",name="Admin tools")).to_be_visible()
        if staging:
            expect(page.get_by_text("7 stores in the review list")).to_be_visible()
            expect(page.get_by_text("No pending pickup refunds.")).to_be_visible()
        fits(page,w)
        page.screenshot(path=screens/f"admin{w}.png")
        page.close()
    page = visit(browser,375,"/admin",["customer"])
    expect(page.get_by_text("Administrator access required.",exact=False)).to_be_visible()
    expect(page.get_by_role("navigation",name="Admin tools")).to_have_count(0)
    page.close()
    page = visit(browser,375,"/",["customer","supplier"],True)
    quick = page.get_by_role("navigation",name="Dashboard shortcuts")
    expect(quick.get_by_text("Admin",exact=True)).to_be_visible()
    expect(quick.get_by_text("Grocery lists")).to_be_visible()
    expect(page.get_by_role("button",name="Account menu").locator("img")).to_have_count(0)
    fits(page,375)
    page.screenshot(path=screens/"shortcuts.png")
    page.locator("#openIcon").click()
    expect(page.locator("#mySidenav")).to_be_visible()
    expect(page.locator("#mySidenav img[src='/missing-avatar.jpg']")).to_have_count(0)
    page.screenshot(path=screens/"drawer.png")
    page.close()
    page=visit(browser,375,"/dashboard",["customer","supplier"],True,True)
    page.get_by_role("button",name="Supplier",exact=True).click()
    expect(page.get_by_text("1 store profile",exact=True)).to_be_visible()
    page.get_by_role("button",name="Admin",exact=True).click()
    expect(page.get_by_role("navigation",name="Admin tools")).to_be_visible()
    expect(page.get_by_role("button",name="Account menu").locator("img")).to_be_visible()
    page.close()
    print("admin, authorization, shortcuts, avatar and role switching passed")


if __name__ == '__main__':
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path="/usr/bin/chromium")
        suite(browser)
        browser.close()
