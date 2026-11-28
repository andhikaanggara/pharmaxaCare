import type { Workbook, Worksheet } from "exceljs";
import type { ExportData } from "../export-data";
import { formatDateIndo } from "@/lib/utils/format";

type Row = Record<string, string | number>;
type Col = {
  header: string;
  key: string;
  width: number;
  sum?: boolean;
  left?: boolean;
};
type Staff = ExportData["staff"][number];
type Group = "pendaftaran" | "klinis" | "farmasi" | "apoteker";
type CountKey = "umumMandiri" | "umumBpjs" | "gigiMandiri" | "gigiBpjs";
type Counts = Record<CountKey, number>;

type RxKey = CountKey | "umumRacikan" | "gigiRacikan";
type RxCounts = Record<RxKey, number>;

// ===== ATURAN & KOLOM: ubah di sini =====
const SHIFTS = ["Pagi", "Sore", "Malam"];

const GROUP: Record<string, Group> = {
  pendaftaran: "pendaftaran",
  "dokter umum": "klinis",
  "dokter gigi": "klinis",
  "perawat umum": "klinis",
  "perawat gigi": "klinis",
  farmasi: "farmasi",
  apoteker: "apoteker",
};

const COUNT_KEY: Record<string, Record<string, CountKey>> = {
  Umum: { Mandiri: "umumMandiri", BPJS: "umumBpjs" },
  Gigi: { Mandiri: "gigiMandiri", BPJS: "gigiBpjs" },
};

const dateCols: Col[] = [
  { header: "Tanggal", key: "date", width: 20 },
  { header: "Shift", key: "shift", width: 10 },
];
const countCols = (label: string): Col[] => [
  { header: `${label} Umum Mandiri`, key: "umumMandiri", width: 18, sum: true },
  { header: `${label} Umum BPJS`, key: "umumBpjs", width: 16, sum: true },
  { header: `${label} Gigi Mandiri`, key: "gigiMandiri", width: 18, sum: true },
  { header: `${label} Gigi BPJS`, key: "gigiBpjs", width: 16, sum: true },
];

const rxCols: Col[] = [
  { header: "Resep Umum Mandiri", key: "umumMandiri", width: 20, sum: true },
  { header: "Resep Umum Racikan", key: "umumRacikan", width: 20, sum: true },
  { header: "Resep Umum BPJS", key: "umumBpjs", width: 18, sum: true },
  { header: "Resep Gigi Mandiri", key: "gigiMandiri", width: 20, sum: true },
  { header: "Resep Gigi Racikan", key: "gigiRacikan", width: 20, sum: true },
  { header: "Resep Gigi BPJS", key: "gigiBpjs", width: 18, sum: true },
];

const SHEET_COLS: Record<Group, Col[]> = {
  pendaftaran: [
    ...dateCols,
    ...countCols("Pasien"),
    { header: "Surat Keterangan Sehat", key: "suket", width: 22, sum: true },
  ],
  klinis: [
    ...dateCols,
    ...countCols("Pasien"),
    { header: "Nama Tindakan", key: "treatment", width: 30, left: true },
    { header: "Peran", key: "role", width: 12 },
    { header: "Nama Pasien", key: "patient", width: 28, left: true },
  ],
  farmasi: [...dateCols, ...rxCols],
  apoteker: [...dateCols, ...rxCols],
};

// ===== PERHITUNGAN =====
const slot = (d: string, s: string) => `${d}|${s}`;
const shiftIdx = (s: string) => SHIFTS.indexOf(s);
const newCounts = (): Counts => ({
  umumMandiri: 0,
  umumBpjs: 0,
  gigiMandiri: 0,
  gigiBpjs: 0,
});

const newRxCounts = (): RxCounts => ({
  umumMandiri: 0,
  umumRacikan: 0,
  umumBpjs: 0,
  gigiMandiri: 0,
  gigiRacikan: 0,
  gigiBpjs: 0,
});
const RX_DEPT: Record<string, "umum" | "gigi"> = { Umum: "umum", Gigi: "gigi" };

const isLongStay = (care: string | null) =>
  care === "Rawat Inap" || care === "Home Visit";

