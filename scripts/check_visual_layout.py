"""Run with Python Playwright and Chromium against a local, disposable ledger.

Use --showcase for a static read-only build. No hosted requests or real note writes.
"""
import argparse
import shutil
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


def check_card_preferences(page):
    """Use a fresh local browser context with no hosted account."""
    edit = page.get_by_role("button", name="Customize cards").first
    buttons = page.locator(".card-dismiss:visible")
    expect(buttons.first).to_be_visible()
    names = buttons.evaluate_all("els => els.map(el => el.ariaLabel.slice(5))")
    def expect_order(titles):
        expect(buttons).to_have_count(len(titles))
        for index, title in enumerate(titles):
            expect(buttons.nth(index)).to_have_attribute("aria-label", "Hide " + title)

    edit.click()
    dialog = page.locator("dialog[open]")
    assert dialog.locator("label").all_inner_texts()[:len(names)] == names
    # Move a visible sibling using the keyboard. Cancel must discard the draft.
    move = dialog.locator('button[aria-label$=" down"][aria-disabled="false"]').first
    move.press("Enter")
    changed = dialog.locator("label").all_inner_texts()[:len(names)]
    assert changed != names
    dialog.get_by_text("Cancel", exact=True).click()
    edit.click()
    assert dialog.locator("label").all_inner_texts()[:len(names)] == names
    move.click()
    dialog.get_by_text("Save", exact=True).click()
    expect_order(changed)
    hide = page.get_by_role("button", name="Hide " + names[0], exact=True)
    page.mouse.move(0, 0)
    expect(hide).to_have_css("opacity", "0")
    expect(hide).to_have_css("pointer-events", "none")
    hide.focus()
    page.keyboard.press("Shift+Tab")
    page.keyboard.press("Tab")
    expect(hide).to_have_css("opacity", "1")
    hide.blur()
    hide.locator("..").hover()
    expect(hide).to_have_css("opacity", "1")
    hide.click()
    expect(hide).to_have_count(0)
    page.reload(wait_until="domcontentloaded")
    edit.click()
    box = dialog.get_by_role("checkbox", name=names[0], exact=True)
    expect(box).not_to_be_checked()
    box.check()
    dialog.get_by_text("Save", exact=True).click()
    expect(hide).to_be_visible()
    expect_order(changed)
    edit.click()
    dialog.get_by_text("Reset order", exact=True).click()
    dialog.get_by_text("Save", exact=True).click()
    expect_order(names)


def check(browser, port, showcase):
    page = browser.new_page(reduced_motion="reduce", service_workers="block")
    expect.set_options(timeout=15000)
    page.set_default_timeout(30000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    notes_available = False

    def intercept(route):
        request = route.request
        url = urlsplit(request.url)
        if url.hostname not in {"127.0.0.1", "localhost"}:
            return route.abort()
        if url.path == "/api/notes":
            headers = {"Access-Control-Allow-Origin": request.headers.get("origin", "*"),
                       "Access-Control-Allow-Credentials": "true",
                       "Access-Control-Allow-Headers": "*",
                       "Access-Control-Allow-Methods": "GET, PUT, OPTIONS"}
            if request.method == "GET":
                if not notes_available:
                    return route.fulfill(status=503, headers=headers, json={})
            return route.fulfill(headers=headers, json={"note": "Existing note", "reads": {}})
        return route.continue_()

    page.route("**/*", intercept)
    for path in ("", "stats", "rankings", "analytics", "read-queue", "tier-list"):
        page.goto(f"http://127.0.0.1:{port}/{path}", wait_until="domcontentloaded", timeout=90000)
        expect(page.locator("main h1:visible").first).to_be_visible()
        page.wait_for_load_state("networkidle")
        expect(page.locator("html")).to_have_attribute("data-motion", "reduce")
        if showcase:
            expect(page.get_by_text("Customize cards", exact=True)).to_have_count(0)
            expect(page.locator(".card-dismiss")).to_have_count(0)
        elif path in ("", "analytics"):
            if not path:
                # Wait for the second, streamed section before taking the order snapshot.
                expect(page.locator(".home-glimpses .card-dismiss").first).to_be_visible(timeout=45000)
            check_card_preferences(page)
        for width in (320, 390, 1024, 1366):
            page.set_viewport_size({"width": width, "height": 844})
            for scale in (100, 125):
                page.evaluate("s => document.documentElement.style.fontSize = s + '%'", scale)
                overflow = page.evaluate("document.documentElement.scrollWidth - innerWidth")
                assert overflow <= 1, (path, width, scale, overflow)
        if not path:
            # The home screen: the Reading panel leads; the wordmark lands here.
            expect(page.get_by_role("heading", name="Your library")).to_be_visible()
            page.goto(f"http://127.0.0.1:{port}/stats")
            page.locator(".ledger-mark:visible").click()
            page.wait_for_url(f"http://127.0.0.1:{port}/")
        print(path or "Home", "layout passed")

    page.evaluate("document.documentElement.style.fontSize = ''")
    book = page.locator('.tier-wall-item[role="button"]').first
    book.focus()
    page.keyboard.press("Enter")
    dialog = page.get_by_role("dialog").last
    expect(dialog).to_be_visible()
    notes = dialog.locator("textarea[aria-label^='Notes on']")
    if not showcase:
        retry = dialog.get_by_role("button", name="Retry", exact=True)
        expect(retry).to_be_visible()
        expect(notes).to_have_count(0)
        notes_available = True
        retry.click()
        expect(notes).to_have_value("Existing note")
        notes.fill("Edited note")
        dialog.get_by_role("button", name="Save note").click()
        expect(dialog.get_by_text("✓ Saved", exact=True)).to_be_visible()
    else:
        expect(notes).to_have_count(0)
    page.keyboard.press("Escape")
    expect(dialog).not_to_be_visible()
    page.context.set_offline(True)
    notice = page.get_by_text("You’re offline.", exact=False)
    expect(notice).to_be_visible()
    page.context.set_offline(False)
    expect(notice).to_have_count(0)
    assert not errors, errors
    print("Keyboard, notes access and connectivity passed")
    page.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", required=True, type=int)
    parser.add_argument("--showcase", action="store_true")
    args = parser.parse_args()
    with sync_playwright() as playwright:
        chromium = playwright.chromium.launch(executable_path=shutil.which("chromium"))
        check(chromium, args.port, args.showcase)
        chromium.close()
