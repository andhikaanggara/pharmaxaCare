"use server";

import { createClient } from "@/utils/supabase/server";
import { fetchAll } from "@/lib/fetch-all";
import { payrollPeriod } from "@/lib/periods";

export type ExportData = {
  period: { start: string; end: string };
  staff: { id: string; name: string; role: string }[];
  attendances: { date: string; shift: string; staff_id: string }[];
  visits: {
    date: string;
    shift: string;
    department: string;
    guarantor: string;
    care: string | null;
  }[];
  treatments: {
    date: string;
    shift: string;
    name: string;
    patient: string;
    operator_staff_id: string | null;
    assistant_staff_id: string | null;
  }[];
  prescriptions: {
    date: string;
    shift: string;
    pharmacist_staff_id: string | null;
    department: string;
    guarantor: string;
    type: string;
  }[];
};

const day = (s: string | null) => (s ?? "").slice(0, 10);

export async function getMonthlyExportData(
  periodDay: string,
): Promise<ExportData> {
  // TODO: tolak jika pengguna bukan owner (data gaji sensitif); pengecekan harus di sini, bukan hanya di tombol
  const supabase = await createClient();
  const p = payrollPeriod(periodDay);

  const [staff, att, visits, tx, rx] = await Promise.all([
    fetchAll<{ id: string; name: string; roles: { name: string } | null }>(
      (a, b) =>
        supabase
          .from("staff")
          .select("id, name, roles ( name )")
          .order("id")
          .range(a, b),
    ),
    fetchAll<{ date: string; shift: string; staff_id: string }>((a, b) =>
      supabase
        .from("attendances")
        .select("date, shift, staff_id")
        .gte("date", p.start)
        .lte("date", p.end)
        .order("id")
        .range(a, b),
    ),
    fetchAll<{
      admission_date: string;
      admission_shift: string;
      department: string | null;
      guarantor: string | null;
      care: string | null;
    }>((a, b) =>
      supabase
        .from("visits")
        .select("admission_date, admission_shift, department, guarantor, care")
        .gte("admission_date", p.start)
        .lte("admission_date", p.end)
        .order("id")
        .range(a, b),
    ),
    fetchAll<{
      treatment_date: string;
      treatment_shift: string;
      operator_staff_id: string | null;
      assistant_staff_id: string | null;
      treatments: { name: string } | null;
      visits: { patients: { name: string } | null } | null;
    }>((a, b) =>
      supabase
        .from("visit_treatments")
        .select(
          "treatment_date, treatment_shift, operator_staff_id, assistant_staff_id, treatments ( name ), visits!visit_id ( patients ( name ) )",
        )
        .gte("treatment_date", p.start)
        .lt("treatment_date", p.endExclusive)
        .order("id")
        .range(a, b),
    ),
    fetchAll<{
      prescription_date: string;
      prescription_shift: string;
      prescription_type: string | null;
      pharmacist_staff_id: string | null;
      visits: { department: string | null; guarantor: string | null } | null;
    }>((a, b) =>
      supabase
        .from("visit_prescriptions")
        .select(
          "prescription_date, prescription_shift, prescription_type, pharmacist_staff_id, visits!visit_id ( department, guarantor )",
        )
        .gte("prescription_date", p.start)
        .lte("prescription_date", p.end)
        .order("id")
        .range(a, b),
    ),
  ]);

  return {
    period: { start: p.start, end: p.end },
    staff: staff.map((s) => ({
      id: s.id,
      name: s.name,
      role: s.roles?.name.trim().toLowerCase() ?? "",
    })),
    attendances: att,
    visits: visits.map((v) => ({
      date: day(v.admission_date),
      shift: v.admission_shift,
      department: v.department ?? "",
      guarantor: v.guarantor ?? "",
      care: v.care,
    })),
    treatments: tx.map((t) => ({
      date: day(t.treatment_date),
      shift: t.treatment_shift,
      name: t.treatments?.name ?? "-",
      patient: t.visits?.patients?.name ?? "-",
      operator_staff_id: t.operator_staff_id,
      assistant_staff_id: t.assistant_staff_id,
    })),
    prescriptions: rx.map((r) => ({
      date: day(r.prescription_date),
      shift: r.prescription_shift,
      type: r.prescription_type ?? "",
      pharmacist_staff_id: r.pharmacist_staff_id,
      department: r.visits?.department ?? "",
      guarantor: r.visits?.guarantor ?? "",
    })),
  };
}
