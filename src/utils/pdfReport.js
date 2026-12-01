import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

export function generateReceptionPdf({ pedido, recepcion, lineas, incidencias }) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const fechaStr = new Date(recepcion?.fecha || Date.now()).toLocaleString('es-ES');

  // Encabezado
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.setFont('helvetica', 'bold');
  doc.text('Kardex · Reporte de Recepción e Incidencias', 14, 12);

  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(`Pedido: ${pedido.folio}   |   Proveedor: ${pedido.proveedor_nombre}`, 14, 19);
  doc.text(`Fecha de recepción: ${fechaStr}`, 14, 24);

  // Tabla Esperado vs. Recibido OK vs. Faltantes
  const rows = lineas.map((l) => {
    const esperado = l.cantidad_esperada || 0;
    const recibido = l.cantidad_ok || 0;
    const faltante = Math.max(0, esperado - recibido);
    return [
      l.sku?.sku_codigo || `SKU #${l.sku_id}`,
      `${l.producto?.nombre || ''} (T${l.sku?.talla || '-'} / ${l.sku?.color || '-'})`,
      String(esperado),
      String(recibido),
      String(faltante)
    ];
  });

  const totalEsperado = lineas.reduce((acc, l) => acc + (l.cantidad_esperada || 0), 0);
  const totalRecibido = lineas.reduce((acc, l) => acc + (l.cantidad_ok || 0), 0);
  const totalFaltante = Math.max(0, totalEsperado - totalRecibido);

  autoTable(doc, {
    startY: 34,
    head: [['SKU', 'Modelo / Variante', 'Esperado', 'Recibido OK', 'Faltante']],
    body: [
      ...rows,
      ['TOTAL', '', String(totalEsperado), String(totalRecibido), String(totalFaltante)]
    ],
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 9 },
    bodyStyles: { fontSize: 8.5 },
    didParseCell: (hookData) => {
      if (hookData.row.index === rows.length) {
        hookData.cell.styles.fontStyle = 'bold';
        hookData.cell.styles.fillColor = [241, 245, 249];
      }
    }
  });

  // Sección de Incidencias con miniaturas
  let cursorY = (doc.lastAutoTable?.finalY || 90) + 10;
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.text(`Incidencias reportadas (${incidencias.length})`, 14, cursorY);
  cursorY += 6;

  if (incidencias.length === 0) {
    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.text('Sin incidencias registradas en esta recepción.', 14, cursorY);
  } else {
    for (const inc of incidencias) {
      if (cursorY > 250) {
        doc.addPage();
        cursorY = 18;
      }

      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(14, cursorY, 182, 30, 2, 2);

      if (inc.foto_url && inc.foto_url.startsWith('data:image')) {
        try {
          doc.addImage(inc.foto_url, 'JPEG', 17, cursorY + 3, 24, 24);
        } catch {
          // Si una imagen no puede decodificarse, continuar con el texto
        }
      }

      const textX = inc.foto_url ? 45 : 18;
      doc.setFontSize(9.5);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(
        `${inc.sku?.sku_codigo || `SKU #${inc.sku_esperado_id}`} — ${inc.tipo_incidencia} (${inc.cantidad_afectada} u.)`,
        textX,
        cursorY + 8
      );

      doc.setFontSize(8.5);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);
      const descLines = doc.splitTextToSize(`Hallazgo: ${inc.notas || '-'}`, 145);
      doc.text(descLines.slice(0, 2), textX, cursorY + 14);
      doc.text(`Acción: ${inc.accion_tomada}`, textX, cursorY + 25);

      cursorY += 34;
    }
  }

  const filename = `Recepcion_${pedido.folio}.pdf`;
  const blob = doc.output('blob');
  return { doc, blob, filename };
}

export async function shareOrDownloadPdf(reportData) {
  const { doc, blob, filename } = generateReceptionPdf(reportData);
  const file = new File([blob], filename, { type: 'application/pdf' });

  if (
    typeof navigator !== 'undefined' &&
    navigator.share &&
    navigator.canShare?.({ files: [file] })
  ) {
    try {
      await navigator.share({
        files: [file],
        title: `Reporte ${reportData.pedido.folio}`,
        text: `Reporte de recepción e incidencias - ${reportData.pedido.folio} (${reportData.pedido.proveedor_nombre})`
      });
      return 'shared';
    } catch (err) {
      if (err?.name === 'AbortError') {
        return 'cancelled';
      }
      // Si falla Web Share, caer al fallback de descarga directa
    }
  }

  doc.save(filename);
  return 'downloaded';
}
