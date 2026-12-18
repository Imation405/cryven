import type { Scenario } from "@cryven/netsim";

/** Адреса интерфейсов из стартовых конфигураций: для подписей на схеме. */
export type IfaceAddresses = Record<string, Record<string, string>>; // device → iface → "10.0.1.1/24"

function maskToPrefix(mask: string): number | null {
  const parts = mask.split(".").map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return null;
  const bits = parts.map((p) => p.toString(2).padStart(8, "0")).join("");
  return /^1*0*$/.test(bits) ? bits.indexOf("0") === -1 ? 32 : bits.indexOf("0") : null;
}

/**
 * Хост: {ip: "10.0.1.10/24"} — адрес единственного интерфейса (firstIface).
 * CLI: пары `interface X` / ` ip address A M`. Остальные команды игнорируются.
 */
export function addressesFromScenario(
  scenario: Scenario,
  firstIface: (device: string) => string | undefined,
): IfaceAddresses {
  const out: IfaceAddresses = {};
  for (const [device, cfg] of Object.entries(scenario.configs)) {
    const map: Record<string, string> = {};
    if ("ip" in cfg) {
      const iface = firstIface(device);
      if (iface) map[iface] = cfg.ip;
    } else {
      let current: string | undefined;
      for (const raw of cfg.cli) {
        const line = raw.trim();
        const ifm = /^interface\s+(\S+)$/i.exec(line);
        if (ifm) {
          current = ifm[1];
          continue;
        }
        const ipm = /^ip address\s+(\S+)\s+(\S+)$/i.exec(line);
        if (ipm && current) {
          const prefix = maskToPrefix(ipm[2]!);
          map[current] = prefix === null ? ipm[1]! : `${ipm[1]}/${prefix}`;
        }
      }
    }
    out[device] = map;
  }
  return out;
}
