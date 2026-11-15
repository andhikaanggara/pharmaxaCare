"use server";

import { z } from "zod";
import {
  FollowUpPayload,
  isRoomCare,
  TreatmentGroupPayloadSchema,
  TreatmentPayload,
  TreatmentPayloadSchema,
} from "../../schema";
import { authAction } from "@/utils/action";
import { revalidatePath } from "next/cache";

const PATH = "/dashboard/visits";
const IdListSchema = z.array(z.string().uuid()).min(1);

export async function saveVisitTreatments(
  visitId: string,
  input: TreatmentPayload,
) {
  return authAction(async ({ supabase, isGuest }) => {
    const parsed = TreatmentPayloadSchema.safeParse(input);
    if (!parsed.success) {
      throw new Error(parsed.error.issues[0]?.message ?? "Data tidak valid");
    }
    const v = parsed.data;

    // 1. Data tingkat kunjungan (sekaligus memastikan kunjungan bisa diakses)
    const { data: visit, error: visitError } = await supabase
      .from("visits")
      .update({
        diagnoses_id: v.diagnoses_id,
        care: v.care,
        room: isRoomCare(v.care) ? (v.room ?? null) : null,
        doctor_staff_id: v.doctor_staff_id,
        nurse_staff_id: v.nurse_staff_id,
      })
      .eq("id", visitId)
      .select("id")
      .maybeSingle();
    if (visitError) throw new Error(visitError.message);
    if (!visit)
      throw new Error("Kunjungan tidak ditemukan atau tidak dapat diubah");

    // 2. Ratakan blok menjadi baris visit_treatments
    const rows = v.groups.flatMap((g) =>
      g.treatments.map((t) => ({
        visit_id: visitId,
        treatment_id: t.treatment_id,
        operator_staff_id: g.operator_staff_id,
        assistant_staff_id: g.assistant_staff_id || null,
        treatment_date: g.treatment_date,
        treatment_shift: g.treatment_shift,
        is_demo: isGuest,
      })),
    );

    // 3. Ganti isi lama: sisipkan yang baru dulu, baru hapus yang lama,
    //    supaya data lama tidak hilang kalau insert gagal.
    const { data: oldRows, error: oldError } = await supabase
      .from("visit_treatments")
      .select("id")
      .eq("visit_id", visitId);
    if (oldError) throw new Error(oldError.message);
    const oldIds = (oldRows ?? []).map((r) => r.id);

    let newIds: string[] = [];
    if (rows.length > 0) {
      const { data: inserted, error: insertError } = await supabase
        .from("visit_treatments")
        .insert(rows)
        .select("id");
      if (insertError) throw new Error(insertError.message);
      newIds = (inserted ?? []).map((r) => r.id);
    }

    if (oldIds.length > 0) {
      const { data: deleted, error: deleteError } = await supabase
        .from("visit_treatments")
        .delete()
        .in("id", oldIds)
        .select("id");

      if (deleteError || (deleted ?? []).length !== oldIds.length) {
        // batalkan baris baru agar tidak terjadi data ganda
        if (newIds.length > 0) {
          await supabase.from("visit_treatments").delete().in("id", newIds);
        }
        throw new Error(
          deleteError?.message ??
            "Tindakan lama tidak dapat diganti (cek akses/RLS)",
        );
      }
    }

    revalidatePath(PATH);
    return visit;
  });
}

