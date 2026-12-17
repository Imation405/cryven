import { describe, expect, it } from "vitest";
import { TRAINERS_VERSION } from "./index";

describe("@cryven/trainers", () => {
  it("пакет подключается", () => {
    expect(TRAINERS_VERSION).toBe("0.0.0");
  });
});
