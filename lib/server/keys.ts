// Qoşulma açarları: hər mənbənin (Google Sheets skripti, WhatsApp/Discord kollektoru) öz gizli açarı var.
// Açarlar `auto_config/keys` sənədində saxlanır (yalnız server oxuyur). Admin paneli açarı yeniləyə bilər:
// köhnə açar dərhal işləməz olur.
import { randomBytes, timingSafeEqual } from "crypto";
import { db } from "./admin";

export const KEY_SOURCES = ["sheets", "whatsapp", "discord"] as const;
export type KeySource = (typeof KEY_SOURCES)[number];

let cache: { at: number; keys: Record<string, string> } | null = null;
const newKey = (s: string) => `dt_${s}_${randomBytes(18).toString("base64url")}`;

export async function getKeys(create = false): Promise<Record<string, string>> {
  if (cache && Date.now() - cache.at < 60_000) return cache.keys;
  const ref = db().doc("auto_config/keys");
  const snap = await ref.get();
  const keys = (snap.data() || {}) as Record<string, string>;
  if (create) {
    let changed = false;
    for (const s of KEY_SOURCES) if (!keys[s]) { keys[s] = newKey(s); changed = true; }
    if (changed) await ref.set(keys, { merge: true });
  }
  cache = { at: Date.now(), keys };
  return keys;
}

export async function rotateKey(source: KeySource) {
  const key = newKey(source);
  await db().doc("auto_config/keys").set({ [source]: key }, { merge: true });
  cache = null;
  return key;
}

export async function checkKey(source: string, key: string): Promise<boolean> {
  if (!key || !(KEY_SOURCES as readonly string[]).includes(source)) return false;
  const want = (await getKeys())[source];
  if (!want) return false;
  const a = Buffer.from(want), b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}
