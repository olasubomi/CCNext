"""Build with NEXT_PUBLIC_API_URL=http://127.0.0.1:3223/api and serve on 3223.
Only local page assets are allowed. All requests to the API are intercepted.
"""
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

origin = "http://127.0.0.1:3223"


def intercept(route):
    request = route.request
    url = urlparse(request.url)
    if url.netloc != "127.0.0.1:3223":
        return route.abort()
    if url.path == "/api/user/forgotpassword":
        assert request.method == "POST"
        assert request.post_data_json == {"email": "demo@example.com"}
        assert "authorization" not in request.headers
        return route.fulfill(json={"data": {"done": success}})
    if url.path.startswith("/api/"):
        return route.fulfill(json={"data": []})
    return route.continue_()


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path="/usr/bin/chromium")
    for width in (320, 390, 768, 1440):
        page = browser.new_page(viewport={"width": width, "height": 844})
        page.set_default_timeout(8000)
        page.route("**/*", intercept)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        for path in ("/login", "/forgotpassword"):
            assert page.goto(origin + path, wait_until="networkidle").ok
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (width, path)
        back = page.get_by_role("link", name="Back to login")
        assert back.get_attribute("href") == "/login"
        box = back.bounding_box()
        assert box["y"] + box["height"] <= page.locator("h1").bounding_box()["y"]
        field = page.get_by_label("Email", exact=True)
        button = page.get_by_role("button", name="Send reset link")
        for control in (field, button):
            rect = control.bounding_box()
            assert rect["x"] >= 0 and rect["x"] + rect["width"] <= width
        assert button.is_disabled()
        field.fill("demo@example.com")
        for success in (False, True):
            button.click()
            page.locator("#reset-request-title" if success else '[role=alert]').first.wait_for()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.get_by_role("button", name="Close reset request confirmation").click()
        page.get_by_role("status").first.wait_for()
        assert not errors, errors
        print(width, "passed")
        page.close()
    browser.close()
