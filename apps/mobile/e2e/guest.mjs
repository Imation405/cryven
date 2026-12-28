// После export:web: node e2e/guest.mjs (внешний Playwright, без зависимости приложения).
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const { chromium } = await import(process.env.CRYVEN_PLAYWRIGHT || "playwright-core");
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 760 }, colorScheme: "dark" });
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on("pageerror", e => { errors.push(e.message); console.error(e.message); });
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== "https://cryven.test") return route.abort();
    const path = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
    const mime = { js: "text/javascript", wasm: "application/wasm", html: "text/html", png: "image/png" };
    await route.fulfill({ body: await readFile(new URL("../dist/" + path, import.meta.url)), contentType: mime[path.split(".").pop()] });
  });
  const button = name => page.getByRole("button", { name, exact: true });
  const click = name => button(name).click();
  const see = text => page.getByText(text, { exact: true }).waitFor();
  await page.goto("https://cryven.test");
  await click("Начать без регистрации");
  await click("Подготовиться к CCNA");
  await click("Дальше");
  await page.getByRole("textbox").fill("31.02.2030");
  assert(await button("Дальше").isDisabled());
  await page.getByRole("textbox").fill("");
  await click("Дальше");
  await click("5 мин");
  await click("Открыть путь");
  assert(await button("3. Как выбирается шлюз").isDisabled());
  await click("Начать урок");
  await click("Дальше");
  await click("Открыть симуляцию");
  await click("К уроку");
  assert.equal(await button("Дальше").count(), 0);
  await page.reload();
  await click("Продолжить");
  await click("Открыть симуляцию");
  await page.getByText(/Событие 30 из 30/).waitFor({ timeout: 30000 });
  await click("Готово · К уроку");
  await see("Симуляция пройдена");
  await click("Дальше");
  await see("План на сегодня выполнен");
  await click("Продолжить");
  await click("Дальше");
  await click("00:00:00:00:00:00");
  await see("Попробуйте ещё раз");
  await click("ff:ff:ff:ff:ff:ff — широковещательный адрес");
  await see("Верно");
  const action = await button("Дальше").boundingBox();
  assert(action && action.y + action.height <= page.viewportSize().height);
  await click("Дальше");
  for (let i = 1; i <= 3; i++) {
    await see("Карточка " + i + " из 3");
    await click("Показать ответ");
    if (i === 2) {
      await page.reload();
      await click("Продолжить");
      await see("Карточка 2 из 3");
      await see("Дальше");
    }
    await click(i === 3 ? "Завершить повторение" : "Дальше");
  }
  await page.reload();
  await see("Урок и повторение пройдены");
  assert.deepEqual(errors, []);
  console.log("Guest path passed");
} finally {
  await browser.close();
}
