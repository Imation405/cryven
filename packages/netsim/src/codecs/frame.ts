// decodeFrame: кадр → слои для инспектора. Ошибка только если не разобран даже Ethernet;
// дальше неразборчивое остаётся слоем data с объяснением в error.

import { bytesToHex } from "../hex";
import type { FieldInfo, Layer, Result, DecodedFrame } from "../types";
import { decodeArp } from "./arp";
import { field, type Decoded } from "./codec";
import { decodeEthernet } from "./ethernet";
import { decodeIcmp } from "./icmp";
import { decodeIpv4 } from "./ipv4";

function rawLayer(protocol: "data" | "padding", offset: number, bytes: Uint8Array, error?: string, embedded = false): Layer {
  const fields: FieldInfo[] = [field(protocol, 0, bytes.length * 8, bytesToHex(bytes), `${bytes.length} bytes`)];
  return { protocol, offset, length: bytes.length, fields, ...(error ? { error } : {}), ...(embedded ? { embedded } : {}) };
}

function layer(protocol: Layer["protocol"], offset: number, d: Decoded<unknown>, embedded: boolean): Layer {
  return {
    protocol, offset, length: d.headerLength, fields: d.info,
    ...(d.checksumOk !== undefined ? { checksumOk: d.checksumOk } : {}),
    ...(embedded ? { embedded } : {}),
  };
}

/** IPv4 и то, что внутри. embedded — копия пакета внутри ICMP-ошибки (может быть обрезана). */
function pushIpv4(layers: Layer[], bytes: Uint8Array, offset: number, embedded: boolean): number {
  const ip = decodeIpv4(bytes, { allowTruncated: embedded });
  if (!ip.ok) {
    layers.push(rawLayer("data", offset, bytes, ip.error, embedded));
    return bytes.length;
  }
  const v = ip.value;
  layers.push(layer("ipv4", offset, v, embedded));
  let pos = v.headerLength;
  const truncated = (v.fields.totalLength ?? 0) > bytes.length;
  if (v.next === "icmp") {
    const icmp = decodeIcmp(v.payload, { complete: !v.fields.flags.mf && !truncated });
    if (icmp.ok) {
      layers.push(layer("icmp", offset + pos, icmp.value, embedded));
      pos += icmp.value.headerLength;
      const rest = icmp.value.payload;
      if (icmp.value.next === "ipv4" && !embedded && rest.length > 0) {
        pos += pushIpv4(layers, rest, offset + pos, true);
      } else if (rest.length > 0) {
        layers.push(rawLayer("data", offset + pos, rest, undefined, embedded));
        pos += rest.length;
      }
    } else {
      layers.push(rawLayer("data", offset + pos, v.payload, icmp.error, embedded));
      pos += v.payload.length;
    }
  } else if (v.payload.length > 0) {
    const why = v.fields.fragmentOffset > 0 ? "фрагмент IPv4 не с начала: заголовка следующего протокола нет" : undefined;
    layers.push(rawLayer("data", offset + pos, v.payload, why, embedded));
    pos += v.payload.length;
  }
  return pos;
}

export function decodeFrame(bytes: Uint8Array): Result<DecodedFrame> {
  const eth = decodeEthernet(bytes);
  if (!eth.ok) return eth;
  const layers: Layer[] = [layer("ethernet", 0, eth.value, false)];
  let pos = eth.value.headerLength;
  const payload = eth.value.payload;
  if (eth.value.next === "arp") {
    const arp = decodeArp(payload);
    if (arp.ok) {
      layers.push(layer("arp", pos, arp.value, false));
      pos += arp.value.headerLength;
    } else {
      layers.push(rawLayer("data", pos, payload, arp.error));
      pos = bytes.length;
    }
  } else if (eth.value.next === "ipv4") {
    pos += pushIpv4(layers, payload, pos, false);
  } else if (payload.length > 0) {
    layers.push(rawLayer("data", pos, payload));
    pos = bytes.length;
  }
  if (pos < bytes.length) layers.push(rawLayer("padding", pos, bytes.subarray(pos)));
  return { ok: true, value: { layers } };
}
