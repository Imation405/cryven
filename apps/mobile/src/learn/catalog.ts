import { openGuest } from "../api/session";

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
