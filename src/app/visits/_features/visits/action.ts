"use server";

import { authAction } from "@/utils/action";
import { VisitFormSchema, VisitFormType } from "../../schema";
import { toWibYmd } from "@/lib/periods";
import { revalidatePath } from "next/cache";
import { z } from "zod";

const PATH = "/dashboard/visits";

export async function createVisit(input: VisitFormType) {
  return authAction(async ({ supabase, isGuest }) => {
    const parsed = VisitFormSchema.safeParse(input);

    if (!parsed.success) {
      throw new Error(parsed.error.issues[0]?.message ?? "Data tidak valid");
    }

    const values = parsed.data;

    let patientId = values.patientId;
    let createdPatientId: string | null = null;

    if (values.isNewPatient) {
      const { data: newPatient, error: patientError } = await supabase
        .from("patients")
        .insert({
          name: values.newPatientName.trim(),
          is_new: true,
          is_demo: isGuest,
        })
        .select("id")
        .single();

      if (patientError) {
        throw new Error(`Gagal menambah pasien: ${patientError.message}`);
      }
      patientId = newPatient.id;
      createdPatientId = newPatient.id;
    }

    const { data, error } = await supabase
      .from("visits")
      .insert({
        patient_id: patientId,
        department: values.department,
        guarantor: values.guarantor,
        admission_date: toWibYmd(values.admission_date),
        admission_shift: values.admission_shift,
        is_demo: isGuest,
      })
      .select("id")
      .single();

    if (error) {
      if (createdPatientId) {
        await supabase.from("patients").delete().eq("id", createdPatientId);
      }
      throw new Error(error.message);
    }

    revalidatePath(PATH);
    return data;
  });
}

export async function updateVisit(id: string, input: VisitFormType) {
  return authAction(async ({ supabase }) => {
    const parsed = VisitFormSchema.safeParse(input);
    if (!parsed.success) {
      throw new Error(parsed.error.issues[0]?.message ?? "Data tidak valid");
    }
    const values = parsed.data;
    if (values.isNewPatient) {
      throw new Error(
        "Pasien baru hanya bisa ditambahkan saat membuat kunjungan",
      );
    }

    const { data, error } = await supabase
      .from("visits")
      .update({
        patient_id: values.patientId,
        department: values.department,
        guarantor: values.guarantor,
        admission_date: toWibYmd(values.admission_date),
        admission_shift: values.admission_shift,
        // registration_staff_id dan is_demo sengaja tidak diubah
      })
      .eq("id", id)
      .select("id")
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!data) {
      throw new Error(
        "Kunjungan tidak ditemukan atau Anda tidak punya akses untuk mengubahnya",
      );
    }

    revalidatePath(PATH);
    return data;
  });
}

export async function deleteVisit(visitId: string) {
  return authAction(async ({ supabase }) => {
    if (!z.string().uuid().safeParse(visitId).success) {
      throw new Error("ID kunjungan tidak valid");
    }

    const { data, error } = await supabase
      .from("visits")
      .delete()
      .eq("id", visitId)
      .select("id");

    if (error) {
      // 23503 = masih ada data lain yang merujuk kunjungan ini
      if (error.code === "23503") {
        throw new Error(
          "Kunjungan masih terhubung dengan data lain. Periksa foreign key (on delete cascade).",
        );
      }
      throw new Error(error.message);
    }

    if (!data || data.length === 0) {
      throw new Error(
        "Kunjungan tidak ditemukan atau Anda tidak punya akses untuk menghapusnya",
      );
    }

    revalidatePath(PATH);
    return { deleted: data.length };
  });
}
