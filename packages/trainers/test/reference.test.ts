// Сначала проверяем сам эталонный расчёт на примерах из учебных задач.
import { describe, expect, it } from "vitest";
import { bitsFor, fromBase, invert, maskLen, plus, refBroadcast, refMask, refNetwork, toBase } from "./reference";

describe("эталонный расчёт", () => {
  it.each([
    ["192.168.10.77", 26, "192.168.10.64", "192.168.10.127"],
    ["172.16.45.14", 20, "172.16.32.0", "172.16.47.255"],
    ["10.1.2.3", 8, "10.0.0.0", "10.255.255.255"],
    ["200.100.50.25", 30, "200.100.50.24", "200.100.50.27"],
    ["130.45.200.1", 13, "130.40.0.0", "130.47.255.255"],
  ])("%s/%i → сеть %s, broadcast %s", (a, p, net, bc) => {
    expect(refNetwork(a, p)).toBe(net);
    expect(refBroadcast(a, p)).toBe(bc);
  });

  it("маски, wildcard, сложение", () => {
    expect(refMask(0)).toBe("0.0.0.0");
    expect(refMask(19)).toBe("255.255.224.0");
    expect(refMask(32)).toBe("255.255.255.255");
    expect(maskLen("255.255.252.0")).toBe(22);
    expect(maskLen("255.0.255.0")).toBeNull();
    expect(invert("255.255.248.0")).toBe("0.0.7.255");
    expect(plus("10.0.0.255", 1)).toBe("10.0.1.0");
    expect(plus("10.0.1.0", -1)).toBe("10.0.0.255");
    expect(bitsFor(5)).toBe(3);
    expect(bitsFor(64)).toBe(6);
  });

  it("системы счисления", () => {
    expect(fromBase("10101100", 2)).toBe(172);
    expect(fromBase("ac", 16)).toBe(172);
    expect(toBase(172, 2, 8)).toBe("10101100");
    expect(toBase(10, 16, 4)).toBe("000A");
    expect(toBase(0, 2, 8)).toBe("00000000");
  });
});
