import { useEffect, useState } from "react"

import {
  departmentPermissionPresets,
  getDepartmentPermissionPreset,
  getUserPermissionLabel,
  groupPresetsByDepartment,
  permissionGroups,
  userRoleLabels,
} from "../../lib/users"
import type { DepartmentPermissionPreset, SystemUser, UserRole } from "../../types/user"
import { DashboardIcon } from "../dashboard/DashboardComponents"
import PermissionToggleGrid from "./PermissionToggleGrid"

export default function RightsModal({
  user,
  canAssignAdmin,
  canCustomizePresets = false,
  presets = departmentPermissionPresets,
  onClose,
  onSave,
  onUpdatePreset,
}: {
  user: SystemUser | null
  canAssignAdmin: boolean
  canCustomizePresets?: boolean
  presets?: DepartmentPermissionPreset[]
  onClose: () => void
  onSave: (userId: string, rights: string[], role: UserRole) => Promise<void>
  onUpdatePreset?: (presetId: string, rights: string[]) => Promise<void>
}) {
  const [selectedRights, setSelectedRights] = useState<string[]>([])
  const [selectedPresetId, setSelectedPresetId] = useState("")
  const [basePresetId, setBasePresetId] = useState("")
  const [saving, setSaving] = useState(false)
  const [savingPreset, setSavingPreset] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    const rights = user?.rights ?? []
    const matchedId = getDepartmentPermissionPreset(rights, presets)?.id ?? ""
    setSelectedRights(rights)
    setSelectedPresetId(matchedId)
    setBasePresetId(matchedId)
    setSaving(false)
    setSavingPreset(false)
    setError("")
  }, [presets, user])

  useEffect(() => {
    if (!user) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving && !savingPreset) onClose()
    }

    window.addEventListener("keydown", closeOnEscape)
    return () => window.removeEventListener("keydown", closeOnEscape)
  }, [onClose, saving, savingPreset, user])

  if (!user) return null

  const applyDepartmentPreset = (presetId: string) => {
    setSelectedPresetId(presetId)
    setBasePresetId(presetId)
    const preset = presets.find((item) => item.id === presetId)
    if (!preset) return
    setSelectedRights([...preset.rights])
  }

  const handleChangeRights = (updater: (current: string[]) => string[]) => {
    setSelectedPresetId("")
    setSelectedRights(updater)
  }

  const actionRightsCount = permissionGroups
    .flatMap((group) => group.permissions.map((p) => p.id))
    .filter((id) => selectedRights.includes(id)).length

  const activePreset = presets.find((item) => item.id === selectedPresetId)
  const basePreset = presets.find((item) => item.id === basePresetId)
  const matchedPreset = getDepartmentPermissionPreset(selectedRights, presets)
  const nextRole: UserRole =
    user.role === "superadmin" || user.role === "it_admin"
      ? user.role
      : canAssignAdmin && matchedPreset?.level === "Manager"
        ? "admin"
        : "employee"

  const groupedPresets = groupPresetsByDepartment(presets)

  const handleSave = async () => {
    if (saving || savingPreset) return
    setSaving(true)
    setError("")
    try {
      await onSave(user.userId, selectedRights, nextRole)
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save user rights.")
    } finally {
      setSaving(false)
    }
  }

  const handleSavePreset = async () => {
    if (!onUpdatePreset || !basePresetId || saving || savingPreset) return
    setSavingPreset(true)
    setError("")
    try {
      await onUpdatePreset(basePresetId, selectedRights)
      setSelectedPresetId(basePresetId)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update role preset.")
    } finally {
      setSavingPreset(false)
    }
  }

  return (
    <div className="workspace-modal-overlay z-[60]">
      <button
        type="button"
        aria-label="Close rights assignment"
        onClick={() => {
          if (!saving && !savingPreset) onClose()
        }}
        className="absolute inset-0 bg-black/45"
      />

      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="rights-modal-title"
        className="workspace-modal workspace-panel relative w-full max-w-5xl shadow-xl"
      >
        <header className="workspace-drawer-header">
          <div>
            <h2
              id="rights-modal-title"
              className="mt-2 text-2xl font-bold tracking-[-0.03em] text-slate-950"
            >
              Rights — {user.name}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {user.email}
              {user.empno ? ` · Emp #${user.empno}` : ""}
              {user.jobTitle || user.departmentName
                ? ` · ${[user.jobTitle, user.departmentName].filter(Boolean).join(" — ")}`
                : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving || savingPreset}
            aria-label="Close rights assignment"
            className="workspace-icon-action"
          >
            <DashboardIcon name="close" className="h-5 w-5" />
          </button>
        </header>

        <div className="workspace-drawer-body">
          <div className="grid gap-4 rounded-lg border border-neutral-200 bg-slate-50 p-4 md:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <label className="block">
              <span className="workspace-label">
                Pre-selected Department &amp; Role Configuration
              </span>
              <select
                aria-label="Permission preset configuration"
                value={selectedPresetId}
                onChange={(event) => applyDepartmentPreset(event.target.value)}
                disabled={saving || savingPreset}
                className="workspace-control"
              >
                <option value="">Select a department / role preset…</option>
                {groupedPresets.map((group) => (
                  <optgroup
                    key={group.department}
                    label={
                      group.department === "All Departments"
                        ? group.department
                        : `${group.department} Department`
                    }
                  >
                    {group.presets.map((preset) => (
                      <option
                        key={preset.id}
                        value={preset.id}
                        disabled={preset.level === "Manager" && !canAssignAdmin}
                      >
                        {preset.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => applyDepartmentPreset("all-manager")}
                disabled={saving || savingPreset || !canAssignAdmin}
                className="workspace-secondary-action"
              >
                Grant All
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedPresetId("")
                  setBasePresetId("")
                  setSelectedRights([])
                }}
                disabled={saving || savingPreset}
                className="workspace-secondary-action"
              >
                Clear All
              </button>
            </div>
            {activePreset && (
              <p className="text-xs leading-5 text-blue-900 sm:col-span-2">
                <strong className="font-bold">{activePreset.label}:</strong>{" "}
                {activePreset.description}
              </p>
            )}
            {canCustomizePresets && onUpdatePreset && basePreset && selectedPresetId === "" && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 sm:col-span-2">
                <p className="text-xs font-medium text-blue-900">
                  Modified from <strong className="font-bold">{basePreset.label}</strong>.
                  Save this permission set back to the preset?
                </p>
                <button
                  type="button"
                  onClick={handleSavePreset}
                  disabled={saving || savingPreset}
                  className="workspace-secondary-action"
                >
                  {savingPreset ? "Saving preset…" : "Save to Preset"}
                </button>
              </div>
            )}
          </div>

          <div className="workspace-notice mt-4">
            <p className="text-xs font-semibold leading-5 text-blue-900">
              Ticking a module switch enables module access; the switches inside each
              group grant specific Add, Edit, Delete, or Report actions. You can also
              use each module’s preset selector to configure Manager or Employee rights
              per department.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-md border border-red-200 border-l-4 border-l-red-600 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800"
            >
              {error}
            </div>
          )}

          <div className="mt-5">
            <PermissionToggleGrid
              selectedRights={selectedRights}
              disabled={saving || savingPreset}
              onChangeRights={handleChangeRights}
            />
          </div>
        </div>

        <footer className="workspace-drawer-footer">
          <p className="text-xs text-slate-500">
            {actionRightsCount} action permissions selected · Role after save: {userRoleLabels[nextRole]}
            <span className="mt-1 block">
              Permissions: {getUserPermissionLabel({ role: nextRole, rights: selectedRights }, presets)}
            </span>
          </p>
          <div className="ml-auto flex gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={saving || savingPreset}
              className="workspace-secondary-action"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || savingPreset}
              onClick={handleSave}
              className="workspace-primary-action"
            >
              {saving ? "Saving…" : "Save Rights"}
            </button>
          </div>
        </footer>
      </section>
    </div>
  )
}
