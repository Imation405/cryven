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

it("повторное открытие с сохранённым refresh восстанавливает того же гостя", async () => {
  let saved: string | null = null;
  const store = {
    read: async () => saved,
    write: async (value: string) => { saved = value; },
    clear: async () => { saved = null; },
  };
  const device = { platform: "ios", app_version: "dev" } as const;
  const first = await openGuest(device, fetch, store);
  const before = await first.manifest();
  const previous = await store.read();
  const second = await openGuest(device, fetch, store);
  try {
    expect(Boolean(previous && previous !== await store.read())).toBe(true);
    expect((await second.manifest()).content_version).toBe(before.content_version);
  } finally { await second.logout(); }
  expect(await store.read()).toBeNull();
}, 45000);
