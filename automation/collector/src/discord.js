// Discord serverini izləyir: mesajlar, qoşulan/çıxan üzvlər, üzv sayı.
// discord.com/developers → Bot → "Message Content Intent" və "Server Members Intent" açıq olmalıdır.
import { Client, Events, GatewayIntentBits } from "discord.js";

export async function startDiscord({ env, queue, log }) {
  const only = String(env.DISCORD_GUILD_ID || "").trim();
  const ok = (g) => g && (!only || g.id === only);
  const state = { connected: false, guilds: 0, msgs: 0 };
  const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildMembers] });

  client.on(Events.MessageCreate, (m) => {
    if (!ok(m.guild) || m.author?.bot) return;
    const files = m.attachments?.size || 0;
    queue.push({
      type: "msg", id: m.id, at: m.createdTimestamp, text: m.content || "", kind: m.content ? "text" : files ? "image" : m.stickers?.size ? "sticker" : "other",
      sender: { id: m.author.id, name: m.member?.displayName || m.author.globalName || m.author.username, username: m.author.username },
      reply: Boolean(m.reference?.messageId), mentions: m.mentions?.users?.size || 0, channel: m.channel?.name || "",
    });
    state.msgs++;
  });
  const member = (action) => (mem) => {
    if (!ok(mem.guild) || mem.user?.bot) return;
    queue.push({ type: "members", action, people: [{ id: mem.id, name: mem.displayName, username: mem.user?.username }], at: Date.now() });
  };
  client.on(Events.GuildMemberAdd, member("add"));
  client.on(Events.GuildMemberRemove, member("remove"));

  async function snapshot() {
    for (const g of client.guilds.cache.values()) {
      if (!ok(g)) continue;
      try {
        const list = await g.members.fetch();
        const people = [...list.values()].filter((x) => !x.user.bot).map((x) => ({ id: x.id, name: x.displayName, username: x.user.username }));
        queue.push({ type: "group", id: g.id, name: g.name, size: people.length, people, at: Date.now() });
      } catch (e) { log(`[discord] üzv siyahısı alınmadı: ${e.message}`); }
    }
  }
  client.once(Events.ClientReady, async (c) => {
    state.connected = true; state.guilds = c.guilds.cache.size;
    log(`[discord] Qoşuldu: ${c.user.tag}, ${c.guilds.cache.size} server.`);
    await snapshot(); setInterval(snapshot, 30 * 60e3);
  });
  client.on(Events.ShardDisconnect, () => { state.connected = false; });
  client.on(Events.ShardResume, () => { state.connected = true; });
  client.on(Events.Error, (e) => log(`[discord] xəta: ${e.message}`));
  await client.login(env.DISCORD_TOKEN);
  return { info: () => ({ connected: state.connected, guilds: state.guilds, msgs: state.msgs }) };
}
