import { useEffect, useState } from "react"

import { groupPresetsByDepartment, permissionGroups } from "../../lib/users"
import type { DepartmentPermissionPreset } from "../../types/user"
import PermissionToggleGrid from "./PermissionToggleGrid"

export default function RolePresetsEditor({
  presets,
  loading = false,
  onSavePreset,
  onResetPreset,
}: {
  presets: DepartmentPermissionPreset[]
  loading?: boolean
  onSavePreset: (
    presetId: string,
    payload: { label: string; description: string; rights: string[] },
  ) => Promise<void>
  onResetPreset: (presetId: string) => Promise<void>
}) {
  const [selectedPresetId, setSelectedPresetId] = useState(
    () => presets[0]?.id ?? "sales-manager",
  )
  const activePreset =
    presets.find((preset) => preset.id === selectedPresetId) ?? presets[0] ?? null

  const [label, setLabel] = useState(activePreset?.label ?? "")
  const [description, setDescription] = useState(activePreset?.description ?? "")
  const [selectedRights, setSelectedRights] = useState<string[]>(activePreset?.rights ?? [])
  const [saving, setSaving] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    if (!activePreset) return
    if (activePreset.id !== selectedPresetId) {
      setSelectedPresetId(activePreset.id)
    }
    setLabel(activePreset.label)
    setDescription(activePreset.description)
    setSelectedRights([...activePreset.rights])
    setError("")
  }, [activePreset, selectedPresetId])

  const groupedPresets = groupPresetsByDepartment(presets)
  const actionRightsCount = permissionGroups
    .flatMap((group) => group.permissions.map((permission) => permission.id))
    .filter((id) => selectedRights.includes(id)).length

  const handleSave = async () => {
    if (!activePreset || saving || resetting) return
    const trimmedLabel = label.trim()
    if (!trimmedLabel) {
      setError("Preset label is required.")
      return
    }
    setSaving(true)
    setError("")
    try {
      await onSavePreset(activePreset.id, {
        label: trimmedLabel,
        description: description.trim(),
        rights: selectedRights,
      })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save role preset.")
    } finally {
      setSaving(false)
    }
  }

  const handleReset = async () => {
    if (!activePreset || saving || resetting) return
    setResetting(true)
    setError("")
    try {
      await onResetPreset(activePreset.id)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to reset role preset.")
    } finally {
      setResetting(false)
    }
  }

  return (
    <div className="space-y-4">
      <section
        aria-label="Role preset selector"
        className="workspace-panel space-y-4 p-4"
      >
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
          <label className="block">
            <span className="workspace-label">Department &amp; Role Preset</span>
            <select
              aria-label="Preset to customize"
              value={activePreset?.id ?? ""}
              onChange={(event) => setSelectedPresetId(event.target.value)}
              disabled={loading || saving || resetting}
              className="workspace-control"
            >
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
                    <option key={preset.id} value={preset.id}>
                      {preset.label}
                      {preset.isCustomized ? " (Customized)" : ""}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            {activePreset && (
              <span
                className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${
                  activePreset.isCustomized
                    ? "border-blue-200 bg-blue-50 text-blue-800"
                    : "border-neutral-200 bg-slate-50 text-slate-600"
                }`}
              >
                {activePreset.isCustomized ? "Customized" : "Default"}
              </span>
            )}
            <button
              type="button"
              onClick={handleReset}
              disabled={loading || saving || resetting || !activePreset?.isCustomized}
              className="workspace-secondary-action"
            >
              {resetting ? "Resetting…" : "Reset to Default"}
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={loading || saving || resetting || !activePreset}
              className="workspace-primary-action"
            >
              {saving ? "Saving…" : "Save Preset"}
            </button>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="block">
            <span className="workspace-label">Preset Label</span>
            <input
              type="text"
              aria-label="Preset label"
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              disabled={loading || saving || resetting}
              className="workspace-control"
            />
          </label>
          <label className="block">
            <span className="workspace-label">Description</span>
            <input
              type="text"
              aria-label="Preset description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              disabled={loading || saving || resetting}
              className="workspace-control"
            />
          </label>
        </div>

        <p className="text-xs text-slate-500">
          {actionRightsCount} action permissions selected · Updates apply when assigning this
          preset to new or existing users.
        </p>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-md border border-red-200 border-l-4 border-l-red-600 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800"
        >
          {error}
        </div>
      )}

      <div className="workspace-panel p-4">
        <PermissionToggleGrid
          selectedRights={selectedRights}
          disabled={loading || saving || resetting}
          onChangeRights={(updater) => setSelectedRights(updater)}
        />
      </div>
    </div>
  )
}
