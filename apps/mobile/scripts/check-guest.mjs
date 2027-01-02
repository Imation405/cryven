// Отдельный запуск с локальным API, вне обычного набора тестов.
export default { test: { include: ["scripts/guest.integration.ts"], environment: "node" } };
