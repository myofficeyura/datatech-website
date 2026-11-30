// Formadakı alt qrup cavabını (Google Forms seçimləri vergüllə birləşdirir, mötərizələrin içində də vergül var)
// qrup id-lərinə çevirir. Adlar lib/data.ts SUBGROUPS ilə eynidir.
export const GROUP_KEYS: [string, RegExp][] = [
  ["baslangic", /başlanğıc|baslangic/i],
  ["analitika", /data analitika/i],
  ["ml", /machine learning/i],
  ["genai", /generative ai|llm/i],
  ["yaris", /yarış komandası|yaris komandasi/i],
];
export const groupIds = (answer: string) => GROUP_KEYS.filter(([, re]) => re.test(answer || "")).map(([id]) => id);
