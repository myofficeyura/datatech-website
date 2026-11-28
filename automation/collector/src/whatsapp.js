// WhatsApp söhbət qrupunu izləyir (yalnız oxuyur, heç nə göndərmir):
//   hər mesaj (kim, nə vaxt, mətn, növ), qoşulan/çıxan, qrupun tam siyahısı (hər 30 dəq.).
// Bot WhatsApp Web kimi "əlaqəli cihaz" olaraq qoşulur (Baileys). Rəsmi API deyil: ayrıca nömrə tövsiyə olunur.
import fs from "node:fs";
import path from "node:path";
import makeWASocket, {
  Browsers, DisconnectReason, fetchLatestBaileysVersion, getContentType, jidDecode, jidNormalizedUser, normalizeMessageContent, useMultiFileAuthState,
} from "baileys";
import pino from "pino";
import qrcode from "qrcode-terminal";

const KIND = {
  conversation: "text", extendedTextMessage: "text", imageMessage: "image", videoMessage: "video", ptvMessage: "video", audioMessage: "audio",
  stickerMessage: "sticker", documentMessage: "document", pollCreationMessage: "poll", pollCreationMessageV2: "poll", pollCreationMessageV3: "poll",
  reactionMessage: "reaction", contactMessage: "contact", contactsArrayMessage: "contact", locationMessage: "location", liveLocationMessage: "location", eventMessage: "event",
};
const SKIP = new Set(["protocolMessage", "senderKeyDistributionMessage", "pollUpdateMessage", "keepInChatMessage", "pinInChatMessage", "encReactionMessage", "callLogMesssage"]);

const userOf = (jid) => jidDecode(jid || "")?.user || "";
const digits = (s) => String(s || "").replace(/\D/g, "");
const toNum = (t) => (typeof t === "number" ? t : t && typeof t.toNumber === "function" ? t.toNumber() : Number(t?.low ?? t ?? 0));

function parse(message) {
  const c = normalizeMessageContent(message);
  const type = getContentType(c);
  if (!type || SKIP.has(type)) return null;
  const inner = c[type] || {};
  const text = typeof inner === "string" ? inner : inner.text || inner.caption || inner.name || inner.displayName || "";
  const kind = KIND[type] || "other";
  if (kind === "reaction" && !text) return null; // reaksiya geri götürülüb
  const ctx = inner.contextInfo;
  return { kind, text: String(text || ""), reply: Boolean(ctx?.quotedMessage), mentions: ctx?.mentionedJid?.length || 0 };
}

