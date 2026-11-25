import { describeError } from "@sra/agents";
import { exportFileName, fetchAccountExport } from "@/lib/account/queries";
import { createRequestClient } from "@/lib/supabase/request";

// GET /api/account/export: "Verilerimi indir". Kullanıcının fikirleri,
// sürümleri, raporları, kararları ve paylaşım linkleri JSON dosyası olarak.
// Kullanıcının kendi istemcisiyle okunur (RLS: sadece kendi satırları);
// service role kullanılmaz. Oturum: çerez ya da "Authorization: Bearer".

export async function GET(request: Request) {
  const { supabase, userId, email } = await createRequestClient(request);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  try {
    const data = await fetchAccountExport(supabase, { id: userId, email });
    return new Response(JSON.stringify(data, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${exportFileName()}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("[account] export failed:", JSON.stringify(describeError(error)));
    return Response.json({ error: "failed" }, { status: 500 });
  }
}
