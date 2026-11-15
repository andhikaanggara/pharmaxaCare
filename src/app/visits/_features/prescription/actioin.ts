"use server";

import { SupabaseClient } from "@supabase/supabase-js";
import {
  isRoomCare,
  needsPayment,
  RxItemPayload,
  RxItemPayloadSchema,
  RxPaymentPayload,
  RxPaymentPayloadSchema,
} from "../../schema";
import { authAction } from "@/utils/action";
import { revalidatePath } from "next/cache";

const PATH = "/dashboard/visits";

async function deleteByIds(
  supabase: SupabaseClient,
  table: string,
  ids: string[],
) {
  if (ids.length === 0) return 0;
  const { data, error } = await supabase
    .from(table)
    .delete()
    .in("id", ids)
    .select("id");
  if (error) throw new Error(error.message);
  return (data ?? []).length;
}

export async function saveRxPayment(visitId: string, input: RxPaymentPayload) {
  return authAction(async ({ supabase, isGuest }) => {
    // 1. Validasi input
    const parsed = RxPaymentPayloadSchema.safeParse(input);
    if (!parsed.success) {
      throw new Error(parsed.error.issues[0]?.message ?? "Data tidak valid");
    }
    const v = parsed.data;

    // 2. Ambil kunjungan. Nilai lamanya disimpan untuk berjaga-jaga bila harus dikembalikan.
    const { data: visit, error: visitError } = await supabase
      .from("visits")
      .select(
        "id, care, room, patient_condition, discharge_date, discharge_shift",
      )
      .eq("id", visitId)
      .maybeSingle();
    if (visitError) throw new Error(visitError.message);
    if (!visit) {
      throw new Error("Kunjungan tidak ditemukan atau tidak dapat diakses");
    }
    if (visit.care && visit.care !== v.care) {
      throw new Error(
        "Penanganan sudah berubah. Muat ulang halaman lalu coba lagi.",
      );
    }

    // 3. Aturan turunan dari penanganan
    const isLongStay = isRoomCare(v.care);
    const touchRx = !v.payment_only;
    const hasRx = touchRx && v.prescription_type !== "Tidak ada";
    const closing = needsPayment(isLongStay, v.patient_condition);

    // 4. Id data lama yang akan diganti.
    //    Resep: rawat jalan diganti, rawat inap hanya ditambah. Pembayaran selalu diganti.
    let oldRxIds: string[] = [];
    if (!isLongStay && touchRx) {
      const { data, error } = await supabase
        .from("visit_prescriptions")
        .select("id")
        .eq("visit_id", visitId);
      if (error) throw new Error(error.message);
      oldRxIds = (data ?? []).map((r) => r.id);
    }

    const { data: oldPay, error: oldPayError } = await supabase
      .from("visit_payments")
      .select("id, is_settlement")
      .eq("visit_id", visitId);
    if (oldPayError) throw new Error(oldPayError.message);
    if (!closing && (oldPay ?? []).some((p) => p.is_settlement)) {
      throw new Error(
        "Tidak bisa dikembalikan ke dalam perawatan karena sudah ada pelunasan",
      );
    }
    const oldPayIds = (oldPay ?? [])
      .filter((p) => !p.is_settlement)
      .map((r) => r.id);

    const newRxIds: string[] = [];
    const newPayIds: string[] = [];
    let visitUpdated = false;

    try {
      // 5. Sisipkan data baru dulu, supaya data lama aman kalau ada yang gagal.
      //    Resep "Tidak ada" tidak dikirim sama sekali ke tabel resep.
      if (hasRx) {
        const { data, error } = await supabase
          .from("visit_prescriptions")
          .insert({
            visit_id: visitId,
            prescription_type: v.prescription_type,
            pharmacist_staff_id: v.staff_id,
            prescription_date: v.date,
            prescription_shift: v.shift,
            is_demo: isGuest,
          })
          .select("id")
          .single();
        if (error) throw new Error(`Gagal menyimpan resep: ${error.message}`);
        newRxIds.push(data.id);
      }

      if (closing && v.payment) {
        // Satu petugas dicatat sebagai kasir; tanggal dan shift sama dengan resep
        const { data, error } = await supabase
          .from("visit_payments")
          .insert({
            visit_id: visitId,
            billed_amount: v.payment.billed_amount,
            amount: v.payment.paid_amount,
            payment_method: v.payment.payment_method,
            payment_date: v.date,
            payment_shift: v.shift,
            cashier_staff_id: v.staff_id,
            is_demo: isGuest,
          })
          .select("id")
          .single();
        if (error) {
          throw new Error(`Gagal menyimpan pembayaran: ${error.message}`);
        }
        newPayIds.push(data.id);
      }

      // 6. Update kunjungan: penanganan, kamar, kondisi, dan status pulang.
      //    Pulang mengikuti tanggal dan shift pembayaran; kosong bila pasien masih dirawat.
      const { data: updated, error: updateError } = await supabase
        .from("visits")
        .update({
          care: v.care,
          room: isLongStay ? (visit.room ?? v.room ?? null) : null,
          patient_condition: isLongStay ? (v.patient_condition ?? null) : null,
          discharge_date: closing ? v.date : null,
          discharge_shift: closing ? v.shift : null,
        })
        .eq("id", visitId)
        .select("id")
        .maybeSingle();
      if (updateError) throw new Error(updateError.message);
      if (!updated) {
        throw new Error("Kunjungan tidak dapat diubah (cek akses/RLS)");
      }
      visitUpdated = true;

      // 7. Hapus data lama, lalu pastikan jumlah yang terhapus sesuai
      const deletedRx = await deleteByIds(
        supabase,
        "visit_prescriptions",
        oldRxIds,
      );
      const deletedPay = await deleteByIds(
        supabase,
        "visit_payments",
        oldPayIds,
      );
      if (deletedRx !== oldRxIds.length || deletedPay !== oldPayIds.length) {
        throw new Error("Data lama tidak dapat diganti (cek akses/RLS)");
      }
    } catch (err) {
      // Ada langkah yang gagal: batalkan apa yang sudah ditulis di langkah 5 dan 6
      await deleteByIds(supabase, "visit_payments", newPayIds).catch(() => 0);
      await deleteByIds(supabase, "visit_prescriptions", newRxIds).catch(
        () => 0,
      );
      if (visitUpdated) {
        await supabase
          .from("visits")
          .update({
            care: visit.care,
            room: visit.room,
            patient_condition: visit.patient_condition,
            discharge_date: visit.discharge_date,
            discharge_shift: visit.discharge_shift,
          })
          .eq("id", visitId);
      }
      throw err;
    }

    revalidatePath(PATH);
    return { closed: closing, rxSaved: hasRx };
  });
}

export async function deleteRxItem(rxId: string) {
  return authAction(async ({ supabase }) => {
    const { error } = await supabase
      .from("visit_prescriptions")
      .delete()
      .eq("id", rxId);
    if (error) throw new Error(error.message);
    revalidatePath(PATH);
    return { deleted: true };
  });
}

export async function updateRxItem(rxId: string, input: RxItemPayload) {
  return authAction(async ({ supabase }) => {
    const parsed = RxItemPayloadSchema.safeParse(input);
    if (!parsed.success) {
      throw new Error(parsed.error.issues[0]?.message ?? "Data tidak valid");
    }
    const v = parsed.data;
    const { error } = await supabase
      .from("visit_prescriptions")
      .update({
        prescription_type: v.prescription_type,
        prescription_date: v.date,
        prescription_shift: v.shift,
        pharmacist_staff_id: v.staff_id,
      })
      .eq("id", rxId);
    if (error) throw new Error(error.message);
    revalidatePath(PATH);
    return { updated: true };
  });
}
