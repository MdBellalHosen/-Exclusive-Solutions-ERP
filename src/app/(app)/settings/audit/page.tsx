import type { AuditAction } from "@prisma/client";
import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/session";
import { auditLink, auditTrail } from "@/modules/ledger/audit-trail";

export const metadata: Metadata = { title: "Audit trail" };

const ACTIONS: AuditAction[] = ["CREATE", "UPDATE", "SUBMIT", "APPROVE", "POST", "REVERSE", "CANCEL", "LOCK", "UNLOCK"];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const field = "mt-1 block rounded-md border border-slate-300 px-2 py-1.5 text-sm";
const when = (d: Date) => d.toLocaleString("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const json = (value: unknown) => (value === null || value === undefined ? null : JSON.stringify(value, null, 2));

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{ entity?: string; user?: string; action?: string; from?: string; to?: string; id?: string; page?: string }>;
}) {
  await requirePermission("audit.view");
  const q = await searchParams;
  const action = ACTIONS.includes(q.action as AuditAction) ? (q.action as AuditAction) : null;
  const filters = {
    entity: q.entity || null,
    userId: q.user || null,
    action,
    from: q.from && ISO.test(q.from) ? q.from : null,
    to: q.to && ISO.test(q.to) ? q.to : null,
    entityId: q.id || null,
  };
  const page = Math.max(1, Number(q.page) || 1);
  const [trail, users] = await Promise.all([
    auditTrail(prisma, DEFAULT_COMPANY_ID, filters, page),
    prisma.user.findMany({ where: { roles: { some: { companyId: DEFAULT_COMPANY_ID } } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const pageHref = (n: number) => `/settings/audit?${new URLSearchParams({ ...Object.fromEntries(Object.entries(q).filter(([k, v]) => k !== "page" && v)), page: String(n) })}`;

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-semibold">Audit trail</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-600">
          Every create, edit, submit, approve, post, reverse, cancel and period lock, with who did it, when and the values before and after.
          Nothing here can be changed or deleted.
        </p>
      </header>

      <form method="get" className="flex flex-wrap items-end gap-3">
        <label className="text-sm font-medium text-slate-700">
          Record
          <select name="entity" defaultValue={filters.entity ?? ""} className={field}>
            <option value="">All</option>
            {trail.entities.map((e) => (
              <option key={e} value={e}>
                {e.replace(/_/g, " ")}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700">
          What
          <select name="action" defaultValue={action ?? ""} className={field}>
            <option value="">All</option>
            {ACTIONS.map((a) => (
              <option key={a} value={a}>
                {a.toLowerCase()}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700">
          Who
          <select name="user" defaultValue={filters.userId ?? ""} className={field}>
            <option value="">Everyone</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700">
          From
          <input type="date" name="from" defaultValue={filters.from ?? ""} className={field} />
        </label>
        <label className="text-sm font-medium text-slate-700">
          To
          <input type="date" name="to" defaultValue={filters.to ?? ""} className={field} />
        </label>
        {filters.entityId && <input type="hidden" name="id" value={filters.entityId} />}
        <button type="submit" className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">
          Show
        </button>
      </form>

      <p className="text-sm text-slate-600">
        {trail.total} entries{filters.entityId ? " for one record" : ""}.{" "}
        {filters.entityId && (
          <Link href="/settings/audit" className="underline">
            Show all
          </Link>
        )}
      </p>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2">When</th>
              <th className="px-3 py-2">Who</th>
              <th className="px-3 py-2">What</th>
              <th className="px-3 py-2">Record</th>
              <th className="px-3 py-2">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 align-top">
            {trail.rows.map((row) => {
              const link = auditLink(row.entity, row.entityId);
              const before = json(row.before);
              const after = json(row.after);
              return (
                <tr key={row.id}>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">{when(row.createdAt)}</td>
                  <td className="px-3 py-2">{row.user?.name ?? "System"}</td>
                  <td className="px-3 py-2">{row.action.toLowerCase()}</td>
                  <td className="px-3 py-2">
                    {row.entity.replace(/_/g, " ")}{" "}
                    {link ? (
                      <Link href={link} className="text-brand-700 hover:underline">
                        open
                      </Link>
                    ) : null}{" "}
                    <Link href={`/settings/audit?id=${row.entityId}`} className="text-xs text-slate-500 hover:underline">
                      history
                    </Link>
                  </td>
                  <td className="px-3 py-2">
                    {row.reason && <p className="text-slate-700">Reason: {row.reason}</p>}
                    {(before || after) && (
                      <details>
                        <summary className="cursor-pointer text-xs text-slate-500">Values</summary>
                        <div className="mt-1 grid gap-2 lg:grid-cols-2">
                          {before && (
                            <pre className="max-h-48 overflow-auto rounded bg-slate-50 p-2 text-xs">
                              Before
                              {"\n"}
                              {before}
                            </pre>
                          )}
                          {after && (
                            <pre className="max-h-48 overflow-auto rounded bg-slate-50 p-2 text-xs">
                              After
                              {"\n"}
                              {after}
                            </pre>
                          )}
                        </div>
                      </details>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {trail.pages > 1 && (
        <nav className="flex items-center gap-3 text-sm" aria-label="Pages">
          {page > 1 && (
            <Link href={pageHref(page - 1)} className="underline">
              Newer
            </Link>
          )}
          <span className="text-slate-500">
            Page {page} of {trail.pages}
          </span>
          {page < trail.pages && (
            <Link href={pageHref(page + 1)} className="underline">
              Older
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
