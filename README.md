# PharmaxaCare

![Next.js](https://img.shields.io/badge/Next.js-App_Router-black?logo=nextdotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Postgres_+_RLS-3ECF8E?logo=supabase&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind-shadcn%2Fui-06B6D4?logo=tailwindcss&logoColor=white)

**A clinic and pharmacy operations system: patient visits, treatments, prescriptions, billing and receivables, cash ledger, staff KPI, and payroll-ready Excel exports.**
Built for the daily workflow of a real primary-care clinic, replacing spreadsheets and hand-typed chat reports.

**Live demo:** https://pharmaxacare.vercel.app
_Demo mode: a guest account only sees synthetic demo data (isolated with Row Level Security)._

| Visit board                                | Dashboard & KPI                                  | WhatsApp report review                        |
| ------------------------------------------ | ------------------------------------------------ | --------------------------------------------- |
| ![Visits](docs/screenshots/ss-visits.webp) | ![Dashboard](docs/screenshots/ss-dashboard.webp) | ![Report](docs/screenshots/ss-report-wa.webp) |

---

## The problem

The clinic ran on spreadsheets and chat messages: the same visit was typed several times, staff payroll was calculated by hand from attendance sheets, and the owner received daily reports that were assembled manually every night.

PharmaxaCare records each event once (visit, treatment, prescription, payment) in a relational database and **derives every report, KPI, and payroll sheet from that single source of truth**.

## What it does

| Module                      | Highlights                                                                                                                                                                                                             |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Visit management**        | Register visits (including new patients on the spot), assign doctor/nurse, diagnosis (searchable master data), care type, and room for inpatients/home visits. One-click flows that adapt to the visit type.           |
| **Treatments**              | Multiple treatments per visit, each with operator, assistant, date, and shift. Follow-up treatments for inpatients are append-only, so two shifts never overwrite each other. Edit or delete a single treatment group. |
| **Prescriptions & billing** | One form adapts to outpatient vs. inpatient flows. Billed vs. paid amounts, payment methods, installment settlements, and automatic receivable (piutang) tracking. Discharge is derived from the payment record.       |
| **Inpatient board**         | Live list of admitted patients per room with treatment history and quick actions.                                                                                                                                      |
| **Pharmacy OTC sales**      | Over-the-counter sales with multiple items, payment method, and per-staff attribution.                                                                                                                                 |
| **Cash ledger**             | Opening balance, cash deposits, and expenses with a **shift-chained running balance** (Pagi → Sore → Malam). Closing balance is computed, never typed.                                                                 |
| **Dashboard**               | KPI cards, monthly charts (visit trend, shift load, guarantor/department split, top diagnoses and treatments), and a staff performance table.                                                                          |
| **Reports**                 | Daily WhatsApp reports (registration, nurse, pharmacy, finance, inpatient meals) generated from live data, with a review-and-edit step before sending.                                                                 |
| **Payroll export**          | One-click Excel workbook with **one sheet per staff member**, role-specific columns, and native `SUM` formulas, aligned to the 28th → 27th payroll cycle.                                                              |
| **Attendance**              | Shift attendance per staff, feeding both reports and payroll.                                                                                                                                                          |
| **Master data**             | CRUD for patients, staff, roles, treatments, and diagnoses, plus bulk patient import from Excel (dry-run preview, row-level errors, duplicate detection).                                                              |

## Engineering highlights

- **Correct dates and shifts.** Date-only values are stored and compared as `yyyy-MM-dd` strings to avoid timezone drift. Shifts that cross midnight are handled explicitly, and forms default date and shift from the current time.
- **Data isolation with RLS.** Every table carries an `is_demo` flag and a shared `can_access_row()` policy, so demo and production data never mix in the same database.
- **One schema, two layers.** Zod schemas are shared between React Hook Form (client) and Server Actions (server). A form schema (with `Date`) and a payload schema (with string dates) are derived from the same base, so rules are written once.
- **Typed server actions.** All mutations go through an `authAction` wrapper that authenticates, catches errors, and returns a typed `{ ok } | { error }` result.
- **Safe multi-table writes.** Replace operations insert new rows first, delete old ones, verify the deleted row count (RLS blocks silently, so counts are checked), and roll back on failure.
- **Beyond the 1,000-row API limit.** Large reads use a paginated `fetchAll` helper, and date-range filters are URL-driven (shareable, server-fetched).
- **Pure, config-driven report generators.** Report text, balance chaining, and payroll aggregation are plain functions. Layouts and labels live in configuration objects, so changing a report does not touch the logic.
- **Reusable UI building blocks.** Generic `SearchableSelect<T>` (with inline "create new"), `DatePicker`, `CurrencyInput`, and a shared `DialogForm` shell.

## Data model

```mermaid
erDiagram
  patients ||--o{ visits : has
  staff ||--o{ visits : "registers / treats"
  diagnoses ||--o{ visits : diagnosed_as
  visits ||--o{ visit_treatments : has
  treatments ||--o{ visit_treatments : performed
  visits ||--o{ visit_prescriptions : has
  visits ||--o{ visit_payments : has
  staff ||--o{ visit_treatments : "operator / assistant"
  staff ||--o{ visit_prescriptions : dispenses
  staff ||--o{ visit_payments : cashier
  staff ||--o{ otc_sales : sells
  staff ||--o{ cash_entries : records
  staff ||--o{ attendances : attends
  roles ||--o{ staff : assigned
```

## Tech stack

| Area               | Tools                                                                        |
| ------------------ | ---------------------------------------------------------------------------- |
| Framework          | Next.js (App Router, Server Components, Server Actions), TypeScript          |
| UI                 | Tailwind CSS, shadcn/ui (Radix + Base UI), Recharts via shadcn Chart, Lucide |
| Forms & validation | React Hook Form, Zod, `@hookform/resolvers`                                  |
| Backend            | Supabase (PostgreSQL, Auth, Row Level Security)                              |
| Files              | ExcelJS (export), SheetJS (import), file-saver                               |
| Utilities          | date-fns, sonner                                                             |
| Hosting            | Vercel                                                                       |

## Demo & local setup

The application is hosted and available to explore directly via the **Live demo** link above using the demo account (`is_demo` isolated with RLS).

## Project structure (simplified)

```
app/
  visits/        visit board, forms, server actions, shared Zod schemas
  dashboard/     KPI, charts, staff performance, cash ledger, exports
  master-*/      patients, staff, roles, treatments, diagnoses
  attendance/    shift attendance and payroll-period export
lib/             payroll period (28→27), shift detection, cash balance, fetch-all
components/     searchable-select, date-picker, currency-input, dialog-form
utils/           Supabase clients, authAction
```

## Roadmap

- [x] Visit, treatment, prescription, payment, and receivable flows
- [x] Inpatient board and follow-up treatments
- [x] Pharmacy OTC sales and cash ledger with chained balances
- [x] Dashboard KPIs, charts, and staff performance (28→27 cycle)
- [x] WhatsApp report generator with review step
- [x] Payroll Excel export (one sheet per staff)

## About

Built by **Andhika**, a pharmacist turned full-stack developer. The requirements come from running a clinic day to day, not from a tutorial. Open to freelance projects and remote roles, especially healthcare, operations, and internal-tools work.

- Contact: andhika.anggara2127@gmail.com
- LinkedIn: https://www.linkedin.com/in/andhikaanggara/
- Upwork: https://www.upwork.com/freelancers/~01a05934cd2bd4fce8?mp_source=share

---

<details>
<summary><strong>Ringkasan (Bahasa Indonesia)</strong></summary>

**PharmaxaCare** adalah sistem operasional klinik dan apotek: kunjungan pasien, tindakan, resep, pembayaran dan piutang, buku kas per shift, KPI staf, serta export Excel untuk penggajian.

- Satu kali input (kunjungan, tindakan, resep, pembayaran), semua laporan dan KPI dihitung otomatis dari data yang sama.
- Laporan harian untuk WhatsApp (pendaftaran, perawat, farmasi, keuangan) dibuat otomatis, bisa diperiksa dan diedit sebelum dikirim.
- Export bulanan Excel: satu sheet per staf, sesuai periode gaji tanggal 28 sampai 27.
- Saldo kas dihitung berantai antar shift (Pagi, Sore, Malam), tanpa input manual saldo sisa.
- Data demo dan data asli dipisahkan lewat Row Level Security, jadi demo publik aman.

Dibangun oleh apoteker yang beralih menjadi developer, berdasarkan kebutuhan operasional klinik sehari-hari. Terbuka untuk proyek freelance dan kerja remote.

</details>