export async function addVisitTreatments(
  visitId: string,
  input: FollowUpPayload,
) {
  return authAction(async ({ supabase, isGuest }) => {
    const parsed = TreatmentGroupPayloadSchema.safeParse(input);
    if (!parsed.success) {
      throw new Error(parsed.error.issues[0]?.message ?? "Data tidak valid");
    }
    const v = parsed.data;

    // Pastikan kunjungan ada, bisa diakses, dan data tindakan awalnya sudah diisi
    const { data: visit, error: visitError } = await supabase
      .from("visits")
      .select("id, care")
      .eq("id", visitId)
      .maybeSingle();
    if (visitError) throw new Error(visitError.message);
    if (!visit) {
      throw new Error("Kunjungan tidak ditemukan atau tidak dapat diakses");
    }
    if (!visit.care) {
      throw new Error("Isi data tindakan awal terlebih dahulu");
    }

    const rows = v.treatments.map((t) => ({
      visit_id: visitId,
      treatment_id: t.treatment_id,
      operator_staff_id: v.operator_staff_id,
      assistant_staff_id: v.assistant_staff_id || null,
      treatment_date: v.treatment_date,
      treatment_shift: v.treatment_shift,
      is_demo: isGuest,
    }));

    const { data, error } = await supabase
      .from("visit_treatments")
      .insert(rows)
      .select("id");
    if (error) throw new Error(error.message);

    revalidatePath(PATH);
    return data;
  });
}

export async function updateTreatmentGroup(
  visitId: string,
  ids: string[],
  input: FollowUpPayload,
) {
  return authAction(async ({ supabase, isGuest }) => {
    const parsedIds = IdListSchema.safeParse(ids);
    if (!parsedIds.success) throw new Error("Data tindakan tidak valid");
    const parsed = TreatmentGroupPayloadSchema.safeParse(input);
    if (!parsed.success) {
      throw new Error(parsed.error.issues[0]?.message ?? "Data tidak valid");
    }
    const v = parsed.data;
    const oldIds = parsedIds.data;

    // 1. Pastikan baris lama masih ada (belum diubah orang lain)
    const { data: existing, error: existingError } = await supabase
      .from("visit_treatments")
      .select("id")
      .eq("visit_id", visitId)
      .in("id", oldIds);
    if (existingError) throw new Error(existingError.message);
    if ((existing ?? []).length !== oldIds.length) {
      throw new Error("Data sudah berubah. Muat ulang halaman lalu coba lagi.");
    }

    // 2. Sisipkan baris baru dulu, supaya data lama aman kalau gagal
    const rows = v.treatments.map((t) => ({
      visit_id: visitId,
      treatment_id: t.treatment_id,
      operator_staff_id: v.operator_staff_id,
      assistant_staff_id: v.assistant_staff_id || null,
      treatment_date: v.treatment_date,
      treatment_shift: v.treatment_shift,
      is_demo: isGuest,
    }));
    const { data: inserted, error: insertError } = await supabase
      .from("visit_treatments")
      .insert(rows)
      .select("id");
    if (insertError) throw new Error(insertError.message);
    const newIds = (inserted ?? []).map((r) => r.id);

    // 3. Hapus baris lama; batalkan baris baru bila gagal
    const { data: deleted, error: deleteError } = await supabase
      .from("visit_treatments")
      .delete()
      .in("id", oldIds)
      .select("id");

    if (deleteError || (deleted ?? []).length !== oldIds.length) {
      await supabase.from("visit_treatments").delete().in("id", newIds);
      throw new Error(
        deleteError?.message ??
          "Tindakan lama tidak dapat diganti (cek akses/RLS)",
      );
    }

    revalidatePath(PATH);
    return { updated: newIds.length };
  });
}

export async function deleteTreatmentGroup(visitId: string, ids: string[]) {
  return authAction(async ({ supabase }) => {
    const parsedIds = IdListSchema.safeParse(ids);
    if (!parsedIds.success) throw new Error("Data tindakan tidak valid");

    const { data, error } = await supabase
      .from("visit_treatments")
      .delete()
      .eq("visit_id", visitId)
      .in("id", parsedIds.data)
      .select("id");
    if (error) throw new Error(error.message);

    if ((data ?? []).length !== parsedIds.data.length) {
      throw new Error(
        "Tindakan tidak terhapus. Data mungkin sudah berubah atau akses ditolak, muat ulang halaman.",
      );
    }

    revalidatePath(PATH);
    return { deleted: parsedIds.data.length };
  });
}
