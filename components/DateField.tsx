"use client";
// Azərbaycan formatında tarix sahəsi: GG.AA.İİİİ (gün.ay.il). Dəyər daxildə ISO (İİİİ-AA-GG) saxlanılır.
import { useEffect, useState } from "react";

const toShow = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "");
const toIso = (s: string) => {
  const m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (!m) return "";
  const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCDate() !== d || dt.getUTCMonth() !== mo - 1) return "";
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};

export function DateField({ value, onChange, name, id, required, style }: { value?: string; onChange?: (iso: string) => void; name?: string; id?: string; required?: boolean; style?: React.CSSProperties }) {
  const [txt, setTxt] = useState(toShow(value || ""));
  useEffect(() => { if (value !== undefined && toIso(txt) !== value) setTxt(toShow(value)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const iso = toIso(txt);
  const bad = txt.length >= 10 && !iso;
  return (
    <>
      <input className="input" id={id} inputMode="numeric" placeholder="GG.AA.İİİİ" maxLength={10} required={required} style={{ ...style, ...(bad ? { borderColor: "var(--red, #d64545)" } : {}) }}
        pattern="\d{2}\.\d{2}\.\d{4}" title="Gün.ay.il, məsələn 25.12.2026" value={txt}
        onChange={(e) => {
          let v = e.target.value.replace(/[^\d.]/g, "");
          const digits = v.replace(/\D/g, "");
          if (!v.includes(".") || v.length > txt.length) v = digits.slice(0, 2) + (digits.length > 2 ? "." + digits.slice(2, 4) : "") + (digits.length > 4 ? "." + digits.slice(4, 8) : "");
          setTxt(v); const i = toIso(v); onChange?.(i);
        }} />
      {name && <input type="hidden" name={name} value={iso} />}
    </>
  );
}
