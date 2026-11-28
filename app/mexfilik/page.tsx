"use client";
import { SITE } from "@/lib/data";
import { useLang } from "@/lib/i18n";
import { PageHead } from "@/components/ui";

// Məxfilik siyasəti (TikTok, Meta kimi platformaların tələb etdiyi açıq səhifə).
const AZ = [
  ["Kim üçündür", "Bu sayt Bakı Mühəndislik Universitetinin AI & Data Science tələbə icması DataTech-ə aiddir."],
  ["Hansı məlumatlar toplanır", "Qeydiyyat zamanı verdiyin ad, BMU e-poçtu, fakültə, kurs və könüllü olaraq yazdığın sosial şəbəkə istifadəçi adları. Saytda baxılan səhifələrin ümumi statistikası. İcmanın WhatsApp və Discord söhbət qruplarında yazılan mesajların sayı və tarixi. DataTech-in öz Instagram və TikTok hesablarının açıq statistikası (izləyici, bəyənmə, şərh sayı)."],
  ["Nə üçün istifadə olunur", "Yalnız icmanın işini planlamaq, tədbir iştirakını izləmək və aylıq aktivlik reytinqini hesablamaq üçün. Məlumat satılmır, reklam üçün istifadə olunmur və üçüncü tərəfə verilmir."],
  ["Harada saxlanılır", "Google Firebase (Firestore) serverlərində. Ona yalnız DataTech rəhbəri admin panelindən baxa bilər."],
  ["AI analiz", "Söhbət mövzularının xülasəsi üçün mətn Google Gemini-yə göndərilə bilər. Ad, telefon və e-poçt göndərilmir, iştirakçılar yalnız U1, U2 kimi kodlarla görünür."],
  ["Sənin hüquqların", "Məlumatına baxmaq, düzəltmək və ya silinməsini istəmək üçün bizə yaz. TikTok və ya Instagram girişini istənilən vaxt həmin platformanın parametrlərindən ləğv edə bilərsən."],
];
const EN = [
  ["Who we are", "This site belongs to DataTech, the AI & Data Science student community of Baku Engineering University."],
  ["What we collect", "The name, university e-mail, faculty, year and optional social media usernames you give when joining. Aggregate statistics of pages viewed on the site. The count and time of messages in the community WhatsApp and Discord chat groups. Public statistics of DataTech's own Instagram and TikTok accounts (followers, likes, comment counts)."],
  ["How we use it", "Only to plan community work, track event attendance and calculate the monthly activity ranking. Data is never sold, used for advertising or shared with third parties."],
  ["Where it is stored", "On Google Firebase (Firestore) servers. Only the DataTech lead can view it through the admin panel."],
  ["AI analysis", "To summarise chat topics, message text may be sent to Google Gemini. Names, phone numbers and e-mails are not sent; participants appear only as codes like U1, U2."],
  ["Your rights", "Write to us to see, correct or delete your data. You can revoke TikTok or Instagram access at any time in that platform's settings."],
];

export default function Privacy() {
  const { lang } = useLang();
  const rows = lang === "az" ? AZ : EN;
  return (
    <>
      <PageHead eyebrow={lang === "az" ? "Məxfilik" : "Privacy"} title={lang === "az" ? "Məxfilik siyasəti" : "Privacy policy"} />
      <div className="stack" style={{ maxWidth: 760 }}>
        {rows.map(([h, p]) => (
          <section key={h} className="panel box"><h3 style={{ marginBottom: 8 }}>{h}</h3><p className="muted">{p}</p></section>
        ))}
        <p className="muted">{lang === "az" ? "Əlaqə" : "Contact"}: <a href={`mailto:${SITE.email}`} style={{ color: "var(--blue-hi)" }}>{SITE.email}</a> · {lang === "az" ? "Yenilənib: 28.11.2026" : "Updated: 28 Nov 2026"}</p>
      </div>
    </>
  );
}
