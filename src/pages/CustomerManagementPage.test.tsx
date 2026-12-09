import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter, useLocation } from "react-router"
import { afterEach, expect, test, vi } from "vitest"

import { AuthProvider } from "../components/auth/AuthProvider"
import CustomerManagementPage from "./CustomerManagementPage"

const success = (data: object) => new Response(JSON.stringify({ success: true, data }), {
  status: 200,
  headers: { "Content-Type": "application/json" },
})

const admin = {
  userId: 1,
  empno: "EMP-1",
  email: "admin@example.com",
  role: "administrator",
  status: "active",
  mustChangePassword: false,
}

function customer(number: number, payterm = "30D") {
  return {
    custno: `CUS-${number}`,
    custname: `Customer ${number}`,
    address: `${number} Market Street`,
    payterm,
    is_deleted: false,
    stamp: "ADD admin 2026-10-21 09:00 AM",
  }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function Location() { return <output aria-label="URL">{useLocation().search}</output> }

test("loads customer pages, shows skeletons, and applies server-side payment term filters", async () => {
  let releaseFirstPage: (() => void) | undefined
  const firstPageGate = new Promise<void>((resolve) => { releaseFirstPage = resolve })
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost")
    if (url.pathname === "/api/auth/session") return success({ user: admin })
    if (url.pathname === "/api/customers") {
      expect(init?.credentials).toBe("include")
      const page = Number(url.searchParams.get("page"))
      const payterm = url.searchParams.get("payterm")
      if (page === 1 && !payterm) await firstPageGate
      const status = url.searchParams.get("status")
      const total = status === "archived" ? 3 : payterm ? 7 : 23
      const first = (page - 1) * 10 + 1
      return success({
        customers: Array.from({ length: Math.max(0, Math.min(10, total - first + 1)) }, (_, index) => ({ ...customer(first + index, payterm || ["30D", "45D", "COD"][index % 3]), is_deleted: status === "archived" || (!status && first + index === 3) })),
        pagination: { page, limit: 10, total, totalPages: Math.ceil(total / 10) },
      })
    }
    throw new Error(`Unexpected request: ${url.pathname}`)
  })
  vi.stubGlobal("fetch", fetchMock)
  const user = userEvent.setup()

  render(<MemoryRouter><AuthProvider><CustomerManagementPage /></AuthProvider></MemoryRouter>)
  expect(await screen.findByText("Loading customer records…")).toBeInTheDocument()
  expect(screen.queryByText("Customer 1")).not.toBeInTheDocument()
  releaseFirstPage?.()

  expect(await screen.findByText("Customer 1")).toBeInTheDocument()
  expect(screen.getByText("Showing 1–10 of 23")).toBeInTheDocument()
  expect(within(screen.getByRole("row", { name: /Customer 1 / })).getByText("Net 30")).toBeInTheDocument()
  expect(within(screen.getByRole("row", { name: /Customer 2 / })).getByText("Net 45")).toBeInTheDocument()
  expect(within(screen.getByRole("row", { name: /Customer 3 / })).getByText("COD")).toBeInTheDocument()
  expect(within(screen.getByRole("row", { name: /Customer 3 / })).getByText("Archived")).toBeInTheDocument()
  expect(screen.queryByRole("button", { name: "Edit Customer 3" })).not.toBeInTheDocument()
  await user.click(screen.getByRole("button", { name: "Next" }))
  expect(await screen.findByText("Customer 11")).toBeInTheDocument()
  expect(screen.getByText("Showing 11–20 of 23")).toBeInTheDocument()
  expect(screen.getByRole("button", { name: "Page 2" })).toHaveAttribute("aria-current", "page")

  await user.click(screen.getByRole("button", { name: "Page 3" }))
  expect(await screen.findByText("Customer 21")).toBeInTheDocument()
  expect(screen.getByText("Showing 21–23 of 23")).toBeInTheDocument()
  expect(screen.getByRole("button", { name: "Next" })).toBeDisabled()
  await user.click(screen.getByRole("button", { name: "Previous" }))
  expect(await screen.findByText("Customer 11")).toBeInTheDocument()

  await user.selectOptions(screen.getByLabelText("Payment terms"), "30D")
  await waitFor(() => expect(screen.getByText("Showing 1–7 of 7")).toBeInTheDocument())
  expect(screen.getByRole("button", { name: "Next" })).toBeDisabled()
  expect(fetchMock.mock.calls.some(([input]) => String(input).includes("payterm=30D"))).toBe(true)
  await user.selectOptions(screen.getByLabelText("Status"), "archived")
  await waitFor(() => expect(screen.getByText("Showing 1–3 of 3")).toBeInTheDocument())
  expect(within(screen.getByRole("table")).getAllByText("Archived")).toHaveLength(3)
  expect(fetchMock.mock.calls.some(([input]) => String(input).includes("status=archived"))).toBe(true)
})

