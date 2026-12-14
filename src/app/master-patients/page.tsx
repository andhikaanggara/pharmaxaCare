import { createClient } from "@/utils/supabase/server";
import { redirect } from "next/navigation";

// UI COMP
import PatientsClient from "./_components/patients-client";

// TYPE
import { PatientSchema } from "./schema";
import { fetchAll } from "@/lib/fetch-all";

export default async function PatientsPage() {
  const supabase = await createClient();

  // Auth
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/login");
  }

  const patients = await fetchAll<PatientSchema>((a, b) =>
    supabase
      .from("patients")
      .select(
        "id, name, gender, birth_date, phone, address, patient_group, is_new",
      )
      .order("name", { ascending: true })
      .order("id") // urutan stabil antar halaman, supaya tidak ada data terlewat atau ganda
      .range(a, b),
  );

  return <PatientsClient initialPatients={patients} />;
}
