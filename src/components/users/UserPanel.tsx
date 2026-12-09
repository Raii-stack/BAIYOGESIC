import { useEffect, useState, type FormEvent } from "react"

import type { UserCreateInput, UserUpdateInput } from "../../lib/user-api"
import { departmentPermissionPresets, userRoleLabels } from "../../lib/users"
import type { AvailableEmployee, DepartmentPermissionPreset, SystemUser, UserRole } from "../../types/user"
import { DashboardIcon } from "../dashboard/DashboardComponents"

type UserPanelProps = {
  user: SystemUser | null
  open: boolean
  isSuperAdmin: boolean
  isItAdmin?: boolean
  presets?: DepartmentPermissionPreset[]
  currentUserId: string
  availableEmployees: AvailableEmployee[]
  onClose: () => void
  onCreate: (input: UserCreateInput) => Promise<void>
  onUpdate: (userId: string, input: UserUpdateInput) => Promise<void>
}

function suggestPresetForEmployee(emp?: AvailableEmployee): string {
  if (!emp) return ""
  const dept = (emp.departmentName || "").toLowerCase()
  const job = (emp.jobTitle || "").toLowerCase()
  const isManagerLevel =
    job.includes("manager") ||
    job.includes("president") ||
    job.includes("supervisor") ||
    job.includes("director")

  if (dept.includes("sales")) {
    return isManagerLevel ? "sales-manager" : "sales-employee"
  }
  if (dept.includes("human") || dept.includes("hr")) {
    return isManagerLevel ? "hr-manager" : "hr-employee"
  }
  if (dept.includes("account") || dept.includes("finance") || dept.includes("executive")) {
    return isManagerLevel ? "accounting-manager" : "accounting-employee"
  }
  if (dept.includes("inventory") || dept.includes("warehouse") || dept.includes("product")) {
    return isManagerLevel ? "inventory-manager" : "inventory-employee"
  }
  return isManagerLevel ? "all-manager" : "all-employee"
}