function indexVisits(data: ExportData) {
  const m = new Map<string, { counts: Counts; suket: number }>();
  let skipped = 0;
  for (const v of data.visits) {
    const k = slot(v.date, v.shift);
    const e = m.get(k) ?? { counts: newCounts(), suket: 0 };
    m.set(k, e);
    if (v.care === "Surat Sehat") {
      e.suket++;
      continue;
    }
    if (isLongStay(v.care)) continue; // rawat inap & home visit tidak dihitung
    const key = COUNT_KEY[v.department]?.[v.guarantor];
    if (key) e.counts[key]++;
    else skipped++;
  }
  return { m, skipped };
}

// staffId diisi = hanya resep yang diproses staf itu; kosong = semua resep
function indexRx(data: ExportData, staffId?: string) {
  const m = new Map<string, RxCounts>();
  for (const r of data.prescriptions) {
    if (staffId && r.pharmacist_staff_id !== staffId) continue;
    const d = RX_DEPT[r.department];
    if (!d) continue;
    const k = slot(r.date, r.shift);
    const c = m.get(k) ?? newRxCounts();
    m.set(k, c);
    if (r.guarantor === "BPJS")
      c[`${d}Bpjs` as const]++; // BPJS: semua jenis resep
    else if (r.guarantor === "Mandiri") {
      c[(r.type === "Racikan" ? `${d}Racikan` : `${d}Mandiri`) as RxKey]++;
    }
  }
  return m;
}

function buildRows(
  group: Group,
  staff: Staff,
  data: ExportData,
  visitIdx: ReturnType<typeof indexVisits>,
  rxAll: Map<string, RxCounts>,
) {
  const seen = new Set<string>();
  const shifts = data.attendances
    .filter((a) => a.staff_id === staff.id)
    .filter(
      (a) =>
        !seen.has(slot(a.date, a.shift)) && !!seen.add(slot(a.date, a.shift)),
    )
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) || shiftIdx(a.shift) - shiftIdx(b.shift),
    );

  const rxOwn = group === "farmasi" ? indexRx(data, staff.id) : undefined;
  const rows: Row[] = [];
  let matched = 0;

  for (const a of shifts) {
    const k = slot(a.date, a.shift);
    const base: Row = { date: formatDateIndo(a.date), shift: a.shift };

    if (group === "pendaftaran" || group === "klinis") {
      const v = visitIdx.m.get(k);
      Object.assign(base, v?.counts ?? newCounts());
      if (group === "pendaftaran") base.suket = v?.suket ?? 0;
    } else {
      Object.assign(
        base,
        (group === "apoteker" ? rxAll : rxOwn!).get(k) ?? newRxCounts(),
      );
    }

    if (group !== "klinis") {
      rows.push(base);
      continue;
    }

    // dokter & perawat: satu baris per tindakan; angka pasien hanya di baris pertama agar total tidak ganda
    const tx = data.treatments.filter(
      (t) =>
        slot(t.date, t.shift) === k &&
        (t.operator_staff_id === staff.id || t.assistant_staff_id === staff.id),
    );
    matched += tx.length;
    if (!tx.length) {
      rows.push(base);
      continue;
    }
    tx.forEach((t, i) => {
      const detail = {
        treatment: t.name,
        role: t.operator_staff_id === staff.id ? "Operator" : "Asisten",
        patient: t.patient,
      };
      rows.push(
        i === 0
          ? { ...base, ...detail }
          : { date: base.date, shift: base.shift, ...detail },
      );
    });
  }

  const unmatched =
    group === "klinis"
      ? data.treatments.filter(
          (t) =>
            t.operator_staff_id === staff.id ||
            t.assistant_staff_id === staff.id,
        ).length - matched
      : 0;

  return { rows, attendanceCount: shifts.length, unmatched };
}

// ===== EXCEL =====
const BORDER = {
  top: { style: "thin" },
  left: { style: "thin" },
  bottom: { style: "thin" },
  right: { style: "thin" },
} as const;
const HEADER_ROW = 6;

