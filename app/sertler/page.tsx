"use client";
import Link from "next/link";
import { SITE } from "@/lib/data";
import { useLang } from "@/lib/i18n";
import { PageHead } from "@/components/ui";

// İstifadə şərtləri (TikTok, Meta kimi platformaların tələb etdiyi açıq səhifə).
const AZ = [
  ["Sayt nədir", "DataTech Bakı Mühəndislik Universitetinin könüllü, qeyri-kommersiya tələbə icmasıdır. Sayt icmanın tədbirlərini, resurslarını və aktivlik reytinqini göstərir. İstifadə pulsuzdur."],
  ["Hesab", "Üzv hesabı yalnız BMU tələbə e-poçtu ilə açılır. Hesabının təhlükəsizliyinə özün cavabdehsən."],
  ["Davranış", "Başqalarını təhqir etmək, spam, saxta məlumat və saytın işinə zərər vurmaq qadağandır. Bu qaydaları pozan hesab bağlana bilər."],
  ["Reytinq və mükafatlar", "Aylıq aktivlik reytinqi avtomatik hesablanır. Mükafat qərarını DataTech rəhbərliyi verir."],
  ["Məzmun", "Saytdakı materiallar təhsil məqsədlidir və olduğu kimi təqdim olunur. Paylaşdığın layihə və məzmuna görə özün cavabdehsən."],
  ["Dəyişikliklər", "Şərtlər yenilənə bilər. Yenilənmiş şərtlər bu səhifədə dərc olunur."],
];
const EN = [
  ["What this is", "DataTech is a volunteer, non-commercial student community at Baku Engineering University. The site shows the community's events, resources and activity ranking. It is free to use."],
  ["Accounts", "Member accounts can only be opened with a BEU student e-mail. You are responsible for keeping your account secure."],
  ["Conduct", "Insulting others, spam, false information and harming the site are not allowed. Accounts that break these rules may be closed."],
  ["Ranking and rewards", "The monthly activity ranking is calculated automatically. Rewards are decided by the DataTech leadership."],
  ["Content", "Materials on the site are educational and provided as is. You are responsible for the projects and content you share."],
  ["Changes", "These terms may be updated. The updated terms are published on this page."],
];

export default function Terms() {
  const { lang } = useLang();
  const rows = lang === "az" ? AZ : EN;
  return (
    <>
      <PageHead eyebrow={lang === "az" ? "Şərtlər" : "Terms"} title={lang === "az" ? "İstifadə şərtləri" : "Terms of service"} />
      <div className="stack" style={{ maxWidth: 760 }}>
        {rows.map(([h, p]) => (
          <section key={h} className="panel box"><h3 style={{ marginBottom: 8 }}>{h}</h3><p className="muted">{p}</p></section>
        ))}
        <p className="muted"><Link href="/mexfilik" style={{ color: "var(--blue-hi)" }}>{lang === "az" ? "Məxfilik siyasəti" : "Privacy policy"}</Link> · {lang === "az" ? "Əlaqə" : "Contact"}: <a href={`mailto:${SITE.email}`} style={{ color: "var(--blue-hi)" }}>{SITE.email}</a> · {lang === "az" ? "Yenilənib: 28.11.2026" : "Updated: 28 Nov 2026"}</p>
      </div>
    </>
  );
}