export default function UserPanel({
  user,
  open,
  isSuperAdmin,
  isItAdmin = false,
  presets = departmentPermissionPresets,
  currentUserId,
  availableEmployees,
  onClose,
  onCreate,
  onUpdate,
}: UserPanelProps) {
  const [selectedEmpno, setSelectedEmpno] = useState("")
  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [email, setEmail] = useState("")
  const [role, setRole] = useState<UserRole>("employee")
  const [presetId, setPresetId] = useState("")
  const [password, setPassword] = useState("")
  const [mustChangePassword, setMustChangePassword] = useState(true)
  const [firstNameError, setFirstNameError] = useState("")
  const [lastNameError, setLastNameError] = useState("")
  const [emailError, setEmailError] = useState("")
  const [passwordError, setPasswordError] = useState("")
  const [saveError, setSaveError] = useState("")
  const [saving, setSaving] = useState(false)

  const isEditing = Boolean(user)
  const isEditingSelf = Boolean(user && String(user.userId) === String(currentUserId))

  useEffect(() => {
    if (!open) return

    setSelectedEmpno("")
    setFirstName(user?.firstName ?? "")
    setLastName(user?.lastName ?? "")
    setEmail(user?.email ?? "")
    setRole(user?.role ?? "employee")
    setPresetId("")
    setPassword("")
    setMustChangePassword(user ? Boolean(user.mustChangePassword) : true)
    setFirstNameError("")
    setLastNameError("")
    setEmailError("")
    setPasswordError("")
    setSaveError("")
  }, [open, user])

  useEffect(() => {
    if (!open) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) onClose()
    }
    window.addEventListener("keydown", closeOnEscape)
    return () => window.removeEventListener("keydown", closeOnEscape)
  }, [onClose, open, saving])

  const handleSelectEmployee = (empno: string) => {
    setSelectedEmpno(empno)
    const found = availableEmployees.find((emp) => emp.empno === empno)
    if (found) {
      setFirstName(found.firstName)
      setLastName(found.lastName)
      setEmail(found.email)
      setPresetId(suggestPresetForEmployee(found))
      setFirstNameError("")
      setLastNameError("")
      setEmailError("")
    }
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()

    const trimmedFirst = firstName.trim()
    const trimmedLast = lastName.trim()
    const trimmedEmail = email.trim().toLowerCase()

    const nextFirstError = !trimmedFirst
      ? "First name is required."
      : trimmedFirst.length > 15
        ? "First name must be 15 characters or fewer."
        : ""
    const nextLastError = !trimmedLast
      ? "Last name is required."
      : trimmedLast.length > 15
        ? "Last name must be 15 characters or fewer."
        : ""
    const nextEmailError = !trimmedEmail
      ? "Email is required."
      : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)
        ? "Enter a valid email address."
        : ""
    const nextPasswordError = !isEditing
      ? password.length < 8
        ? "Temporary password must be at least 8 characters."
        : ""
      : password && password.length < 8
        ? "New password must be at least 8 characters."
        : ""

    setFirstNameError(nextFirstError)
    setLastNameError(nextLastError)
    setEmailError(nextEmailError)
    setPasswordError(nextPasswordError)

    if (nextFirstError || nextLastError || nextEmailError || nextPasswordError) {
      return
    }

    setSaving(true)
    setSaveError("")
    try {
      const selectedPreset = presets.find((p) => p.id === presetId)
      if (user) {
        await onUpdate(user.userId, {
          firstName: trimmedFirst,
          lastName: trimmedLast,
          email: trimmedEmail,
          role,
          password: password || undefined,
          mustChangePassword: password ? mustChangePassword : undefined,
        })
      } else {
        await onCreate({
          empno: selectedEmpno || undefined,
          firstName: trimmedFirst,
          lastName: trimmedLast,
          email: trimmedEmail,
          role,
          password,
          mustChangePassword,
          rights: selectedPreset ? selectedPreset.rights : undefined,
        })
      }
      onClose()
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Unable to save user account.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className={`fixed inset-0 z-50 ${open ? "pointer-events-auto" : "pointer-events-none"}`}
      aria-hidden={!open}
      inert={!open}
    >
      <button
        type="button"
        aria-label="Close user details"
        onClick={() => {
          if (!saving) onClose()
        }}
        tabIndex={open ? 0 : -1}
        className={`absolute inset-0 bg-black/45 transition-opacity duration-200 ${
          open ? "opacity-100" : "opacity-0"
        }`}
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="user-panel-title"
        className={`absolute inset-y-0 right-0 flex w-full max-w-xl flex-col border-l border-neutral-200 bg-white shadow-xl workspace-drawer transition-transform duration-300 ease-out ${
          open ? "translate-x-0" : "translate-x-full"
        }`}
      >
        <header className="workspace-drawer-header">
          <div>

            <h2
              id="user-panel-title"
              className="mt-2 text-2xl font-bold tracking-[-0.03em] text-slate-950"
            >
              {isEditing ? "Edit User Account" : "Add User Account"}
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              {isEditing
                ? "Update account details, system role, or reset the user’s password."
                : "Provision a login account for an employee and assign their system role."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!saving) onClose()
            }}
            aria-label="Close user details"
            className="workspace-icon-action"
          >
            <DashboardIcon name="close" className="h-5 w-5" />
          </button>
        </header>

        <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
          <div className="workspace-drawer-body">
            <div className="workspace-notice">
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-blue-900">
                Role hierarchy
              </p>
              <p className="mt-1 text-xs leading-5 text-blue-800">
                {isSuperAdmin
                  ? "Superadmins can assign Superadmin, IT Admin, Admin, or Employee roles. Employee accounts use granular module rights."
                  : isItAdmin ? "IT Admin can manage employee and department-manager accounts. Business modules remain unavailable." : "Admins can manage Employee accounts within their department scope."}
              </p>
            </div>

            <div className="mt-6 space-y-4">
              {!isEditing && availableEmployees.length > 0 && (
                <label className="block">
                  <span className="workspace-label workspace-label--row">
                    Link to Existing Employee
                    <span className="font-medium text-slate-400">Optional</span>
                  </span>
                  <select
                    value={selectedEmpno}
                    onChange={(event) => handleSelectEmployee(event.target.value)}
                    className="workspace-control"
                  >
                    <option value="">Create new employee record automatically</option>
                    {availableEmployees.map((emp) => (
                      <option key={emp.empno} value={emp.empno}>
                        #{emp.empno} — {emp.name} ({emp.email})
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {isEditing && (
                <label className="block">
                  <span className="workspace-label">Employee No</span>
                  <input
                    type="text"
                    readOnly
                    value={user?.empno ?? "—"}
                    className="workspace-control"
                  />
                </label>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="workspace-label workspace-label--row">
                    First Name
                    <span className="font-medium text-slate-400">Required</span>
                  </span>
                  <input
                    type="text"
                    value={firstName}
                    maxLength={15}
                    onChange={(event) => {
                      setFirstName(event.target.value)
                      if (firstNameError) setFirstNameError("")
                    }}
                    placeholder="First name"
                    aria-invalid={Boolean(firstNameError)}
                    className={`workspace-control ${
                      firstNameError
                        ? "border-red-500 shadow-[0_0_0_3px] shadow-red-50"
                        : "border-slate-300 hover:border-slate-400 focus:border-blue-700 focus:shadow-[0_0_0_3px] focus:shadow-blue-100"
                    }`}
                  />
                  {firstNameError && (
                    <p className="mt-2 text-xs font-medium leading-4 text-red-600">{firstNameError}</p>
                  )}
                </label>

                <label className="block">
                  <span className="workspace-label workspace-label--row">
                    Last Name
                    <span className="font-medium text-slate-400">Required</span>
                  </span>
                  <input
                    type="text"
                    value={lastName}
                    maxLength={15}
                    onChange={(event) => {
                      setLastName(event.target.value)
                      if (lastNameError) setLastNameError("")
                    }}
                    placeholder="Last name"
                    aria-invalid={Boolean(lastNameError)}
                    className={`workspace-control ${
                      lastNameError
                        ? "border-red-500 shadow-[0_0_0_3px] shadow-red-50"
                        : "border-slate-300 hover:border-slate-400 focus:border-blue-700 focus:shadow-[0_0_0_3px] focus:shadow-blue-100"
                    }`}
                  />
                  {lastNameError && (
                    <p className="mt-2 text-xs font-medium leading-4 text-red-600">{lastNameError}</p>
                  )}
                </label>
              </div>

              <label className="block">
                <span className="workspace-label workspace-label--row">
                  Work Email
                  <span className="font-medium text-slate-400">Required</span>
                </span>
                <input
                  type="email"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value)
                    if (emailError) setEmailError("")
                  }}
                  placeholder="name@hope.inc"
                  aria-invalid={Boolean(emailError)}
                  className={`workspace-control ${
                    emailError
                      ? "border-red-500 shadow-[0_0_0_3px] shadow-red-50"
                      : "border-slate-300 hover:border-slate-400 focus:border-blue-700 focus:shadow-[0_0_0_3px] focus:shadow-blue-100"
                  }`}
                />
                {emailError && (
                  <p className="mt-2 text-xs font-medium leading-4 text-red-600">{emailError}</p>
                )}
              </label>

              <label className="block">
                <span className="workspace-label workspace-label--row">
                  Account Role
                  <span className="font-medium text-slate-400">
                    {isEditingSelf
                      ? "Cannot change your own role"
                      : isSuperAdmin
                        ? "Select role"
                        : "Employee only"}
                  </span>
                </span>
                <select
                  value={role}
                  disabled={(!isSuperAdmin && !isItAdmin) || isEditingSelf}
                  aria-describedby={user && role !== user.role ? "role-permission-reset" : undefined}
                  onChange={(event) => setRole(event.target.value as UserRole)}
                  className="workspace-control disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
                >
                  {isSuperAdmin && <option value="it_admin">IT Admin (Account Administration)</option>}
                  {isSuperAdmin && <option value="superadmin">Superadmin (System Owner)</option>}
                  {(isSuperAdmin || isItAdmin) && <option value="admin">{userRoleLabels.admin}</option>}
                  <option value="employee">Employee (Granular Rights)</option>
                </select>
              </label>

              {user && role !== user.role && (
                <p id="role-permission-reset" className="text-xs text-slate-600">
                  {role === "employee"
                    ? "Saving this role replaces current permissions with Employee read-only access to Customers, Products, Human Resources, and Sales."
                    : role === "it_admin" ? "IT Admin is limited to account administration; business permissions do not apply." : "Saving this role replaces current permissions with full access to all modules."}
                  {" "}Use Rights to customize permissions afterward.
                </p>
              )}

              {!isEditing && role === "employee" && (
                <label className="block">
                  <span className="workspace-label workspace-label--row">
                    Department &amp; Role Permission Preset
                    <span className="font-medium text-slate-400">Pre-selected rights</span>
                  </span>
                  <select
                    aria-label="Department permission preset"
                    value={presetId}
                    onChange={(event) => setPresetId(event.target.value)}
                    className="workspace-control"
                  >
                    <option value="">Default Employee (Read-Only Modules)</option>
                    {presets.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label className="block">
                <span className="workspace-label workspace-label--row">
                  {isEditing ? "Reset Password" : "Temporary Password"}
                  <span className="font-medium text-slate-400">
                    {isEditing ? "Leave blank to keep current" : "Min. 8 characters"}
                  </span>
                </span>
                <input
                  type="password"
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value)
                    if (passwordError) setPasswordError("")
                  }}
                  placeholder={isEditing ? "••••••••" : "Enter temporary password"}
                  aria-invalid={Boolean(passwordError)}
                  className={`workspace-control ${
                    passwordError
                      ? "border-red-500 shadow-[0_0_0_3px] shadow-red-50"
                      : "border-slate-300 hover:border-slate-400 focus:border-blue-700 focus:shadow-[0_0_0_3px] focus:shadow-blue-100"
                  }`}
                />
                {passwordError && (
                  <p className="mt-2 text-xs font-medium leading-4 text-red-600">{passwordError}</p>
                )}
              </label>

              {(!isEditing || password.length > 0) && (
                <label className="flex items-center gap-3 rounded-md border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={mustChangePassword}
                    onChange={(event) => setMustChangePassword(event.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-800 focus:ring-blue-700"
                  />
                  Require user to change password on next sign-in
                </label>
              )}
            </div>
          </div>

          <footer className="workspace-drawer-footer">
            {saveError && (
              <p role="alert" className="mr-auto text-xs font-semibold text-red-700">
                {saveError}
              </p>
            )}
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="workspace-secondary-action"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="workspace-primary-action"
            >
              {saving ? "Saving…" : isEditing ? "Save changes" : "Create user"}
            </button>
          </footer>
        </form>
      </aside>
    </div>
  )
}
