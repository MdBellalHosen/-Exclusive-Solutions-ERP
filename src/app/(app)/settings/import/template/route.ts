import { toCsv } from "@/lib/csv";
import { isImportKind, templateRows } from "@/lib/import-templates";
import { getRouteUser } from "@/lib/session";

/** An empty spreadsheet with the import's columns and one example row. */
export async function GET(request: Request) {
  const user = await getRouteUser();
  if (!user) return new Response("Sign in first, with two-step sign-in if your role needs it.", { status: 401 });
  const kind = new URL(request.url).searchParams.get("kind") ?? "";
  if (!isImportKind(kind)) return new Response("Unknown import.", { status: 400 });
  return new Response(toCsv(templateRows(kind)), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${kind}-template.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
