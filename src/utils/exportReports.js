import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { db } from '../db/database';

export function exportSheetsToExcel(filename, sheets) {
  const wb = XLSX.utils.book_new();
  for (const sheet of sheets) {
    const ws = XLSX.utils.json_to_sheet(
      sheet.rows.length > 0 ? sheet.rows : [{ Info: 'Sin registros' }]
    );
    XLSX.utils.book_append_sheet(wb, ws, sheet.name.slice(0, 31));
  }
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function exportTablesToPdf({ title, subtitle, tables, filename }) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 210, 25, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(title, 14, 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(subtitle || new Date().toLocaleString('es-ES'), 14, 19);

  let startY = 32;
  for (const t of tables) {
    if (startY > 255) {
      doc.addPage();
      startY = 18;
    }
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(t.heading, 14, startY);

    autoTable(doc, {
      startY: startY + 3,
      head: [t.columns],
      body: t.rows.length > 0 ? t.rows : [['Sin datos']],
      theme: 'grid',
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8.5 },
      bodyStyles: { fontSize: 8 }
    });

    startY = (doc.lastAutoTable?.finalY || startY + 20) + 10;
  }

  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

export async function downloadDatabaseBackupJson(negocioNombre = 'zapateria') {
  const payload = {
    app: 'pos_zapateria_db',
    version: 2,
    exported_at: new Date().toISOString(),
    tables: {}
  };

  for (const table of db.tables) {
    payload.tables[table.name] = await table.toArray();
  }

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const slug = String(negocioNombre).toLowerCase().replace(/[^a-z0-9]+/g, '_');
  a.href = url;
  a.download = `respaldo_${slug}_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function restoreDatabaseFromJsonFile(file) {
  const text = await file.text();
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object' || !parsed.tables) {
    throw new Error('El archivo no es un respaldo JSON válido de la aplicación.');
  }

  await db.transaction('rw', db.tables, async () => {
    for (const table of db.tables) {
      if (Array.isArray(parsed.tables[table.name])) {
        await table.clear();
        if (parsed.tables[table.name].length > 0) {
          await table.bulkPut(parsed.tables[table.name]);
        }
      }
    }
  });
}
