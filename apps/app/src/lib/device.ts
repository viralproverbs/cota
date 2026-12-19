/**
 * The device key: a random string made once on this phone and kept in local storage. The server stores only
 * its hash, to rate-limit and to send alerts; it is not an account and identifies nobody.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY = "cota:device";
let cached: string | null = null;

function randomHex(bytes: number): string {
  const g = globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } };
  const arr = new Uint8Array(bytes);
  if (g.crypto?.getRandomValues) g.crypto.getRandomValues(arr);
  else for (let i = 0; i < bytes; i++) arr[i] = Math.floor(Math.random() * 256);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function getDeviceKey(): Promise<string> {
  if (cached) return cached;
  const stored = await AsyncStorage.getItem(KEY).catch(() => null);
  if (stored && stored.length >= 16) {
    cached = stored;
    return stored;
  }
  const fresh = randomHex(16); // 32 hex characters
  await AsyncStorage.setItem(KEY, fresh).catch(() => undefined);
  cached = fresh;
  return fresh;
}

/** "Borrar mis datos": forget the key; the server side is erased by the register-place DELETE call. */
export async function resetDeviceKey(): Promise<void> {
  cached = null;
  await AsyncStorage.removeItem(KEY).catch(() => undefined);
}

/** Alias used by the places store. */
export const clearDeviceKey = resetDeviceKey;
