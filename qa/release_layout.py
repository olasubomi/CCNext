"""Run against a local production build on 127.0.0.1:3250. No live API access."""
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

base = "http://127.0.0.1:3250"


def guard(route):
    request = route.request
    url = urlparse(request.url)
    if url.path.startswith("/api/"):
        return route.fulfill(json={"data": [], "results": []},
                             headers={"access-control-allow-origin": "*"})
    if request.url.startswith(base + "/") and request.method == "GET" and url.path != "/_next/image":
        return route.continue_()
    return route.abort()


def check(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 870}, service_workers="block")
    page.route("**/*", guard)
    page.set_default_timeout(15000)
    for path, selector in [("/", ".home-slides"), ("/marketplace", "h1"),
                           ("/login", 'input[type="password"]'), ("/forgotpassword", 'input[name="email"]')]:
        page.goto(base + path, wait_until="domcontentloaded")
        control = page.locator(selector).first
        expect(control).to_be_visible()
        page.wait_for_timeout(600)  # Let existing entrance animations finish.
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (path, width)
        if path == "/":
            assert control.bounding_box()["width"] == width
            if width >= 1024:
                assert page.evaluate("""() => new Set(Array.from(
                    document.querySelectorAll('.home-section, .section-six, .section_cities'),
                    node => getComputedStyle(node).paddingLeft)).size === 1""")
        if path == "/marketplace" and width < 900:
            toggle = page.locator(".marketplace-button").first
            option = page.get_by_text("Collection", exact=True).first
            expect(option).not_to_be_visible()
            toggle.click()
            expect(option).to_be_visible()
            toggle.click()
            expect(option).not_to_be_visible()
        if path == "/forgotpassword":
            box = control.bounding_box()
            assert box["x"] >= 0 and box["x"] + box["width"] <= width
            button = page.get_by_role("button", name="Send reset link")
            expect(button).to_be_disabled()
            control.fill("fixture@example.invalid")
            expect(button).to_be_enabled()
            page.keyboard.press("Tab")
            expect(button).to_be_focused()
        print(width, path, "passed")
    page.close()


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path="/usr/bin/chromium")
    for size in [360, 768, 1440, 3200]:
        check(browser, size)
    browser.close()
