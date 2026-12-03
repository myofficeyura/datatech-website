// Formadakı alt qrup cavabını (Google Forms seçimləri vergüllə birləşdirir, mötərizələrin içində də vergül var)
// qrup id-lərinə çevirir. Adlar lib/data.ts SUBGROUPS ilə eynidir.
// 03.12.2026: "Başlanğıc" → "AI ilə data analizi", "Data Analitika" → "Data Science". Köhnə cavablar da tanınır, heç kim itmir.
export const GROUP_KEYS: [string, RegExp][] = [
  ["baslangic", /başlanğıc|baslangic|ai ilə data|ai ile data/i],
  ["analitika", /data analitika|data science/i],
  ["ml", /machine learning/i],
  ["genai", /generative ai|llm/i],
  ["yaris", /yarış komandası|yaris komandasi/i],
];
export const groupIds = (answer: string) => GROUP_KEYS.filter(([, re]) => re.test(answer || "")).map(([id]) => id);