function writeSheet(
  wb: Workbook,
  name: string,
  staff: Staff,
  cols: Col[],
  rows: Row[],
  attendanceCount: number,
  period: ExportData["period"],
) {
  const ws: Worksheet = wb.addWorksheet(name);

  ws.getCell("A1").value = "Nama :";
  ws.getCell("B1").value = staff.name;
  ws.getCell("A2").value = "Dari Tanggal :";
  ws.getCell("B2").value = formatDateIndo(period.start);
  ws.getCell("A3").value = "Hingga Tanggal :";
  ws.getCell("B3").value = formatDateIndo(period.end);
  ws.getCell("A4").value = "Total Masuk (Shift) :";
  ws.getCell("B4").value = attendanceCount;
  ["A1", "A2", "A3", "A4"].forEach(
    (a) => (ws.getCell(a).font = { bold: true }),
  );

  cols.forEach((c, i) => (ws.getColumn(i + 1).width = c.width));

  const header = ws.getRow(HEADER_ROW);
  cols.forEach((c, i) => {
    const cell = header.getCell(i + 1);
    cell.value = c.header;
    cell.font = {
      name: "Arial",
      size: 11,
      bold: true,
      color: { argb: "FFFFFFFF" },
    };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF1E3A8A" },
    };
    cell.alignment = {
      vertical: "middle",
      horizontal: "center",
      wrapText: true,
    };
    cell.border = { ...BORDER, bottom: { style: "medium" } };
  });
  header.height = 32;

  rows.forEach((r) => {
    const row = ws.addRow(cols.map((c) => r[c.key] ?? ""));
    row.eachCell({ includeEmpty: true }, (cell, n) => {
      cell.alignment = {
        vertical: "middle",
        horizontal: cols[n - 1]?.left ? "left" : "center",
      };
      cell.border = BORDER;
    });
  });

  // baris total: rumus SUM per kolom angka (hasil sudah dihitung agar terbaca di aplikasi lain)
  const first = HEADER_ROW + 1;
  const last = HEADER_ROW + rows.length;
  const total = ws.addRow(
    cols.map((c, i) => {
      if (i === 0) return "TOTAL";
      if (!c.sum) return "";
      if (!rows.length) return 0;
      const letter = ws.getColumn(i + 1).letter;
      return {
        formula: `SUM(${letter}${first}:${letter}${last})`,
        result: rows.reduce((s, r) => s + Number(r[c.key] ?? 0), 0),
      };
    }),
  );
  total.eachCell({ includeEmpty: true }, (cell, n) => {
    cell.font = { bold: true };
    cell.border = BORDER;
    cell.alignment = { horizontal: n === 1 ? "left" : "center" };
  });

  ws.views = [{ state: "frozen", ySplit: HEADER_ROW }];
}

export async function exportMonthlyReport(data: ExportData) {
  const ExcelJS = (await import("exceljs")).default;
  const { saveAs } = await import("file-saver");
  const wb = new ExcelJS.Workbook();

  const visitIdx = indexVisits(data);
  const rxAll = indexRx(data);
  const warnings: string[] = [];
  const noGroup: string[] = [];
  const used = new Set<string>();
  let sheets = 0;

  // nama sheet: tanpa karakter terlarang, maksimal 31 karakter, tidak boleh kembar
  const sheetName = (raw: string) => {
    const base =
      raw
        .replace(/[\\/*?:[\]]/g, "")
        .trim()
        .slice(0, 28) || "Staf";
    let name = base;
    for (let i = 2; used.has(name.toLowerCase()); i++)
      name = `${base.slice(0, 26)} ${i}`;
    used.add(name.toLowerCase());
    return name;
  };

  for (const staff of [...data.staff].sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    if (!data.attendances.some((a) => a.staff_id === staff.id)) continue; // tanpa absen: dilewati
    const group = GROUP[staff.role];
    if (!group) {
      noGroup.push(staff.name);
      continue;
    }

    const r = buildRows(group, staff, data, visitIdx, rxAll);
    writeSheet(
      wb,
      sheetName(staff.name),
      staff,
      SHEET_COLS[group],
      r.rows,
      r.attendanceCount,
      data.period,
    );
    sheets++;
    if (r.unmatched) {
      warnings.push(
        `${staff.name}: ${r.unmatched} tindakan tidak punya absen pada shift itu (tidak masuk sheet)`,
      );
    }
  }

  if (!sheets) throw new Error("Tidak ada staf dengan absen pada periode ini");
  if (noGroup.length)
    warnings.push(
      `Peran tidak dikenali, tidak dibuatkan sheet: ${noGroup.join(", ")}`,
    );
  if (visitIdx.skipped)
    warnings.push(
      `${visitIdx.skipped} kunjungan tanpa poli atau guarantor yang lengkap tidak dihitung`,
    );

  const buffer = await wb.xlsx.writeBuffer();
  saveAs(
    new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    `Laporan_Gaji_${data.period.start}_sd_${data.period.end}.xlsx`,
  );
  return { warnings };
}
