/**
 * What the display proxy removes before anything reaches a browser. Kept apart from the server so
 * it can be tested without opening a port.
 */

/** Fields of a unit the board never draws; removing them keeps addresses and prompts off the wire. */
export const UNIT_DROP = ["lanIp", "conversations", "llmApiKeyPorts", "ssh", "macAddress", "detectedMacAddress"];

/** Gateway fields that name an address or a credential state. */
export const GATEWAY_DROP = ["url", "tokenConfigured", "source"];

/** Rewrite one live-snapshot message; returns null when it is not JSON. */
export function sanitizeSnapshot(text) {
  let msg;
  try {
    msg = JSON.parse(text);
  } catch {
    return null;
  }
  if (!msg || !Array.isArray(msg.sparks)) return text;
  for (const unit of msg.sparks) for (const key of UNIT_DROP) delete unit[key];
  return JSON.stringify(msg);
}

/** Rewrite an API body; only the gateway list needs it. */
export function sanitizeApi(pathname, bodyText) {
  if (pathname !== "/api/site-gateways") return bodyText;
  try {
    const data = JSON.parse(bodyText);
    for (const g of data.gateways || []) for (const key of GATEWAY_DROP) delete g[key];
    return JSON.stringify(data);
  } catch {
    return bodyText;
  }
}
