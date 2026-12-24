import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const config = require("../metro.config.cjs");
const appReact = require.resolve("react");

describe("mobile React resolution in the monorepo", () => {
  it("uses the app React for imports originating in hoisted native packages", () => {
    const context = {
      originModulePath: require.resolve("react-native"),
      resolveRequest() { throw new Error("must not resolve React from the workspace root"); },
    };
    expect(config.resolver.resolveRequest(context, "react", "ios")).toEqual({
      type: "sourceFile", filePath: appReact,
    });
    expect(require("react/package.json").version).toBe("19.3.0");
    expect(config.resolver.resolveRequest(context, "react/jsx-runtime", "ios").filePath)
      .toBe(require.resolve("react/jsx-runtime"));
    expect(config.resolver.resolveRequest(context, "react-dom/client", "web").filePath)
      .toBe(require.resolve("react-dom/client"));
  });

  it("delegates other packages and preserves the target platform", () => {
    const context = {
      resolveRequest(ctx, name, platform) {
        return { ctx, name, platform };
      },
    };
    expect(config.resolver.resolveRequest(context, "react-native", "ios"))
      .toEqual({ ctx: context, name: "react-native", platform: "ios" });
  });
});
