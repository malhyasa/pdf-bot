import "dotenv/config";
import express from "express";
import { z } from "zod";
import { ensureContainerAndUploadBlank, fillPdfForm } from "./fillPdf";

const app = express();
app.use(express.json());

// Schema is unchanged
const FillSchema = z.object({
  // Claimant
  claimant_full_name: z.string().optional(), 
  claimant_nationality: z.string().optional(), 
  claimant_phone: z.string().optional(), 
  claimant_email: z.string().optional(), 
  claimant_address: z.string().optional(), 
  lawyer_address: z.string().optional(), 
  
  // Defendant
  defendant_full_name: z.string().optional(), 
  defendant_nationality: z.string().optional(), 
  defendant_phone: z.string().optional(), 
  defendant_email: z.string().optional(), 
  defendant_address: z.string().optional(), 
  more_than_one_defendant: z.boolean().optional(), 
  other_defendants_text: z.string().optional(), 
  
  // Claim
  claim_value: z.string().optional(), 
  place: z.string().optional(), 
  requests: z.array(z.number()).default([]), 
  others_text: z.string().optional(), 
  details: z.string().optional(), // AI will provide one long string here
  evidences: z.string().optional(), 
  
  // Signature Block
  claimant_name: z.string().optional(), 
  date: z.string().optional() 
});

app.get("/", (_req, res) => res.send("PDF bot is running. POST /mock-assistant/fill"));

app.post("/mock-assistant/fill", async (req, res) => {
  try {
    const d = FillSchema.parse(req.body);

    const PLACE_MAP: Record<string, string> = { /* ... unchanged ... */ };
    const place = d.place ? (PLACE_MAP[d.place] ?? d.place) : "أبو Dhabi";
    const today = new Date().toISOString().split('T')[0];

    // --- NEW: Logic to split details text ---
    const fullDetails = d.details ?? "";
    // Estimate max characters per box (adjust as needed based on PDF field size)
    const maxCharsPerBox = 500; 
    
    const details1 = fullDetails.substring(0, maxCharsPerBox);
    const details2 = fullDetails.substring(maxCharsPerBox, maxCharsPerBox * 2);
    const details3 = fullDetails.substring(maxCharsPerBox * 2, maxCharsPerBox * 3);
    // Add details4, details5 if those fields exist and you add them back
    // --- END NEW LOGIC ---


    // Values mapping using final confirmed names
    const values: Record<string, any> = {
      // Claimant - Arabic
      "Calimant_full_name": d.claimant_full_name ?? " ",
      "Calimant_Address": d.claimant_address ?? " ",
      "Calimant_Nationality": d.claimant_nationality ?? " ",
      "Calimant_Lawyer_Address": d.lawyer_address ?? " ",
      
      // Claimant - Latin
      "Calimant_Phone": d.claimant_phone ?? " ",
      "Calimant_email": d.claimant_email ?? " ",
      
      // Defendant - Arabic
      "Defendant full name": d.defendant_full_name ?? " ",
      "Defendant_Nationality": d.defendant_nationality ?? " ",
      "Defendant_Address": d.defendant_address ?? " ",
      
      // Defendant - Latin
      "Defendant_Phone": d.defendant_phone ?? " ",
      "Defendant_email": d.defendant_email ?? " ",
      
      // Checkboxes & Related Text Fields
      "Yes": d.more_than_one_defendant ?? false, // Checkbox named "Yes"
      "Other_Defendants": d.other_defendants_text ?? " ", // Text field 
      
      // Claim Details
      "Claim_Value": d.claim_value ?? "0",
      "Place": place,
      "Others": d.others_text ?? " ", // Text box 'Others'
      
      // --- UPDATED DETAILS MAPPING ---
      "Details_of_Claim1": details1,
      "Details_of_Claim2": details2, 
      "Details_of_Claim3": details3,
      // --- END UPDATED DETAILS ---

      "Evidences": d.evidences ?? " ",
      
      // Signature Block
      "Claimant_name": d.claimant_name ?? d.claimant_full_name ?? " ",
      "The_Date_af_date": d.date ?? today,
    };
    
    // Add checkbox requests 1-14
    for (const n of d.requests) {
        if (n >= 1 && n <= 14) { 
           values[String(n)] = true;
        }
    }

    const out = await fillPdfForm({
      inBlob: "05.pdf",
      outBlob: `filled_${Date.now()}.pdf`,
      values
    });
    res.json(out);
    
  } catch (e: any) { 
    console.error(e); 
    res.status(500).send(String(e.stack || e));
  }
});

app.listen(process.env.PORT || 3000, async () => {
  await ensureContainerAndUploadBlank();
  console.log(`Mock assistant on http://localhost:${process.env.PORT || 3000}`);
});