export async function startWhatsApp({ env, queue, log, dataDir }) {
  const authDir = path.join(dataDir, "whatsapp-auth");
  const groupFile = path.join(dataDir, "whatsapp-group.json");
  const invite = String(env.WA_GROUP_INVITE || "").trim().replace(/^.*chat\.whatsapp\.com\//, "").replace(/[?#/].*$/, "");
  let groupId = String(env.WA_GROUP_ID || "").trim() || null;
  if (!groupId) try { groupId = JSON.parse(fs.readFileSync(groupFile, "utf8")).id || null; } catch { /* yoxdur */ }
  const state = { connected: false, group: "", groupId, startedAt: Date.now(), msgs: 0, loggedOut: false };
  let sock = null, timers = [], pairingAsked = false, pendingHistory = [];

  async function pnOf(jid, alt) {
    if (!jid) return "";
    if (jid.endsWith("@s.whatsapp.net")) return userOf(jid);
    if (alt && alt.endsWith("@s.whatsapp.net")) return userOf(alt);
    if (jid.endsWith("@lid")) {
      try { const pn = await sock?.signalRepository?.lidMapping?.getPNForLID?.(jid); if (pn) return userOf(pn); } catch { /* naməlum */ }
    }
    return "";
  }
  async function person(jid, alt, name) {
    const id = jidNormalizedUser(jid || "");
    const pn = await pnOf(id, alt);
    const lid = id.endsWith("@lid") ? userOf(id) : alt && alt.endsWith("@lid") ? userOf(alt) : "";
    return { id, ...(pn ? { pn } : {}), ...(lid ? { lid } : {}), ...(name ? { name } : {}) };
  }

  async function handle(m) {
    if (!groupId || m?.key?.remoteJid !== groupId || !m.message) return;
    const p = parse(m.message); if (!p) return;
    const own = Boolean(m.key.fromMe);
    const jid = m.key.participant || m.participant || (own ? sock?.user?.id : "");
    if (!jid) return;
    const sender = await person(jid, m.key.participantAlt, m.pushName || (own ? sock?.user?.name : ""));
    queue.push({ type: "msg", id: m.key.id, at: toNum(m.messageTimestamp) * 1000 || Date.now(), sender, ...p });
    state.msgs++;
  }

  async function snapshot() {
    if (!groupId || !sock) return;
    try {
      const md = await sock.groupMetadata(groupId);
      const people = [];
      for (const p of md.participants || []) {
        const pn = digits(userOf(p.phoneNumber)) || (await pnOf(p.id));
        const lid = p.lid ? userOf(p.lid) : p.id.endsWith("@lid") ? userOf(p.id) : "";
        people.push({ id: p.id, ...(pn ? { pn } : {}), ...(lid ? { lid } : {}), ...(p.notify ? { name: p.notify } : {}), admin: Boolean(p.admin) });
      }
      state.group = md.subject; state.size = md.size || people.length;
      queue.push({ type: "group", id: md.id, name: md.subject, size: md.size || people.length, people, at: Date.now() });
    } catch (e) { log(`[whatsapp] qrup siyahısı alınmadı: ${e.message}`); }
  }

  async function resolveGroup() {
    if (!groupId && invite) {
      try { const info = await sock.groupGetInviteInfo(invite); groupId = info.id; log(`[whatsapp] Qrup tapıldı: ${info.subject}`); }
      catch (e) { log(`[whatsapp] Dəvət linki oxunmadı (${e.message}). WA_GROUP_INVITE-i yoxla.`); }
    }
    const all = await sock.groupFetchAllParticipating().catch(() => ({}));
    if (!groupId) {
      log("[whatsapp] Qrup göstərilməyib. .env faylına WA_GROUP_INVITE (dəvət linki) və ya WA_GROUP_ID yaz. Bu nömrənin qrupları:");
      for (const g of Object.values(all)) log(`   ${g.subject}  →  WA_GROUP_ID=${g.id}`);
      return false;
    }
    if (!all[groupId]) {
      if (env.WA_AUTO_JOIN === "1" && invite) {
        try { await sock.groupAcceptInvite(invite); log("[whatsapp] Bot dəvət linki ilə qrupa qoşuldu."); }
        catch (e) { log(`[whatsapp] Qrupa qoşulmaq alınmadı: ${e.message}`); return false; }
      } else { log("[whatsapp] Bu nömrə qrupda deyil. Nömrəni qrupa əlavə et və ya .env-də WA_AUTO_JOIN=1 yaz."); return false; }
    }
    state.groupId = groupId;
    try { fs.writeFileSync(groupFile, JSON.stringify({ id: groupId })); } catch { /* vacib deyil */ }
    return true;
  }

  async function connect() {
    const { state: auth, saveCreds } = await useMultiFileAuthState(authDir);
    let version; try { ({ version } = await fetchLatestBaileysVersion({ signal: AbortSignal.timeout(8000) })); } catch { /* standart versiya */ }
    sock = makeWASocket({
      auth, version, logger: pino({ level: env.WA_DEBUG ? "debug" : "silent" }), browser: Browsers.ubuntu("DataTech Analytics"),
      markOnlineOnConnect: false, syncFullHistory: false, generateHighQualityLinkPreview: false,
    });
    sock.ev.on("creds.update", saveCreds);
    sock.ev.on("connection.update", async (u) => {
      if (u.qr) {
        if (env.WA_PAIR_PHONE && !pairingAsked) {
          pairingAsked = true;
          try { const code = await sock.requestPairingCode(digits(env.WA_PAIR_PHONE)); log(`[whatsapp] Telefonda: WhatsApp → Əlaqəli cihazlar → Cihaz əlavə et → "Telefon nömrəsi ilə qoş" → kod: ${code}`); }
          catch (e) { log(`[whatsapp] Kod alınmadı (${e.message}), QR göstərilir.`); qrcode.generate(u.qr, { small: true }); }
        } else if (!env.WA_PAIR_PHONE) {
          log("[whatsapp] Bot nömrəsinin telefonunda: WhatsApp → ⋮ → Əlaqəli cihazlar → Cihaz əlavə et → bu QR-ı skan et:");
          qrcode.generate(u.qr, { small: true });
        }
      }
      if (u.connection === "open") {
        state.connected = true; state.loggedOut = false;
        log(`[whatsapp] Qoşuldu (${userOf(sock.user?.id)}).`);
        if (await resolveGroup()) {
          const backlog = pendingHistory; pendingHistory = [];
          for (const m of backlog) await handle(m).catch(() => {});
          if (backlog.length) log(`[whatsapp] Tarixçədən ${backlog.length} qeyd yoxlanıldı.`);
          await snapshot();
          timers.push(setInterval(snapshot, 30 * 60e3));
        }
      }
      if (u.connection === "close") {
        state.connected = false; timers.forEach(clearInterval); timers = [];
        const code = u.lastDisconnect?.error?.output?.statusCode;
        if (code === DisconnectReason.loggedOut) {
          state.loggedOut = true;
          log("[whatsapp] Telefondan çıxış edilib. data/whatsapp-auth qovluğunu sil və kollektoru yenidən başlat (yeni QR çıxacaq).");
          return;
        }
        const wait = code === DisconnectReason.restartRequired ? 500 : 5000;
        log(`[whatsapp] Bağlantı kəsildi (${code ?? "?"}), ${wait / 1000} san. sonra yenidən qoşulur…`);
        setTimeout(() => connect().catch((e) => log(`[whatsapp] qoşulma xətası: ${e.message}`)), wait);
      }
    });
    sock.ev.on("messages.upsert", async ({ messages }) => {
      for (const m of messages || []) await handle(m).catch((e) => log(`[whatsapp] mesaj oxunmadı: ${e.message}`));
    });
    // İlk qoşulmada WhatsApp son mesajların bir hissəsini göndərir: qrup hələ tapılmayıbsa gözləyir.
    sock.ev.on("messaging-history.set", async ({ messages }) => {
      for (const m of messages || []) { if (groupId && state.groupId) await handle(m).catch(() => {}); else if (pendingHistory.length < 30000) pendingHistory.push(m); }
    });
    sock.ev.on("group-participants.update", async (ev) => {
      if (ev.id !== groupId) return;
      const people = [];
      for (const p of ev.participants || []) people.push(typeof p === "string" ? await person(p) : await person(p.id, p.phoneNumber || p.lid, p.notify || p.name));
      queue.push({ type: "members", action: ev.action, people, at: Date.now() });
      log(`[whatsapp] ${ev.action === "add" ? "Qoşuldu" : ev.action === "remove" ? "Çıxdı" : ev.action}: ${people.length} nəfər`);
    });
  }

  await connect();
  return { state, info: () => ({ connected: state.connected, group: state.group || "", size: state.size || 0, msgs: state.msgs, loggedOut: state.loggedOut }) };
}