test("syncs customer sorting and page size with the URL and API", async () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost")
    if (url.pathname === "/api/auth/session") return success({ user: admin })
    if (url.pathname === "/api/customers") {
      const page = Number(url.searchParams.get("page"))
      const limit = Number(url.searchParams.get("limit"))
      return success({
        customers: [customer((page - 1) * limit + 1)],
        pagination: { page, limit, total: 80, totalPages: Math.ceil(80 / limit) },
      })
    }
    throw new Error(`Unexpected request: ${url.pathname}`)
  })
  vi.stubGlobal("fetch", fetchMock)
  const user = userEvent.setup()

  render(<MemoryRouter initialEntries={["/customers?page=3&limit=25&sortBy=customerId&sortOrder=desc"]}><AuthProvider><CustomerManagementPage /><Location /></AuthProvider></MemoryRouter>)
  expect(await screen.findByText("Customer 51")).toBeInTheDocument()
  expect(screen.getByRole("columnheader", { name: /Customer ID/ })).toHaveAttribute("aria-sort", "descending")
  expect(screen.getByRole("combobox", { name: "Customer rows per page" })).toHaveValue("25")

  await user.click(screen.getByRole("button", { name: /Sort by Customer ID/ }))
  await waitFor(() => expect(screen.getByLabelText("URL")).toHaveTextContent("page=1&limit=25&sortBy=customerId&sortOrder=asc"))
  expect(screen.getByRole("columnheader", { name: /Customer ID/ })).toHaveAttribute("aria-sort", "ascending")

  const pageSize = screen.getByRole("combobox", { name: "Customer rows per page" })
  await waitFor(() => expect(pageSize).toBeEnabled())
  await user.selectOptions(pageSize, "50")
  await waitFor(() => expect(screen.getByLabelText("URL")).toHaveTextContent("page=1&limit=50&sortBy=customerId&sortOrder=asc"))
  await waitFor(() => expect(fetchMock.mock.calls.some(([input]) => {
    const url = new URL(String(input), "http://localhost")
    return url.pathname === "/api/customers" && url.searchParams.get("page") === "1"
      && url.searchParams.get("limit") === "50" && url.searchParams.get("sortBy") === "customerId"
      && url.searchParams.get("sortOrder") === "asc"
  })).toBe(true))
})

test("waits for a pause in typing before searching customers", async () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost")
    if (url.pathname === "/api/auth/session") return success({ user: admin })
    if (url.pathname === "/api/customers") return success({ customers: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 0 } })
    throw new Error(`Unexpected request: ${url.pathname}`)
  })
  vi.stubGlobal("fetch", fetchMock)
  render(<MemoryRouter><AuthProvider><CustomerManagementPage /></AuthProvider></MemoryRouter>)
  await screen.findByText("Showing 0–0 of 0")
  const search = screen.getByRole("searchbox", { name: "Search customers" })
  fireEvent.change(search, { target: { value: "Cu" } })
  fireEvent.change(search, { target: { value: "Cust" } })
  fireEvent.change(search, { target: { value: "Customer" } })
  expect(fetchMock.mock.calls.filter(([input]) => String(input).includes("/api/customers"))).toHaveLength(1)
  await waitFor(() => expect(fetchMock.mock.calls.filter(([input]) => String(input).includes("/api/customers"))).toHaveLength(2))
  expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain("search=Customer")
})

