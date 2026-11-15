"use server";

import { z } from "zod";
import { authAction } from "@/utils/action";
import { OtcSalePayload, OtcSalePayloadSchema } from "../../schema";
import { revalidatePath } from "next/cache";

const PATH = "/dashboard/visits";

const toOtcRow = (v: OtcSalePayload) => ({
  sale_date: v.date,
  sale_shift: v.shift,
  staff_id: v.staff_id,
  amount: v.amount,
  drug_names: v.drugs.map((d) => d.name),
  payment_method: v.payment_method,
});

export async function createOtcSale(input: OtcSalePayload) {
  return authAction(async ({ supabase, isGuest }) => {
    const parsed = OtcSalePayloadSchema.safeParse(input);
    if (!parsed.success) {
      throw new Error(parsed.error.issues[0]?.message ?? "Data tidak valid");
    }

    const { data, error } = await supabase
      .from("otc_sales")
      .insert({ ...toOtcRow(parsed.data), is_demo: isGuest })
      .select("id")
      .single();
    if (error) throw new Error(error.message);

    revalidatePath(PATH);
    return data;
  });
}

export async function updateOtcSale(id: string, input: OtcSalePayload) {
  return authAction(async ({ supabase }) => {
    if (!z.string().uuid().safeParse(id).success) {
      throw new Error("ID penjualan tidak valid");
    }
    const parsed = OtcSalePayloadSchema.safeParse(input);
    if (!parsed.success) {
      throw new Error(parsed.error.issues[0]?.message ?? "Data tidak valid");
    }

    const { data, error } = await supabase
      .from("otc_sales")
      .update(toOtcRow(parsed.data))
      .eq("id", id)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) {
      throw new Error(
        "Penjualan tidak ditemukan atau tidak dapat diubah (cek akses/RLS)",
      );
    }

    revalidatePath(PATH);
    return data;
  });
}

export async function deleteOtcSale(id: string) {
  return authAction(async ({ supabase }) => {
    if (!z.string().uuid().safeParse(id).success) {
      throw new Error("ID penjualan tidak valid");
    }

    const { data, error } = await supabase
      .from("otc_sales")
      .delete()
      .eq("id", id)
      .select("id");
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) {
      throw new Error(
        "Penjualan tidak ditemukan atau tidak dapat dihapus (cek akses/RLS)",
      );
    }

    revalidatePath(PATH);
    return { deleted: data.length };
  });
}
