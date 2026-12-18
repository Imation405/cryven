// Веб: Skia рисует через CanvasKit (WebAssembly) — загружаем его до первого экрана.
import { LoadSkiaWeb } from "@shopify/react-native-skia/lib/module/web";
import { registerRootComponent } from "expo";

// canvaskit.wasm лежит в корне сайта (public/), а не рядом со скриптом.
void LoadSkiaWeb({ locateFile: (file) => `/${file}` }).then(async () => {
  const { default: App } = await import("./src/App");
  registerRootComponent(App);
});