test("explains filtered empty results and clears every customer filter", async () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost")
    if (url.pathname === "/api/auth/session") return success({ user: admin })
    if (url.pathname === "/api/customers") {
      const filtered = Boolean(url.searchParams.get("search") || url.searchParams.get("payterm"))
      return success({
        customers: filtered ? [] : [customer(1)],
        pagination: { page: 1, limit: 10, total: filtered ? 0 : 1, totalPages: filtered ? 0 : 1 },
      })
    }
    throw new Error(`Unexpected request: ${url.pathname}`)
  })
  vi.stubGlobal("fetch", fetchMock)
  const user = userEvent.setup()

  render(<MemoryRouter><AuthProvider><CustomerManagementPage /></AuthProvider></MemoryRouter>)
  await screen.findByText("Customer 1")
  await user.selectOptions(screen.getByLabelText("Payment terms"), "60D")

  expect(await screen.findByText("No customers match your filters")).toBeInTheDocument()
  expect(screen.getByText("Clear the search and filters to see the full customer list.")).toBeInTheDocument()
  await user.click(screen.getByRole("button", { name: "Clear filters" }))

  expect(await screen.findByText("Customer 1")).toBeInTheDocument()
  expect(screen.getByLabelText("Payment terms")).toHaveValue("")
})

test("sends customer edits to the API and updates the directory in-place without re-querying", async () => {
  let saved = false
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost")
    if (url.pathname === "/api/auth/session") return success({ user: admin })
    if (url.pathname === "/api/customers" && init?.method === "GET") {
      return success({ customers: [{ ...customer(1), custname: saved ? "Updated account" : "Customer 1" }], pagination: { page: 1, limit: 10, total: 1, totalPages: 1 } })
    }
    if (url.pathname === "/api/customers/CUS-1" && init?.method === "PUT") {
      expect(init.credentials).toBe("include")
      expect(JSON.parse(String(init.body))).toEqual({ custname: "Updated account", address: "1 Market Street", payterm: "45D" })
      saved = true
      return success({ customer: { ...customer(1, "45D"), custname: "Updated account" } })
    }
    throw new Error(`Unexpected request: ${url.pathname}`)
  })
  vi.stubGlobal("fetch", fetchMock)
  const user = userEvent.setup()

  render(<MemoryRouter><AuthProvider><CustomerManagementPage /></AuthProvider></MemoryRouter>)
  await screen.findByText("Customer 1")
  await user.click(screen.getByRole("button", { name: "Edit Customer 1" }))
  const dialog = screen.getByRole("dialog", { name: "Customer Details" })
  await user.clear(within(dialog).getByRole("textbox", { name: /Customer Name/ }))
  await user.type(within(dialog).getByRole("textbox", { name: /Customer Name/ }), "Updated account")
  await user.selectOptions(within(dialog).getByRole("combobox", { name: /Payment Terms/ }), "45D")
  await user.click(within(dialog).getByRole("button", { name: "Save changes" }))

  expect(await screen.findByText("Updated account")).toBeInTheDocument()
  expect(screen.getByRole("status")).toHaveTextContent("Customer updated successfully")
  const getCustomerCalls = fetchMock.mock.calls.filter(([input, init]) => {
    const url = new URL(String(input), "http://localhost")
    return url.pathname === "/api/customers" && (!init?.method || init?.method === "GET")
  })
  expect(getCustomerCalls).toHaveLength(1)
  await user.click(screen.getByRole("button", { name: "Dismiss notification" }))
  await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument())
})

