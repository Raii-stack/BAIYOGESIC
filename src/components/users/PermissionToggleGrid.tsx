import { permissionGroups } from "../../lib/users"
import type { PermissionGroup } from "../../types/user"

export function getModulePresetValue(group: PermissionGroup, selectedRights: string[]): string {
  const actionIds = group.permissions.map((p) => p.id)
  const allModuleCodes = Array.from(new Set([group.accessRight, ...actionIds]))
  const currentInModule = allModuleCodes.filter((code) => selectedRights.includes(code))

  if (currentInModule.length === 0) return "none"
  if (allModuleCodes.every((code) => selectedRights.includes(code))) return "manager"

  const matchesSet = (target: string[]) =>
    currentInModule.length === target.length &&
    target.every((code) => currentInModule.includes(code))

  if (matchesSet(group.employeeDefaultIds)) return "employee"
  if (matchesSet(group.viewerIds)) return "viewer"
  return "custom"
}

export default function PermissionToggleGrid({
  selectedRights,
  disabled = false,
  onChangeRights,
}: {
  selectedRights: string[]
  disabled?: boolean
  onChangeRights: (updater: (current: string[]) => string[]) => void
}) {
  const applyModulePreset = (group: PermissionGroup, presetMode: string) => {
    const actionIds = group.permissions.map((p) => p.id)
    const allModuleCodes = Array.from(new Set([group.accessRight, ...actionIds]))
    onChangeRights((current) => {
      const withoutModule = current.filter((code) => !allModuleCodes.includes(code))
      if (presetMode === "manager") {
        return [...withoutModule, ...allModuleCodes]
      }
      if (presetMode === "employee") {
        return [...withoutModule, ...group.employeeDefaultIds]
      }
      if (presetMode === "viewer") {
        return [...withoutModule, ...group.viewerIds]
      }
      return withoutModule
    })
  }

  const toggleModuleAccess = (group: PermissionGroup) => {
    const actionIds = group.permissions.map((p) => p.id)
    const allModuleCodes = Array.from(new Set([group.accessRight, ...actionIds]))
    const isEnabled =
      selectedRights.includes(group.accessRight) ||
      actionIds.some((id) => selectedRights.includes(id))

    onChangeRights((current) => {
      const withoutModule = current.filter((code) => !allModuleCodes.includes(code))
      return isEnabled ? withoutModule : [...withoutModule, group.accessRight]
    })
  }

  const setModuleRights = (group: PermissionGroup, selected: boolean) => {
    const actionIds = group.permissions.map((p) => p.id)
    const allModuleCodes = Array.from(new Set([group.accessRight, ...actionIds]))
    onChangeRights((current) => {
      const withoutModule = current.filter((right) => !allModuleCodes.includes(right))
      return selected ? [...withoutModule, ...allModuleCodes] : withoutModule
    })
  }

  const toggleRight = (group: PermissionGroup, permissionId: string) => {
    onChangeRights((current) => {
      if (current.includes(permissionId)) {
        return current.filter((right) => right !== permissionId)
      }
      const next = [...current, permissionId]
      if (!next.includes(group.accessRight)) {
        next.push(group.accessRight)
      }
      return next
    })
  }

  return (
    <div className="space-y-4">
      {permissionGroups.map((group) => {
        const permissionIds = group.permissions.map((permission) => permission.id)
        const selectedCount = permissionIds.filter((permissionId) =>
          selectedRights.includes(permissionId),
        ).length
        const moduleEnabled =
          selectedRights.includes(group.accessRight) || selectedCount > 0
        const modulePreset = getModulePresetValue(group, selectedRights)

        return (
          <section
            key={group.module}
            aria-labelledby={`rights-${group.module.replaceAll(" ", "-")}`}
            className="overflow-hidden rounded-md border border-neutral-200"
          >
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-neutral-200 bg-neutral-50 px-4 py-3">
              <div className="flex items-center gap-3">
                <input
                  type="checkbox"
                  checked={moduleEnabled}
                  onChange={() => toggleModuleAccess(group)}
                  disabled={disabled}
                  aria-label={`Enable ${group.module} module`}
                  className="h-4 w-4 rounded border-neutral-300 accent-neutral-800 focus:ring-blue-700"
                />
                <h3
                  id={`rights-${group.module.replaceAll(" ", "-")}`}
                  className="text-sm font-bold text-slate-900"
                >
                  {group.module}
                </h3>
                <span className="font-mono text-[10px] text-slate-500">
                  {selectedCount}/{permissionIds.length}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <select
                  aria-label={`${group.module} role preset`}
                  value={modulePreset}
                  onChange={(event) => applyModulePreset(group, event.target.value)}
                  disabled={disabled}
                  className="workspace-control"
                >
                  <option value="manager">Manager (Full)</option>
                  <option value="employee">Employee (Standard)</option>
                  <option value="viewer">Viewer (Read-Only)</option>
                  <option value="none">No Access</option>
                  {modulePreset === "custom" && (
                    <option value="custom">Custom Selection</option>
                  )}
                </select>
                <button
                  type="button"
                  onClick={() => setModuleRights(group, true)}
                  disabled={disabled}
                  className="workspace-text-action"
                >
                  All
                </button>
                <span className="text-slate-300">/</span>
                <button
                  type="button"
                  onClick={() => setModuleRights(group, false)}
                  disabled={disabled}
                  className="workspace-text-action"
                >
                  None
                </button>
              </div>
            </div>

            <div className="grid gap-px bg-slate-200 sm:grid-cols-2 lg:grid-cols-3">
              {group.permissions.map((permission) => {
                const selected = selectedRights.includes(permission.id)

                return (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={selected}
                    onClick={() => toggleRight(group, permission.id)}
                    disabled={disabled}
                    key={permission.id}
                    className={`flex items-center gap-3 bg-white px-4 py-3.5 text-left transition hover:bg-slate-50 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-700 ${
                      selected ? "text-slate-950" : "text-slate-600"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`relative h-5 w-9 shrink-0 rounded-full border transition ${
                        selected
                          ? "border-neutral-800 bg-neutral-800"
                          : "border-neutral-200 bg-slate-200"
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform ${
                          selected ? "translate-x-[18px]" : "translate-x-0.5"
                        }`}
                      />
                    </span>
                    <span className="text-xs font-semibold">{permission.label}</span>
                  </button>
                )
              })}
            </div>
          </section>
        )
      })}
    </div>
  )
}
