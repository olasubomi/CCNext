"""Use the shipping_mobile.py build with the web server on port 3218. All API responses are mocked."""

from playwright.sync_api import sync_playwright
from urllib.parse import urlparse
import os

store = "a" * 24
access = dict(canEditProfile=True, canManageStaff=True)


def mock(r):
    u = urlparse(r.request.url)
    if u.netloc not in ("127.0.0.1:3217", "127.0.0.1:3218"):
        return r.abort()
    if not u.path.startswith("/api/"):
        return r.continue_()
    if u.path.endswith("/manage/" + store + "/supplier-leads"):
        assert access["shippingOverview"].get("leadStorage")
        if r.request.method == "GET":
            return r.fulfill(json=saved)
        assert r.request.method == "PUT"
        payload = r.request.post_data_json
        assert set(payload) == {"revision", "leads"}
        if save_error:
            return r.fulfill(status=save_error, json={})
        assert payload["revision"] == saved["revision"]
        saved.update(revision=saved["revision"] + 1, leads=payload["leads"])
        return r.fulfill(json={"revision": saved["revision"]})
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
            page.get_by_text("Demo market", exact=True).first.wait_for()
            panel = page.locator('section[aria-labelledby="shipping-overview"]')
            if enabled: page.get_by_role("button", name="Shipping", exact=True).click()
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
                directory = page.locator("section[data-hj-suppress]")
                page.get_by_role("button", name="Supplier directory", exact=True).click()
                directory.get_by_label("Supplier", exact=True).fill("Test seller")
                directory.get_by_label("Product", exact=True).fill("Cups")
                directory.get_by_text("Add lead", exact=True).click()
                upload = directory.locator("input[type=file]")
                csv = dict(
                    name="leads.csv",
                    mimeType="text/csv",
                    buffer=b"Supplier,Product\nTest seller,Cups\nNew seller,Soap",
                )
                upload.set_input_files(csv)
                directory.get_by_text("1 ready · 1 skipped").wait_for(timeout=5000)
                directory.get_by_text("Cancel", exact=True).click()
                upload.set_input_files(csv)
                directory.get_by_text("Import valid leads").click()
                directory.get_by_text("Supplier directory · 2 leads").wait_for()
                with page.expect_download() as download:
                    directory.get_by_text("Download all leads as CSV").click()
                assert download.value.path().read_text().count("Unverified") == 2
                assert directory.evaluate("e=>e.scrollWidth<=e.clientWidth")
                if os.getenv("LEAD_TEST_XLSX"):
                    upload.set_input_files(os.environ["LEAD_TEST_XLSX"])
                    directory.get_by_text("11 ready · 1 skipped").wait_for(timeout=7000)
            else:
                assert not page.get_by_text("Supplier directory", exact=False).count()
        saved = {"revision": 0, "leads": []}
        save_error = 0
        access["shippingOverview"] = dict(store=store, state="UNSET", leadStorage=True)
        page.reload(wait_until="networkidle")
        directory = page.locator("section[data-hj-suppress]")
        page.get_by_role("button", name="Supplier directory", exact=True).click()
        directory.get_by_label("Supplier", exact=True).fill("Private demo")
        directory.get_by_label("Product", exact=True).fill("Rice")
        directory.get_by_text("Add lead", exact=True).click()
        save = directory.get_by_text("Save private list", exact=True)
        save.click()
        directory.get_by_text("Saved version 1").wait_for(timeout=5000)
        assert saved["leads"][0]["supplier"] == "Private demo"
        page.reload(wait_until="networkidle")
        page.get_by_role("button", name="Supplier directory", exact=True).click()
        directory.get_by_text("Private demo", exact=True).wait_for()
        directory.get_by_label("Supplier", exact=True).fill("Other demo")
        directory.get_by_label("Product", exact=True).fill("Cups")
        directory.get_by_text("Add lead", exact=True).click()
        save_error = 500
        save.click()
        directory.get_by_text("Save not confirmed", exact=False).wait_for()
        assert directory.get_by_text("Other demo", exact=True).is_visible()
        save_error = 409
        save.click()
        directory.get_by_text("The saved list changed", exact=False).wait_for()
        assert save.is_disabled()
        assert directory.get_by_text("Download all leads as CSV").is_enabled()
        page.once("dialog", lambda d: d.accept())
        directory.get_by_text("Reload saved list", exact=True).click()
        directory.get_by_text("Saved version 1").wait_for()
        assert directory.get_by_text("Other demo", exact=True).count() == 0
        directory.get_by_text("Remove from list", exact=True).click()
        save_error = 403
        save.click()
        page.get_by_text(
            "Supplier directory access is unavailable", exact=False
        ).wait_for()
        assert not directory.count()
        print(
            w, "save, reopen, failed save, conflict, reload and revoked access passed"
        )
    b.close()
