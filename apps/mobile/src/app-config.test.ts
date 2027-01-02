import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Иконки — нативная часть: по воздуху их не обновить, ошибка всплывёт только на сборке EAS.
// Поэтому проверяем заранее: файлы на месте, 1024×1024, без прозрачности (её не принимает App Store).

/** Путь из app.json (относительно apps/mobile) → URL файла. */
const file = (path: string) => new URL(`../${path}`, import.meta.url);

type AppJson = {
  expo: {
    icon: string;
    android: { adaptiveIcon: { foregroundImage: string; backgroundColor: string } };
    web: { favicon: string };
  };
};

const config = (JSON.parse(readFileSync(file("app.json"), "utf8")) as AppJson).expo;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Размеры и тип цвета из заголовка PNG (IHDR — всегда первый блок). */
function pngHeader(path: string) {
  const bytes = readFileSync(file(path));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect([...bytes.subarray(0, 8)]).toEqual(PNG_SIGNATURE);
  expect(String.fromCharCode(...bytes.subarray(12, 16))).toBe("IHDR");
  return { width: view.getUint32(16), height: view.getUint32(20), colorType: bytes[25] };
}

describe("иконки в app.json", () => {
  it.each([
    ["icon", config.icon],
    ["adaptiveIcon.foregroundImage", config.android.adaptiveIcon.foregroundImage],
    ["web.favicon", config.web.favicon],
  ])("%s — PNG 1024×1024 без альфа-канала", (_name, path) => {
    // colorType 2 = RGB; 6 = RGBA
    expect(pngHeader(path)).toEqual({ width: 1024, height: 1024, colorType: 2 });
  });

  it("фон адаптивной иконки Android — цвет в формате #rrggbb", () => {
    expect(config.android.adaptiveIcon.backgroundColor).toMatch(/^#[0-9a-f]{6}$/i);
  });
});
