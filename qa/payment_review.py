"""Run local Next with NEXT_PUBLIC_API_URL=http://127.0.0.1:3240/api on port 3240."""
from playwright.sync_api import sync_playwright, expect
from urllib.parse import urlparse

base = 'http://127.0.0.1:3240'
row = dict(store="Market", id="b"*24, status="REFUNDED", subtotal_cents=700,
           tax_cents=0, delivery_cents=0, discount_cents=0, total_cents=700, refunded_cents=700)
payment = dict(id="a"*24, issues=[], captured_cents=700, refunded_cents=700,
               remaining_cents=0, suppliers=[row], method="PICKUP")


def test(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 900})
    page.add_init_script("localStorage.setItem('x-auth-token','fixture')")
    deny = False

    def guard(route):
        req = route.request
        url = urlparse(req.url)
        if not req.url.startswith(base+'/'):
            return route.abort()
        if url.path == '/api/order/payment-review':
            assert req.method == 'GET'
            if deny:
                return route.fulfill(status=403, json={})
            if url.query:
                assert url.query == "before=" + payment['id']
                return route.fulfill(json=dict(payments=[dict(payment,issues=['Refund totals differ'],remaining_cents=None)]))
            return route.fulfill(json=dict(payments=[payment],next=payment["id"]))
        if url.path.startswith('/api/'):
            return route.fulfill(json={})
        return route.continue_() if req.method == 'GET' else route.abort()

    page.route("**/*",guard)
    page.goto(base + '/admin/payments',wait_until="domcontentloaded",timeout=90000)
    page.locator('summary').click()
    expect(page.get_by_text('Market · refunded')).to_be_visible()
    expect(page.locator("article").get_by_text("$7.00").first).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.get_by_text('Older payments').click()
    expect(page.get_by_text("Refund totals differ")).to_be_visible()
    expect(page.locator('dd').nth(2)).to_have_text('—')
    deny = True
    page.get_by_text('Show latest').click()
    expect(page.get_by_text("Platform administrator access required.")).to_be_visible()
    expect(page.locator('article')).to_have_count(0)
    print("Payment review passed",width)
    page.close()


with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium')
    for width in [1380,390]:
        test(browser,width)
    browser.close()