test("creates and archives customers through the API", async () => {
  let records = [customer(1)]
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost")
    if (url.pathname === "/api/auth/session") return success({ user: admin })
    if (url.pathname === "/api/customers" && init?.method === "GET") {
      return success({ customers: records, pagination: { page: 1, limit: 10, total: records.length, totalPages: 1 } })
    }
    if (url.pathname === "/api/customers" && init?.method === "POST") {
      expect(JSON.parse(String(init.body))).toEqual({ custname: "New account", address: "2 Main Road", payterm: "COD" })
      records = [...records, { ...customer(2, "COD"), custname: "New account", address: "2 Main Road" }]
      return success({ customer: records[1] })
    }
    if (url.pathname === "/api/customers/CUS-2" && init?.method === "DELETE") {
      records = records.map((record) => record.custno === "CUS-2" ? { ...record, is_deleted: true } : record)
      return success({ customer: { ...customer(2), is_deleted: true } })
    }
    if (url.pathname === "/api/customers/CUS-2/restore" && init?.method === "POST") {
      records = records.map((record) => record.custno === "CUS-2" ? { ...record, is_deleted: false } : record)
      return success({ customer: { ...customer(2), is_deleted: false } })
    }
    throw new Error(`Unexpected request: ${url.pathname}`)
  })
  vi.stubGlobal("fetch", fetchMock)
  const user = userEvent.setup()

  render(<MemoryRouter><AuthProvider><CustomerManagementPage /></AuthProvider></MemoryRouter>)
  await screen.findByText("Customer 1")
  await user.click(screen.getByRole("button", { name: "Add customer" }))
  const dialog = screen.getByRole("dialog", { name: "Customer Details" })
  await user.type(within(dialog).getByRole("textbox", { name: /Customer Name/ }), "New account")
  await user.type(within(dialog).getByRole("textbox", { name: /Address/ }), "2 Main Road")
  await user.selectOptions(within(dialog).getByRole("combobox", { name: /Payment Terms/ }), "COD")
  await user.click(within(dialog).getByRole("button", { name: "Create customer" }))
  expect(await screen.findByText("New account")).toBeInTheDocument()
  expect(screen.getByRole("status")).toHaveTextContent("Customer created successfully")

  await user.click(screen.getByRole("button", { name: "Archive New account" }))
  await user.click(screen.getByRole("button", { name: "Yes, Archive Record" }))
  await waitFor(() => expect(within(screen.getByRole("row", { name: /New account/ })).getByText("Archived")).toBeInTheDocument())
  expect(screen.queryByRole("button", { name: "Archive New account" })).not.toBeInTheDocument()
  expect(screen.getByText("Showing 1–2 of 2")).toBeInTheDocument()
  expect(screen.getByRole("status")).toHaveTextContent("Customer archived successfully")
  expect(fetchMock.mock.calls.some(([input, init]) => String(input).endsWith("/CUS-2") && init?.method === "DELETE")).toBe(true)

  await user.click(screen.getByRole("button", { name: "Restore New account" }))
  await waitFor(() => expect(within(screen.getByRole("row", { name: /New account/ })).getByText("Active")).toBeInTheDocument())
  expect(screen.getByRole("status")).toHaveTextContent("Customer restored successfully")
})

test("explains why a customer with active sales cannot be archived", async () => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost")
    if (url.pathname === "/api/auth/session") return success({ user: admin })
    if (url.pathname === "/api/customers" && init?.method === "GET") return success({ customers: [customer(1)], pagination: { page: 1, limit: 10, total: 1, totalPages: 1 } })
    if (url.pathname === "/api/customers/CUS-1" && init?.method === "DELETE") return new Response(JSON.stringify({ success: false, error: { message: "Cannot archive customer while active sales records exist." } }), { status: 409, headers: { "Content-Type": "application/json" } })
    throw new Error(`Unexpected request: ${url.pathname}`)
  }))
  const user = userEvent.setup()
  render(<MemoryRouter><AuthProvider><CustomerManagementPage /></AuthProvider></MemoryRouter>)
  await screen.findByText("Customer 1")
  const archiveTrigger = screen.getByRole("button", { name: "Archive Customer 1" })
  await user.click(archiveTrigger)
  const cancel = screen.getByRole("button", { name: "Cancel" })
  const confirm = screen.getByRole("button", { name: "Yes, Archive Record" })
  expect(cancel).toHaveFocus()
  await user.tab({ shift: true })
  expect(confirm).toHaveFocus()
  await user.tab()
  expect(cancel).toHaveFocus()
  await user.click(screen.getByRole("button", { name: "Yes, Archive Record" }))
  expect(await screen.findByRole("alert")).toHaveTextContent("active sales records")
  expect(screen.getByRole("alertdialog")).toHaveAttribute("aria-describedby", "archive-dialog-description archive-customer-error")
  await user.keyboard("{Escape}")
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
  expect(archiveTrigger).toHaveFocus()
})

test("restricts action buttons for view-only employee role", async () => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost")
    if (url.pathname === "/api/auth/session") return success({ user: { ...admin, role: "employee", rights: ["customers.access"] } })
    if (url.pathname === "/api/customers") return success({ customers: [customer(1)], pagination: { page: 1, limit: 10, total: 1, totalPages: 1 } })
    throw new Error(`Unexpected request: ${url.pathname}`)
  }))

  render(<MemoryRouter><AuthProvider><CustomerManagementPage /></AuthProvider></MemoryRouter>)
  await screen.findByText("Customer 1")

  expect(screen.queryByRole("button", { name: "Add customer" })).not.toBeInTheDocument()
  expect(screen.queryByRole("button", { name: "Edit Customer 1" })).not.toBeInTheDocument()
  expect(screen.queryByRole("button", { name: "Archive Customer 1" })).not.toBeInTheDocument()
})

