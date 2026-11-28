import ExcelJS from "exceljs";
import { saveAs } from "file-saver";
import { formatDateIndo } from "./format";



interface RawAttendance {
  date: string;
  shift: string;
  staff_id: string;
}

interface Staff {
  id: string;
  name: string;
}

export async function exportAttendance(
  initialAttendance: RawAttendance[],
  staffList: Staff[],
  currentMountName: string = "Laporan",
) {
  const workbook = new ExcelJS.Workbook();

  staffList.forEach((staff) => {
    const staffAttendance = initialAttendance
      .filter((att) => att.staff_id === staff.id)
      .sort((a, b) => a.date.localeCompare(b.date));

    const sheetName = staff.name.substring(0, 30).replace(/[*?:/[\]]/g, "");
    const worksheet = workbook.addWorksheet(sheetName);

    worksheet.getCell("A1").value = "Nama :";
    worksheet.getCell("B1").value = staff.name
      .substring(0, 30)
      .replace(/[*?:/[\]]/g, "");
    worksheet.getCell("A2").value = "Dari Tanggal :";

    worksheet.getCell("A3").value = "Hingga Tanggal :";

    worksheet.getRow(6).values = ["Tanggal", "Shift"];
    worksheet.columns = [
      { key: "date", width: 20 },
      { key: "shift", width: 15 },
    ];

    const headerRow = worksheet.getRow(6);
    headerRow.eachCell((cell) => {
      cell.font = {
        name: "Arial",
        size: 11,
        bold: true,
        color: { argb: "FFFFFF" },
      };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "1E3A8A" },
      };
      cell.alignment = { vertical: "middle", horizontal: "center" };
      cell.border = {
        top: { style: "thin" },
        left: { style: "thin" },
        bottom: { style: "medium" },
        right: { style: "thin" },
      };
    });

    // 5. Masukkan Data Presensi Staf
    staffAttendance.forEach((att) => {
      const row = worksheet.addRow({
        date: formatDateIndo(att.date),
        shift: att.shift,
      });

      // styling baris data
      row.eachCell((cell, colNumber) => {
        cell.alignment = {
          vertical: "middle",
          horizontal: colNumber === 1 ? "right" : "center",
        };
        cell.border = {
          top: { style: "thin" },
          left: { style: "thin" },
          bottom: { style: "thin" },
          right: { style: "thin" },
        };
      });
    });

    // 6. Baris Total Akumulasi Masuk di Bagian Paling Bawah Sheet
    const labelTotalCell = worksheet.getCell("A5");
    labelTotalCell.value = "TOTAL MASUK (SHIFT)";

    worksheet.getCell("B5").value =
      staffAttendance.length > 0
        ? {
            formula: `SUM(B7:B)`,
            result: staffAttendance.length,
          }
        : 0;
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const fileType =
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8";
  const blob = new Blob([buffer], { type: fileType });

  saveAs(blob, `Laporan_Absensi${currentMountName.replace(/\s+/g, "_")}.xlxs`);
}
