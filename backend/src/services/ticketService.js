const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');

/**
 * Generates an official downloadable PDF pass containing all tickets for a confirmed booking,
 * complete with embedded QR codes for venue gate scanning.
 */
async function generateBookingTicketsPdf({ booking, concert, user, tickets }) {
  const doc = new PDFDocument({ size: 'A4', margin: 45 });
  const chunks = [];

  doc.on('data', (chunk) => chunks.push(chunk));

  const pdfFinished = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  // Header Banner
  doc
    .rect(0, 0, doc.page.width, 95)
    .fill('#1e1b4b');

  doc
    .fillColor('#ffffff')
    .fontSize(22)
    .font('Helvetica-Bold')
    .text('SONICPASS CONCERT E-TICKETS', 45, 28);

  doc
    .fontSize(11)
    .font('Helvetica')
    .fillColor('#c7d2fe')
    .text(`Booking Reference: ${booking.bookingReference}   |   Status: ${booking.status}`, 45, 60);

  doc.moveDown(2.5);
  doc.fillColor('#111827');

  // Event Summary
  doc.fontSize(16).font('Helvetica-Bold').text(concert.title, 45, 115);
  doc.fontSize(11).font('Helvetica').fillColor('#4b5563');
  doc.text(`Artist: ${concert.artist}`, 45, 138);
  doc.text(`Venue: ${concert.venue}, ${concert.city}`, 45, 155);
  doc.text(`Event Date: ${new Date(concert.eventDate).toUTCString()}`, 45, 172);
  doc.text(`Attendee: ${user.name} (${user.email})`, 45, 189);
  doc.text(`Total Paid: INR ${booking.totalAmount} (incl. INR ${booking.serviceFee} service fee)`, 45, 206);

  let y = 240;

  for (let i = 0; i < tickets.length; i += 1) {
    const ticket = tickets[i];

    if (y + 150 > doc.page.height - 50) {
      doc.addPage();
      y = 50;
    }

    // Ticket Card Border
    doc
      .roundedRect(45, y, doc.page.width - 90, 125, 8)
      .lineWidth(1)
      .strokeColor('#cbd5e1')
      .fillAndStroke('#f8fafc', '#cbd5e1');

    // QR Code
    const qrDataUrl = await QRCode.toDataURL(ticket.qrPayload, { width: 95, margin: 1 });
    const qrBuffer = Buffer.from(qrDataUrl.split(',')[1], 'base64');
    doc.image(qrBuffer, doc.page.width - 155, y + 15, { width: 95, height: 95 });

    // Ticket Text Details
    doc.fillColor('#1e1b4b').fontSize(13).font('Helvetica-Bold').text(`Ticket ${i + 1}: ${ticket.ticketCode}`, 62, y + 16);
    doc.fillColor('#334155').fontSize(11).font('Helvetica');
    doc.text(`Seat Number: ${ticket.seatNumber}`, 62, y + 40);
    doc.text(`Section: ${ticket.section}   |   Row: ${ticket.row}`, 62, y + 58);
    doc.text(`Category: ${ticket.category}   |   Price: INR ${ticket.price}`, 62, y + 76);
    doc.fillColor(ticket.status === 'VALID' ? '#059669' : '#dc2626')
      .font('Helvetica-Bold')
      .text(`Gate Status: ${ticket.status}`, 62, y + 96);

    y += 142;
  }

  doc.end();
  return pdfFinished;
}

module.exports = {
  generateBookingTicketsPdf
};
