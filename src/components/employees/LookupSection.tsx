import { TableSkeletonRows } from "../common/TableSkeleton"
import { useEffect, useRef, useState, type FormEvent } from "react"
import { DashboardIcon } from "../dashboard/DashboardComponents"
import useDebouncedValue from "../../hooks/useDebouncedValue"
import usePageQuery from "../../hooks/usePageQuery"
import useModalFocus from "../../hooks/useModalFocus"
import { employeeApi, type EmployeePagination } from "../../lib/employee-api"

type Item = { code: string; label: string; archived: boolean; stamp: string }

const PAGE_SIZE = 10
const emptyPagination: EmployeePagination = { page: 1, limit: PAGE_SIZE, total: 0, totalPages: 0 }
const pages = (current: number, total: number) => { const count = Math.min(total, 5); const start = Math.max(1, Math.min(current - 2, total - count + 1)); return Array.from({ length: count }, (_, i) => start + i) }

export default function LookupSection({ kind, canAdd = canEdit, canEdit, canDelete, canRestore = false, canViewAudit = true, onChanged, onNotice }: {
  kind: "jobs" | "departments"
  canAdd?: boolean
  canEdit: boolean
  canDelete: boolean
  canRestore?: boolean
  canViewAudit?: boolean
  onChanged: () => void
  onNotice: (message: string) => void
}) {
  const isJobs = kind === "jobs"
  const singular = isJobs ? "Job" : "Department"
  const codeMax = isJobs ? 4 : 3
  const [query, setQuery] = useState("")
  const debouncedQuery = useDebouncedValue(query.trim())
  const searchPending = query.trim() !== debouncedQuery
  const [status, setStatus] = useState<"all" | "active" | "archived">("all")
  const effectiveStatus = !canViewAudit && status === "archived" ? "all" : status
  const [page, setPage] = usePageQuery()
  const [items, setItems] = useState<Item[]>([])
  const [pagination, setPagination] = useState<EmployeePagination>(emptyPagination)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [refresh, setRefresh] = useState(0)
  const [panelOpen, setPanelOpen] = useState(false)
  const [selected, setSelected] = useState<Item | null>(null)
  const [code, setCode] = useState("")
  const [label, setLabel] = useState("")
  const [formError, setFormError] = useState("")
  const [saving, setSaving] = useState(false)
  const [toArchive, setToArchive] = useState<Item | null>(null)
  const [archiveError, setArchiveError] = useState("")
  const [archiving, setArchiving] = useState(false)
  const [restoringCode, setRestoringCode] = useState<string | null>(null)
  const panelRef = useRef<HTMLElement>(null)
  const panelInitialFocusRef = useRef<HTMLInputElement>(null)
  const archiveRef = useRef<HTMLElement>(null)
  const archiveCancelRef = useRef<HTMLButtonElement>(null)

  useModalFocus(panelOpen, panelRef, panelInitialFocusRef, () => setPanelOpen(false), saving)
  useModalFocus(Boolean(toArchive), archiveRef, archiveCancelRef, () => setToArchive(null), archiving)

  useEffect(() => {
    if (searchPending) { setLoading(true); setError(""); return }
    const controller = new AbortController()
    setLoading(true)
    setError("")
    const load = isJobs
      ? employeeApi.jobs.list({ page, limit: PAGE_SIZE, search: debouncedQuery, status: effectiveStatus }, controller.signal)
          .then((result) => ({ items: result.jobs.map((job) => ({ code: job.code, label: job.description, archived: job.archived, stamp: job.stamp })), pagination: result.pagination }))
      : employeeApi.departments.list({ page, limit: PAGE_SIZE, search: debouncedQuery, status: effectiveStatus }, controller.signal)
          .then((result) => ({ items: result.departments.map((dept) => ({ code: dept.code, label: dept.name, archived: dept.archived, stamp: dept.stamp })), pagination: result.pagination }))
    load
      .then((result) => {
        if (controller.signal.aborted) return
        if (page > Math.max(1, result.pagination.totalPages)) { setPage(Math.max(1, result.pagination.totalPages)); return }
        setItems(result.items)
        setPagination(result.pagination)
      })
      .catch((cause) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : `Unable to load ${kind}.`)
          setItems([])
          setPagination(emptyPagination)
        }
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [isJobs, kind, page, debouncedQuery, searchPending, effectiveStatus, refresh])

  const openModal = (item: Item | null) => {
    setSelected(item)
    setCode(item?.code ?? "")
    setLabel(item?.label ?? "")
    setFormError("")
    setPanelOpen(true)
  }

  const save = async (event: FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setFormError("")
    try {
      if (isJobs) {
        if (selected) await employeeApi.jobs.update(selected.code, { jobdesc: label.trim() })
        else await employeeApi.jobs.create({ jobcode: code.trim().toUpperCase(), jobdesc: label.trim() })
      } else {
        if (selected) await employeeApi.departments.update(selected.code, { deptname: label.trim() })
        else await employeeApi.departments.create({ deptcode: code.trim().toUpperCase(), deptname: label.trim() })
      }
      setPanelOpen(false)
      onNotice(`${singular} ${selected ? "updated" : "added"} successfully.`)
      onChanged()
      setRefresh((current) => current + 1)
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : `Unable to save ${singular.toLowerCase()}.`)
    } finally {
      setSaving(false)
    }
  }

  const archive = async () => {
    if (!toArchive) return
    setArchiving(true)
    setArchiveError("")
    try {
      if (isJobs) await employeeApi.jobs.archive(toArchive.code)
      else await employeeApi.departments.archive(toArchive.code)
      setToArchive(null)
      onNotice(`${singular} archived successfully.`)
      onChanged()
      if (status === "active" && items.length === 1 && page > 1) setPage(page - 1)
      else setRefresh((current) => current + 1)
    } catch (cause) {
      setArchiveError(cause instanceof Error ? cause.message : `Unable to archive ${singular.toLowerCase()}.`)
    } finally {
      setArchiving(false)
    }
  }

  const restore = async (item: Item) => {
    setRestoringCode(item.code)
    try {
      if (isJobs) await employeeApi.jobs.restore(item.code)
      else await employeeApi.departments.restore(item.code)
      onNotice(`${singular} restored successfully.`)
      onChanged()
      if (status === "archived" && items.length === 1 && page > 1) setPage(page - 1)
      else setRefresh((current) => current + 1)
    } catch {
      // Shared error toast emitted by apiFailure
    } finally {
      setRestoringCode(null)
    }
  }

  const showActions = canEdit || canDelete || canRestore
  const start = pagination.total ? (pagination.page - 1) * pagination.limit + 1 : 0
  const end = pagination.total ? Math.min(start + items.length - 1, pagination.total) : 0
  const headings = [
    isJobs ? "Job code" : "Dept code",
    isJobs ? "Description" : "Department name",
    ...(canViewAudit ? ["Status", "Last change"] : []),
    ...(showActions ? ["Actions"] : []),
  ]

  return (
    <>
      <section aria-label={`${singular} filters`} className="workspace-panel workspace-filters">
        <label className="workspace-filter-search"><span className="workspace-label">Search {kind}</span><span className="relative block"><DashboardIcon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" /><input type="search" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1) }} placeholder={isJobs ? "Job code or description" : "Dept code or department name"} className="workspace-control workspace-control--search" /></span></label>
        {canViewAudit && <label><span className="workspace-label">Status</span><select value={status} onChange={(event) => { setStatus(event.target.value as "all" | "active" | "archived"); setPage(1) }} className="workspace-control"><option value="all">All statuses</option><option value="active">Active</option><option value="archived">Archived</option></select></label>}
        {canAdd && <button type="button" onClick={() => openModal(null)} className="workspace-primary-action"><DashboardIcon name="plus" className="h-4 w-4" />Add {singular.toLowerCase()}</button>}
      </section>

      {error && <div role="alert" className="mb-4 flex items-center justify-between gap-3 border-l-2 border-red-600 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800"><span>{error}</span><button type="button" onClick={() => setRefresh((current) => current + 1)} className="underline underline-offset-4">Try again</button></div>}

      <section aria-label={`${singular} records`} className="workspace-panel">
        <div className="workspace-table-header"><div><h2 className="text-sm font-bold text-slate-900">{isJobs ? "Job catalog" : "Department directory"}</h2><p className="mt-0.5 text-xs text-slate-500">{isJobs ? "Standard job codes and titles" : "Organizational units and department codes"}</p></div><span className="workspace-badge workspace-badge--neutral">{loading ? "Loading…" : error ? "Unavailable" : `${pagination.total} records`}</span></div>
        <div className="overflow-x-auto" aria-busy={loading}><table role="table" className="workspace-table min-w-[780px]"><thead><tr className="border-b border-slate-200 bg-slate-50">{headings.map((heading) => <th key={heading} scope="col" className={`workspace-table-heading ${heading === "Actions" ? "workspace-table-actions" : ""}`}>{heading}</th>)}</tr></thead><tbody>
          {loading ? <TableSkeletonRows headings={headings} rowCount={6} /> : items.map((item) => (
            <tr key={item.code} className={`border-b border-slate-100 transition-colors last:border-0 ${item.archived ? "is-muted" : "hover:bg-neutral-50"}`}>
              <td data-label={isJobs ? "Job code" : "Dept code"} className="whitespace-nowrap font-mono text-xs font-medium text-neutral-600">{item.code}</td>
              <td data-label={isJobs ? "Description" : "Department name"} className=" text-[13px] font-medium text-neutral-900">{item.label}</td>
              {canViewAudit && <td data-label="Status" className="whitespace-nowrap "><span className={`workspace-badge ${item.archived ? "bg-slate-200 text-slate-700" : "bg-emerald-100 text-emerald-800"}`}>{item.archived ? "Archived" : "Active"}</span></td>}
              {canViewAudit && <td data-label="Last change" className="max-w-56  font-mono text-[11px] leading-5 text-slate-500">{item.stamp || "—"}</td>}
              {showActions && <td data-label="Actions" className={`workspace-table-actions ${item.archived ? "bg-slate-50" : "bg-white"}`}><div className="flex items-center gap-1">
                {!item.archived ? <>
                  {canEdit && <button type="button" onClick={() => openModal(item)} aria-label={`Edit ${item.label}`} title={`Edit ${singular.toLowerCase()}`} className="workspace-icon-action workspace-icon-action--primary"><DashboardIcon name="edit" className="h-4 w-4" /></button>}
                  {canDelete && <button type="button" onClick={() => { setArchiveError(""); setToArchive(item) }} aria-label={`Archive ${item.label}`} title={`Archive ${singular.toLowerCase()}`} className="workspace-icon-action workspace-icon-action--danger"><DashboardIcon name="archive" className="h-4 w-4" /></button>}
                </> : canRestore ? <button type="button" onClick={() => restore(item)} disabled={restoringCode === item.code} aria-label={`Restore ${item.label}`} title={`Restore ${singular.toLowerCase()}`} className="workspace-icon-action workspace-icon-action--success"><DashboardIcon name="restore" className="h-4 w-4" /></button> : <span className="px-2 text-slate-400">—</span>}
              </div></td>}
            </tr>
          ))}
        </tbody></table>{!loading && !error && items.length === 0 && <div className="workspace-empty-state"><p className="text-sm font-semibold text-slate-800">No {kind} found</p><p className="mt-1 text-xs text-slate-500">Try a different search or status filter.</p></div>}</div>
        <div className="workspace-table-footer"><p aria-live="polite" className="text-xs font-medium text-slate-600">{loading ? `Loading ${kind}…` : error ? `${singular} records unavailable` : `Showing ${start}–${end} of ${pagination.total}`}</p><nav aria-label={`${singular} table pagination`} className="workspace-pagination"><button type="button" onClick={() => setPage(pagination.page - 1)} disabled={loading || pagination.page <= 1}>Previous</button>{pages(pagination.page, pagination.totalPages).map((p) => <button key={p} type="button" onClick={() => setPage(p)} disabled={loading} aria-label={`Page ${p}`} aria-current={p === pagination.page ? "page" : undefined}>{p}</button>)}<button type="button" onClick={() => setPage(pagination.page + 1)} disabled={loading || pagination.page >= pagination.totalPages}>Next</button></nav></div>
      </section>

      {panelOpen && <div className="fixed inset-0 z-50"><button type="button" aria-label={`Close ${singular.toLowerCase()} form`} onClick={() => { if (!saving) setPanelOpen(false) }} className="absolute inset-0 bg-black/45" /><aside ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="lookup-panel-title" aria-describedby="lookup-panel-description" className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col border-l border-neutral-200 bg-white shadow-xl workspace-drawer">
        <header className="workspace-drawer-header"><div><h2 id="lookup-panel-title" className="mt-2 text-xl font-semibold tracking-tight text-neutral-900">{selected ? `Edit ${singular.toLowerCase()}` : `Add ${singular.toLowerCase()}`}</h2><p id="lookup-panel-description">{isJobs ? "Maintain the standard job code and title." : "Maintain the organizational unit and department code."}</p></div><button type="button" onClick={() => setPanelOpen(false)} disabled={saving} aria-label={`Close ${singular.toLowerCase()} form`} className="workspace-icon-action"><DashboardIcon name="close" className="h-5 w-5" /></button></header>
        <form onSubmit={save} className="flex min-h-0 flex-1 flex-col"><div className="workspace-drawer-body space-y-4">
          <label className="block"><span className="workspace-label">{isJobs ? "Job code" : "Department code"}</span><input ref={selected ? undefined : panelInitialFocusRef} required maxLength={codeMax} readOnly={Boolean(selected)} value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} placeholder={isJobs ? "e.g. DEV" : "e.g. IT"} className={`workspace-control font-mono uppercase ${selected ? "bg-slate-100 text-slate-500" : "bg-white text-slate-900 focus:border-blue-700 focus:ring-3 focus:ring-blue-100"}`} /></label>
          <label className="block"><span className="workspace-label">{isJobs ? "Description" : "Department name"}</span><input ref={selected ? panelInitialFocusRef : undefined} required maxLength={20} value={label} onChange={(event) => setLabel(event.target.value)} placeholder={isJobs ? "Enter job title" : "Enter department name"} className="workspace-control" /></label>
          {formError && <p role="alert" className="text-sm font-semibold text-red-700">{formError}</p>}
        </div><footer className="workspace-drawer-footer"><button type="button" onClick={() => setPanelOpen(false)} className="workspace-secondary-action">Cancel</button><button type="submit" disabled={saving} className="workspace-primary-action">{saving ? "Saving…" : selected ? "Save changes" : `Create ${singular.toLowerCase()}`}</button></footer></form>
      </aside></div>}

      {toArchive && <div className="workspace-modal-overlay z-[60]"><button type="button" aria-label="Cancel archive" onClick={() => { if (!archiving) setToArchive(null) }} className="absolute inset-0 bg-black/45" /><section ref={archiveRef} role="alertdialog" aria-modal="true" aria-labelledby="archive-lookup-title" aria-describedby={`archive-lookup-description${archiveError ? " archive-lookup-error" : ""}`} className="workspace-modal workspace-panel relative w-full max-w-lg shadow-xl"><div className="workspace-drawer-body text-center"><h2 id="archive-lookup-title" className="text-xl font-semibold text-neutral-900">Archive this {singular.toLowerCase()}?</h2><p className="mt-2 text-sm font-semibold text-slate-700">{toArchive.code} — {toArchive.label}</p><p id="archive-lookup-description" className="mx-auto mt-4 max-w-md text-sm leading-6 text-slate-600">Records linked to active job-history entries cannot be archived.</p></div>{archiveError && <p id="archive-lookup-error" role="alert" className="px-6 pb-4 text-sm font-semibold text-red-700">{archiveError}</p>}<div className="workspace-drawer-footer"><button ref={archiveCancelRef} type="button" onClick={() => setToArchive(null)} disabled={archiving} className="workspace-secondary-action">Cancel</button><button type="button" onClick={archive} disabled={archiving} className="workspace-danger-action">{archiving ? "Archiving…" : `Archive ${singular.toLowerCase()}`}</button></div></section></div>}
    </>
  )
}
