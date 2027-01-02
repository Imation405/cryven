import { closeStoredGuest, openGuest } from "../api/session";

// Проверка в симуляторе не использует локальный прогресс.
export async function checkCatalog(platform: "ios" | "android", request = fetch) {
  const session = await openGuest({ platform, app_version: "dev" }, request);
  try {
    const data = await session.manifest();
    if (!Array.isArray(data?.lessons) || !Array.isArray(data.scenarios)) throw new Error("Invalid manifest");
    return { lessons: data.lessons.length, scenarios: data.scenarios.length };
  } finally {
    await session.logout();
  }
}

// Одна очередь на тестовое хранилище, включая повторное открытие профиля.
let pending = Promise.resolve();
export function savedCatalog(platform: "ios" | "android", logout = false) {
  const operation = pending.then(async () => {
    const { localVault } = await import("../api/vault");
    if (logout) return closeStoredGuest({ platform, app_version: "dev" }, localVault);
    const session = await openGuest({ platform, app_version: "dev" }, fetch, localVault);
    const data = await session.manifest();
    return { lessons: data.lessons.length, scenarios: data.scenarios.length };
  });
  pending = operation.then(() => {}, () => {});
  return operation;
}
