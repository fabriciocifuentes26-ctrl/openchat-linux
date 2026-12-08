from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(args=["--no-sandbox"])
    pg = b.new_page(viewport={"width": 1250, "height": 880})
    pg.goto("http://127.0.0.1:8098/", wait_until="domcontentloaded", timeout=20000)
    pg.wait_for_timeout(5000)
    pg.mouse.click(165, 281)
    pg.wait_for_timeout(3000)
    pg.screenshot(path="/tmp/opencode/shot6.png")
    b.close()
print("done")
