import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';

export const generateTransactionReport = async (
  reportContainer: HTMLElement,
  fileName: string = 'Transaction_Report.pdf'
) => {
  // Find all pages in the container
  const pages = Array.from(reportContainer.querySelectorAll('.pdf-page-container')) as HTMLElement[];
  if (pages.length === 0) return;

  const pdf = new jsPDF('p', 'mm', 'a4');
  const pdfWidth = pdf.internal.pageSize.getWidth();
  const pdfHeight = pdf.internal.pageSize.getHeight();

  for (let i = 0; i < pages.length; i++) {
    const pageElement = pages[i];
    
    const canvas = await html2canvas(pageElement, {
      scale: 2, // higher resolution
      useCORS: true,
      logging: false,
      backgroundColor: '#ffffff'
    });

    const imgData = canvas.toDataURL('image/jpeg', 0.9);
    
    // Calculate aspect ratio to fit A4
    const imgProps = pdf.getImageProperties(imgData);
    const imgRatio = imgProps.width / imgProps.height;

    let renderWidth = pdfWidth;
    let renderHeight = pdfWidth / imgRatio;

    if (renderHeight > pdfHeight) {
      renderHeight = pdfHeight;
      renderWidth = pdfHeight * imgRatio;
    }

    if (i > 0) {
      pdf.addPage();
    }
    
    pdf.addImage(imgData, 'JPEG', 0, 0, renderWidth, renderHeight);
  }

  pdf.save(fileName);
};
