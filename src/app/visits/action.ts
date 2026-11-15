"use server";

import { revalidatePath } from "next/cache";
import { authAction } from "@/utils/action";
import {
  PatientRegistrationPayload,
  PatientRegistrationPayloadSchema,
  SettlementPayload,
  SettlementPayloadSchema,
} from "./schema";

const PATH = "/dashboard/visits";


// patient action
export async function savePatientRegistration(
  visitId: string,
  input: PatientRegistrationPayload,
) {
  return authAction(async ({ supabase }) => {
    const parsed = PatientRegistrationPayloadSchema.safeParse(input);
    if (!parsed.success) {
      throw new Error(parsed.error.issues[0]?.message ?? "Data tidak valid");
    }
    const v = parsed.data;

    const { data: visit, error: visitError } = await supabase
      .from("visits")
      .select("id, patient_id")
      .eq("id", visitId)
      .maybeSingle();
    if (visitError) throw new Error(visitError.message);
    if (!visit)
      throw new Error("Kunjungan tidak ditemukan atau tidak dapat diakses");

    const { data: patient, error: patientError } = await supabase
      .from("patients")
      .update({
        name: v.name,
        gender: v.gender,
        birth_date: v.birth_date,
        phone: v.phone,
        address: v.address,
        patient_group: v.patient_group,
        is_new: v.patient_type === "Baru",
      })
      .eq("id", visit.patient_id)
      .select("id")
      .maybeSingle();
    if (patientError) throw new Error(patientError.message);
    if (!patient)
      throw new Error("Data pasien tidak dapat diubah (cek akses/RLS)");

    const { data: updated, error: regError } = await supabase
      .from("visits")
      .update({ registration_staff_id: v.registration_staff_id })
      .eq("id", visitId)
      .select("id")
      .maybeSingle();
    if (regError) throw new Error(regError.message);
    if (!updated)
      throw new Error("Kunjungan tidak dapat diubah (cek akses/RLS)");

    revalidatePath(PATH);
    return updated;
  });
}


export async function settleReceivable(
  visitId: string,
  input: SettlementPayload,
) {
  return authAction(async ({ supabase, isGuest }) => {
    const parsed = SettlementPayloadSchema.safeParse(input);
    if (!parsed.success) {
      throw new Error(parsed.error.issues[0]?.message ?? "Data tidak valid");
    }
    const v = parsed.data;

    const { data: pays, error: payError } = await supabase
      .from("visit_payments")
      .select("billed_amount, amount, is_settlement")
      .eq("visit_id", visitId);
    if (payError) throw new Error(payError.message);

    const initial = (pays ?? []).find((p) => !p.is_settlement);
    if (!initial) throw new Error("Pembayaran awal belum ada");
    const remaining =
      initial.billed_amount - (pays ?? []).reduce((s, p) => s + p.amount, 0);
    if (remaining <= 0) throw new Error("Tagihan sudah lunas");
    if (v.amount > remaining) {
      throw new Error(
        `Melebihi sisa tagihan (Rp${remaining.toLocaleString("id-ID")})`,
      );
    }

    const { error } = await supabase.from("visit_payments").insert({
      visit_id: visitId,
      billed_amount: 0, // nominal tagihan hanya ada di pembayaran awal
      amount: v.amount,
      payment_method: v.payment_method,
      payment_date: v.date,
      payment_shift: v.shift,
      cashier_staff_id: v.staff_id,
      is_demo: isGuest,
      is_settlement: true,
    });
    if (error) throw new Error(error.message);

    revalidatePath(PATH);
    return { remaining: remaining - v.amount };
  });
}
