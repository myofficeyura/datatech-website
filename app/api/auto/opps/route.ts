// Admin: fürsətləri idarə etmək (siyahı, əl ilə əlavə, düzəliş, gizlətmə, AI axtarışını indi işə salmaq).
import { FieldValue } from "firebase-admin/firestore";
import { db, fail, requireAdmin } from "@/lib/server/admin";
import { archiveExpiredOpps, clean, oppId, refreshOpps, pageImage, fillImages, recheckOpps } from "@/lib/server/opps";
import { notionAdminOpps } from "@/lib/server/notionOpps";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    const s = await db().collection("auto_opps").get();
    const items: Record<string, unknown>[] = s.docs.map((d) => { const x = d.data(); return { ...x, id: d.id, createdAt: x.createdAt?.toMillis?.() || 0, expiredAt: undefined }; });
    // Notion-da təsdiqlənən və arxivdəki fürsətlər də burada görünür (saytla eyni siyahı). Onlar Notion-da düzəldilir.
    let notionError = "";
    try {
      for (const o of await notionAdminOpps())
        items.push({ id: o.id, title: o.title, org: o.org, type: o.type, deadline: o.deadline, link: o.link, desc: o.desc, place: o.place, online: o.online,
          image: o.story, source: "notion", status: o.notionStatus === "Arxiv" ? "expired" : "live", approved: true, createdAt: o.createdAt, notionUrl: o.notionUrl });
    } catch (e) { notionError = "Notion oxunmadı: " + String((e as Error)?.message || e).slice(0, 160); }
    items.sort((a, b) => Number(b.createdAt) - Number(a.createdAt));
    return Response.json({ ok: true, items, ...(notionError ? { notionError } : {}) });
  } catch (e) { return fail(e); }
}

export async function POST(req: Request) {
  try {
    const by = await requireAdmin(req);
    const b = await req.json().catch(() => ({}));
    const col = db().collection("auto_opps");
    if (b.action === "run") return Response.json({ ok: true, result: await refreshOpps(by) });
    if (b.action === "add" || b.action === "update") {
      const c = clean(b.item || {}); if (!c) return Response.json({ ok: false, error: "Ad və https ilə başlayan link lazımdır" }, { status: 400 });
      if (!c.deadline) return Response.json({ ok: false, error: "Son qeydiyyat tarixi məcburidir (GG.AA.İİİİ)" }, { status: 400 });
      const id = b.action === "update" && b.id ? String(b.id) : oppId(c.link);
      if (!c.image) c.image = await pageImage(c.link);
      // Arxivdəki fürsətə yeni (gələcək) tarix yazılsa, yenidən sayta qayıdır.
      if (b.action === "update" && c.deadline >= new Date(Date.now() + 4 * 36e5).toISOString().slice(0, 10)) {
        const cur = await col.doc(id).get();
        if (cur.data()?.status === "expired") Object.assign(c, { status: "live" });
      }
      await col.doc(id).set({ ...c, ...(b.action === "add" ? { status: "live", source: "admin", by, createdAt: FieldValue.serverTimestamp() } : { editedBy: by, editedAt: FieldValue.serverTimestamp() }) }, { merge: true });
      return Response.json({ ok: true, id });
    }
    if (b.action === "archive") return Response.json({ ok: true, result: await archiveExpiredOpps() });
    if (b.action === "recheck") return Response.json({ ok: true, result: await recheckOpps(60) });
    if (b.action === "images") return Response.json({ ok: true, result: await fillImages(60) });
    if (b.action === "status" && b.id && ["live", "hidden"].includes(b.status)) {
      await col.doc(String(b.id)).update({ status: b.status, ...(b.status === "live" ? { approved: true } : {}), statusBy: by, statusAt: FieldValue.serverTimestamp() });
      return Response.json({ ok: true });
    }
    return Response.json({ ok: false, error: "naməlum əməliyyat" }, { status: 400 });
  } catch (e) { return fail(e); }
}