test("displays conflict error alert when customer creation fails with HTTP 409", async () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost")
    if (url.pathname === "/api/auth/session") return success({ user: admin })
    if (url.pathname === "/api/customers" && init?.method === "GET") {
      return success({ customers: [customer(1)], pagination: { page: 1, limit: 10, total: 1, totalPages: 1 } })
    }
    if (url.pathname === "/api/customers" && init?.method === "POST") {
      return new Response(JSON.stringify({ success: false, error: { message: "A customer with that name already exists" } }), {
        status: 409,
        headers: { "Content-Type": "application/json" }
      })
    }
    throw new Error(`Unexpected request: ${url.pathname}`)
  })
  vi.stubGlobal("fetch", fetchMock)
  const user = userEvent.setup()

  render(<MemoryRouter><AuthProvider><CustomerManagementPage /></AuthProvider></MemoryRouter>)
  await screen.findByText("Customer 1")

  await user.click(screen.getByRole("button", { name: "Add customer" }))
  const dialog = screen.getByRole("dialog", { name: "Customer Details" })
  await user.type(within(dialog).getByRole("textbox", { name: /Customer Name/ }), "Existing Customer")
  await user.type(within(dialog).getByRole("textbox", { name: /Address/ }), "100 Market St")
  await user.selectOptions(within(dialog).getByRole("combobox", { name: /Payment Terms/ }), "30D")
  await user.click(within(dialog).getByRole("button", { name: "Create customer" }))

  expect(await within(dialog).findByRole("alert")).toHaveTextContent("already exists")
})

test("displays error state when customer fetching fails with HTTP 500", async () => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost")
    if (url.pathname === "/api/auth/session") return success({ user: admin })
    if (url.pathname === "/api/customers") {
      return new Response(JSON.stringify({ success: false, error: { message: "Database connection failed" } }), {
        status: 500,
        headers: { "Content-Type": "application/json" }
      })
    }
    throw new Error(`Unexpected request: ${url.pathname}`)
  }))

  render(<MemoryRouter><AuthProvider><CustomerManagementPage /></AuthProvider></MemoryRouter>)
  const alert = await screen.findByRole("alert")
  expect(alert).toHaveTextContent("The service is temporarily unavailable. Please try again.")
  expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument()
})

test("enforces granular per-right permissions (customers.add, customers.edit, customers.delete)", async () => {
  const rows = [customer(1), { ...customer(2), is_deleted: true }]
  const makeFetch = (rights: string[]) => vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost")
    if (url.pathname === "/api/auth/session") return success({ user: { ...admin, role: "employee", rights } })
    if (url.pathname === "/api/customers") return success({ customers: rows, pagination: { page: 1, limit: 10, total: 2, totalPages: 1 } })
    throw new Error(`Unexpected request: ${url.pathname}`)
  })

  // 1. customers.add only: shows Add customer, hides Edit/Archive/Restore and audit columns
  vi.stubGlobal("fetch", makeFetch(["customers.access", "customers.add"]))
  const { unmount: unmountAdd } = render(<MemoryRouter><AuthProvider><CustomerManagementPage /></AuthProvider></MemoryRouter>)
  await screen.findByText("Customer 1")
  expect(screen.getByRole("button", { name: "Add customer" })).toBeInTheDocument()
  expect(screen.queryByRole("button", { name: "Edit Customer 1" })).not.toBeInTheDocument()
  expect(screen.queryByRole("button", { name: "Archive Customer 1" })).not.toBeInTheDocument()
  expect(screen.queryByRole("button", { name: "Restore Customer 2" })).not.toBeInTheDocument()
  expect(screen.queryByRole("columnheader", { name: "Status" })).not.toBeInTheDocument()
  unmountAdd()

  // 2. customers.edit only: shows Edit, hides Add customer/Archive/Restore and audit columns
  vi.stubGlobal("fetch", makeFetch(["customers.access", "customers.edit"]))
  const { unmount: unmountEdit } = render(<MemoryRouter><AuthProvider><CustomerManagementPage /></AuthProvider></MemoryRouter>)
  await screen.findByText("Customer 1")
  expect(screen.queryByRole("button", { name: "Add customer" })).not.toBeInTheDocument()
  expect(screen.getByRole("button", { name: "Edit Customer 1" })).toBeInTheDocument()
  expect(screen.queryByRole("button", { name: "Archive Customer 1" })).not.toBeInTheDocument()
  expect(screen.queryByRole("button", { name: "Restore Customer 2" })).not.toBeInTheDocument()
  expect(screen.queryByRole("columnheader", { name: "Status" })).not.toBeInTheDocument()
  unmountEdit()

  // 3. customers.delete only (without audit.restore): shows Archive, hides Add customer/Edit/Restore and audit columns
  vi.stubGlobal("fetch", makeFetch(["customers.access", "customers.delete"]))
  const { unmount: unmountDelete } = render(<MemoryRouter><AuthProvider><CustomerManagementPage /></AuthProvider></MemoryRouter>)
  await screen.findByText("Customer 1")
  expect(screen.queryByRole("button", { name: "Add customer" })).not.toBeInTheDocument()
  expect(screen.queryByRole("button", { name: "Edit Customer 1" })).not.toBeInTheDocument()
  expect(screen.getByRole("button", { name: "Archive Customer 1" })).toBeInTheDocument()
  expect(screen.queryByRole("button", { name: "Restore Customer 2" })).not.toBeInTheDocument()
  expect(screen.queryByRole("columnheader", { name: "Status" })).not.toBeInTheDocument()
  expect(screen.queryByRole("columnheader", { name: "Last change" })).not.toBeInTheDocument()
  unmountDelete()

  // 4. customers.access + audit.restore: shows Restore and audit columns, hides Add customer/Edit/Archive
  vi.stubGlobal("fetch", makeFetch(["customers.access", "audit.restore"]))
  render(<MemoryRouter><AuthProvider><CustomerManagementPage /></AuthProvider></MemoryRouter>)
  await screen.findByText("Customer 1")
  expect(screen.queryByRole("button", { name: "Add customer" })).not.toBeInTheDocument()
  expect(screen.queryByRole("button", { name: "Edit Customer 1" })).not.toBeInTheDocument()
  expect(screen.queryByRole("button", { name: "Archive Customer 1" })).not.toBeInTheDocument()
  expect(screen.getByRole("button", { name: "Restore Customer 2" })).toBeInTheDocument()
  expect(screen.getByRole("columnheader", { name: "Status" })).toBeInTheDocument()
  expect(screen.getByRole("columnheader", { name: "Last change" })).toBeInTheDocument()
})

