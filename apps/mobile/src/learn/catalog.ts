// Проверка в симуляторе. Отдельная сессия без доступа к локальному прогрессу.
export async function checkCatalog(platform: "ios" | "android", request = fetch) {
  const host = platform === "android" ? "10.0.2.2" : "127.0.0.1";
  async function call(path: string, init: RequestInit) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await request(`http://${host}:18763/v1/${path}`, { ...init, signal: controller.signal });
      if (!response.ok) throw new Error("API " + response.status);
      return response.status === 204 ? null : await response.json();
    } finally {
      clearTimeout(timer);
    }
  }
  const post = (body: object): RequestInit => ({
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const guest = await call("auth/guest", post({ device: { platform, app_version: "dev" } }));
  const tokens = guest?.tokens;
  if (guest?.user?.is_guest !== true || typeof tokens?.access_token !== "string" ||
      !tokens.access_token || typeof tokens.refresh_token !== "string" || !tokens.refresh_token) {
    throw new Error("Invalid guest session");
  }
  try {
    const data = await call("content/manifest", { headers: { Authorization: "Bearer " + tokens.access_token } });
    if (!Array.isArray(data?.lessons) || !Array.isArray(data.scenarios)) throw new Error("Invalid manifest");
    return { lessons: data.lessons.length as number, scenarios: data.scenarios.length as number };
  } finally {
    await call("auth/logout", post({ refresh_token: tokens.refresh_token }));
  }
}
