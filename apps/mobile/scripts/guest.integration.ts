import { expect, it } from "vitest";
import { openGuest } from "../src/api/session";

it("локальный API сохраняет доступ к каталогу после обновления сессии", async () => {
  const session = await openGuest({ platform: "ios", app_version: "dev" });
  try {
    const before = await session.manifest();
    await session.refresh();
    const after = await session.manifest();
    expect(after.content_version).toBe(before.content_version);
    expect(after.lessons).toBeInstanceOf(Array);
    expect(after.scenarios).toBeInstanceOf(Array);
  } finally { await session.logout(); }
}, 35000);