test("keeps customer active on HTTP 409/403 archive failure and validates boundary input lengths", async () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost")
    if (url.pathname === "/api/auth/session") return success({ user: admin })
    if (url.pathname === "/api/customers" && (!init?.method || init.method === "GET")) {
      return success({ customers: [customer(1)], pagination: { page: 1, limit: 10, total: 1, totalPages: 1 } })
    }
    if (url.pathname === "/api/customers/CUS-1" && init?.method === "DELETE") {
      return new Response(JSON.stringify({ success: false, error: { message: "Insufficient permissions", statusCode: 403 } }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      })
    }
    throw new Error(`Unexpected request: ${url.pathname}`)
  })
  vi.stubGlobal("fetch", fetchMock)
  const user = userEvent.setup()

  render(<MemoryRouter><AuthProvider><CustomerManagementPage /></AuthProvider></MemoryRouter>)
  await screen.findByText("Customer 1")

  // Boundary validation on CustomerPanel (name > 20 chars, address > 50 chars)
  await user.click(screen.getByRole("button", { name: "Add customer" }))
  const dialog = screen.getByRole("dialog", { name: "Customer Details" })
  fireEvent.change(within(dialog).getByRole("textbox", { name: /Customer Name/ }), { target: { value: "A".repeat(21) } })
  fireEvent.change(within(dialog).getByRole("textbox", { name: /Address/ }), { target: { value: "B".repeat(51) } })
  await user.click(within(dialog).getByRole("button", { name: "Create customer" }))
  expect(within(dialog).getByText("Customer Name must be 20 characters or fewer.")).toBeInTheDocument()
  expect(within(dialog).getByText("Address must be 50 characters or fewer.")).toBeInTheDocument()
  expect(fetchMock.mock.calls.some(([input, init]) => String(input).includes("/api/customers") && init?.method === "POST")).toBe(false)
  await user.keyboard("{Escape}")

  // HTTP 403 on archive keeps customer Active and surfaces error alert
  await user.click(screen.getByRole("button", { name: "Archive Customer 1" }))
  await user.click(screen.getByRole("button", { name: "Yes, Archive Record" }))
  expect(await screen.findByRole("alert")).toHaveTextContent("You do not have permission to do that.")
  await user.click(screen.getByRole("button", { name: "Cancel" }))
  expect(within(screen.getByRole("row", { name: /Customer 1 / })).getByText("Active")).toBeInTheDocument()
})

