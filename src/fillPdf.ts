import { BlobServiceClient } from "@azure/storage-blob";
import { PDFDocument, PDFName, PDFFont, StandardFonts } from "pdf-lib";
const fontkit: any = require("fontkit");
import fs from "fs/promises";
import path from "path";

const cs = process.env.AZURE_BLOB_CS!;
const containerName = process.env.BLOB_CONTAINER!;
const blobSvc = BlobServiceClient.fromConnectionString(cs);
const container = blobSvc.getContainerClient(containerName);

type Values = Record<string, string | number | boolean>;

async function waitForAzurite(tries = 10) {
  const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
  for (let i = 1; i <= tries; i++) {
    try { await container.getProperties(); return; }
    catch { await delay(300 * i); }
  }
  throw new Error("Azurite not reachable on 127.0.0.1:10000");
}

export async function ensureContainerAndUploadBlank() {
  await waitForAzurite();
  await container.createIfNotExists();
  await container.setAccessPolicy("container"); // public read in dev
  const bb = container.getBlockBlobClient("05.pdf");
  if (!(await bb.exists())) {
    const buf = await fs.readFile(path.resolve("pdf/05.pdf"));
    await bb.uploadData(buf, { blobHTTPHeaders: { blobContentType: "application/pdf" } });
  }
}

export async function fillPdfForm(opts: { inBlob: string; outBlob: string; values: Values; }) {
  // Load base PDF
  const inClient = container.getBlockBlobClient(opts.inBlob);
  const inBuf = await inClient.downloadToBuffer();
  const pdf = await PDFDocument.load(inBuf);
  (pdf as any).registerFontkit(fontkit);

  // --- FONT LOADING ---
  const arFont = await pdf.embedFont(
    await fs.readFile(path.resolve("fonts/NotoNaskhArabic-Regular.ttf")),
    { subset: true }
  );
  const enFont = await pdf.embedFont(StandardFonts.Helvetica);
  // ---

  const form = pdf.getForm();

  // 1) Strip RichText from all fields
  for (const field of form.getFields()) {
    // @ts-ignore internal access
    const acroField = (field as any).acroField;
    const dict = acroField?.dict;
    if (dict) {
      if (dict.has(PDFName.of("RV"))) dict.delete(PDFName.of("RV"));
      if (dict.has(PDFName.of("RichText"))) dict.delete(PDFName.of("RichText"));
    }
    const widgets = acroField?.getWidgets ? acroField.getWidgets() : [];
    for (const w of widgets) {
      const wdict = (w as any).dict;
      if (wdict) {
        if (wdict.has(PDFName.of("RV"))) wdict.delete(PDFName.of("RV"));
        if (wdict.has(PDFName.of("RichText"))) wdict.delete(PDFName.of("RichText"));
      }
    }
  }

  // --- FIELD LISTS (Final - Based on user confirmation) ---
  
  // Fields that will ONLY contain Arabic
  const arabicTextFields = [
    "Calimant_full_name",
    "Calimant_Nationality",
    "Calimant_Address",
    "Calimant_Lawyer_Address",
    "Defendant full name", 
    "Defendant_Nationality",
    "Defendant_Address",
    "Others", // The text box for "other" claims (request 14)
    "Details_of_Claim1",
    "Details_of_Claim2",
    "Details_of_Claim3",
    "Evidences",
    "Claimant_name",
    "Other_Defendants", // Text field for listing other defendants
  ];
  
  // Fields that will ONLY contain English / Numbers
  const latinTextFields = [
    "Calimant_Phone",
    "Calimant_email",
    "Defendant_Phone",
    "Defendant_email",
    "Claim_Value",
    "The_Date_af_date"
  ];
  
  // Checkbox names 
  const checkBoxes = [
    "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14",
    "Yes" // Checkbox for "More than one defendant"
  ];
  
  const dropDowns = ["Place"]; 
  // ---

  // 2a) Fill ARABIC text fields
  for (const name of arabicTextFields) {
    try {
      if (opts.values[name] !== undefined) {
        const tf = form.getTextField(name);
        tf.setText(String(opts.values[name]));
        tf.updateAppearances(arFont); // Use Arabic font
      }
    } catch (err: any) {
      console.warn(`[PDF-WARN] Could not fill Arabic field "${name}": ${err.message}`);
    }
  }

  // 2b) Fill LATIN (English/Number) text fields
  for (const name of latinTextFields) {
    try {
      if (opts.values[name] !== undefined) {
        const tf = form.getTextField(name);
        tf.setText(String(opts.values[name]));
        tf.updateAppearances(enFont); // Use English font
      }
    } catch (err: any) {
      console.warn(`[PDF-WARN] Could not fill Latin field "${name}": ${err.message}`);
    }
  }

  // 3) Fill checkboxes
  for (const name of checkBoxes) {
    try {
      // Added safety check for potentially missing values
      if (opts.values[name] === undefined) {
          // console.warn(`[PDF-INFO] Checkbox "${name}" skipped as no value provided.`);
          continue; 
      }
      const cb = form.getCheckBox(name);
      Boolean(opts.values[name]) ? cb.check() : cb.uncheck();
      cb.updateAppearances();
    } catch (err: any) {
       console.warn(`[PDF-WARN] Could not fill checkbox "${name}": ${err.message}`);
    }
  }

  // 4) Fill dropdowns
  for (const name of dropDowns) {
    try {
      const dd = form.getDropdown(name);
      const v = opts.values[name];
      if (v !== undefined && v !== "") {
        dd.select(String(v));
        dd.updateAppearances(arFont); 
      }
    } catch (err: any) {
      console.warn(`[PDF-WARN] Could not fill dropdown "${name}": ${err.message}`);
    }
  }
  
  // 5) Save
  // form.flatten(); 
  const outBytes = await pdf.save();

  const outClient = container.getBlockBlobClient(opts.outBlob);
  await outClient.uploadData(outBytes, { blobHTTPHeaders: { blobContentType: "application/pdf" } });
  return { url: outClient.url };
}

