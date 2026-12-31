export interface MedicineSuggestion {
  name: string;
  cat: string;
  unit: string;
  perCard: number;
  perBox: number;
  reorder?: number;
}

export const MEDICINE_CATALOGUE: MedicineSuggestion[] = [
  // Analgesics & Antipyretics
  { name: 'Paracetamol 500 mg', cat: 'Analgesics', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Paracetamol 120 mg/5 mL syrup', cat: 'Analgesics', unit: 'bottles', perCard: 0, perBox: 0 },
  { name: 'Paracetamol 250 mg/5 mL syrup', cat: 'Analgesics', unit: 'bottles', perCard: 0, perBox: 0 },
  { name: 'Ibuprofen 200 mg', cat: 'Analgesics', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Ibuprofen 400 mg', cat: 'Analgesics', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Diclofenac Sodium 50 mg', cat: 'Analgesics', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Mefenamic Acid 500 mg', cat: 'Analgesics', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Naproxen 250 mg', cat: 'Analgesics', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Celecoxib 200 mg', cat: 'Analgesics', unit: 'capsules', perCard: 10, perBox: 100 },
  { name: 'Tramadol 50 mg', cat: 'Analgesics', unit: 'capsules', perCard: 10, perBox: 100 },
  { name: 'Aspirin 75 mg', cat: 'Analgesics', unit: 'tablets', perCard: 10, perBox: 100 },

  // Antibiotics
  { name: 'Amoxicillin 250 mg', cat: 'Antibiotics', unit: 'capsules', perCard: 10, perBox: 100 },
  { name: 'Amoxicillin 500 mg', cat: 'Antibiotics', unit: 'capsules', perCard: 10, perBox: 100 },
  { name: 'Amoxicillin 125 mg/5 mL syrup', cat: 'Antibiotics', unit: 'bottles', perCard: 0, perBox: 0 },
  { name: 'Co-Amoxiclav 625 mg', cat: 'Antibiotics', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Co-Amoxiclav 375 mg', cat: 'Antibiotics', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Azithromycin 500 mg', cat: 'Antibiotics', unit: 'tablets', perCard: 3, perBox: 30 },
  { name: 'Azithromycin 250 mg', cat: 'Antibiotics', unit: 'tablets', perCard: 6, perBox: 60 },
  { name: 'Cephalexin 500 mg', cat: 'Antibiotics', unit: 'capsules', perCard: 10, perBox: 100 },
  { name: 'Cefuroxime 500 mg', cat: 'Antibiotics', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Ciprofloxacin 500 mg', cat: 'Antibiotics', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Cloxacillin 250 mg', cat: 'Antibiotics', unit: 'capsules', perCard: 10, perBox: 100 },
  { name: 'Cloxacillin 500 mg', cat: 'Antibiotics', unit: 'capsules', perCard: 10, perBox: 100 },
  { name: 'Doxycycline 100 mg', cat: 'Antibiotics', unit: 'capsules', perCard: 10, perBox: 100 },
  { name: 'Metronidazole 400 mg', cat: 'Antibiotics', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Erythromycin 500 mg', cat: 'Antibiotics', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Clarithromycin 500 mg', cat: 'Antibiotics', unit: 'tablets', perCard: 10, perBox: 100 },

  // Antihistamines & Allergy
  { name: 'Cetirizine 10 mg', cat: 'Antihistamines', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Cetirizine 5 mg/5 mL syrup', cat: 'Antihistamines', unit: 'bottles', perCard: 0, perBox: 0 },
  { name: 'Chlorphenamine 4 mg', cat: 'Antihistamines', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Loratadine 10 mg', cat: 'Antihistamines', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Fexofenadine 120 mg', cat: 'Antihistamines', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Fexofenadine 180 mg', cat: 'Antihistamines', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Levocetirizine 5 mg', cat: 'Antihistamines', unit: 'tablets', perCard: 10, perBox: 100 },

  // Respiratory
  { name: 'Salbutamol inhaler 100 mcg', cat: 'Respiratory', unit: 'inhalers', perCard: 0, perBox: 10 },
  { name: 'Salbutamol 2 mg', cat: 'Respiratory', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Salbutamol 4 mg', cat: 'Respiratory', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Montelukast 10 mg', cat: 'Respiratory', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Montelukast 4 mg chewable', cat: 'Respiratory', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Beclometasone inhaler 200 mcg', cat: 'Respiratory', unit: 'inhalers', perCard: 0, perBox: 10 },
  { name: 'Prednisolone 5 mg', cat: 'Respiratory', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Dextromethorphan cough syrup', cat: 'Respiratory', unit: 'bottles', perCard: 0, perBox: 0 },
  { name: 'Bromhexine 8 mg', cat: 'Respiratory', unit: 'tablets', perCard: 10, perBox: 100 },

  // Gastric
  { name: 'Omeprazole 20 mg', cat: 'Gastric', unit: 'capsules', perCard: 10, perBox: 100 },
  { name: 'Pantoprazole 40 mg', cat: 'Gastric', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Esomeprazole 40 mg', cat: 'Gastric', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Famotidine 20 mg', cat: 'Gastric', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Domperidone 10 mg', cat: 'Gastric', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Ondansetron 4 mg', cat: 'Gastric', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Hyoscine Butylbromide 10 mg', cat: 'Gastric', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Antacid suspension 200 mL', cat: 'Gastric', unit: 'bottles', perCard: 0, perBox: 0 },
  { name: 'Loperamide 2 mg', cat: 'Gastric', unit: 'capsules', perCard: 10, perBox: 100 },

  // Diabetes
  { name: 'Metformin 500 mg', cat: 'Diabetes', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Metformin 850 mg', cat: 'Diabetes', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Gliclazide 40 mg', cat: 'Diabetes', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Gliclazide 80 mg', cat: 'Diabetes', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Glimepiride 2 mg', cat: 'Diabetes', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Sitagliptin 50 mg', cat: 'Diabetes', unit: 'tablets', perCard: 10, perBox: 100 },

  // Cardiovascular
  { name: 'Atorvastatin 10 mg', cat: 'Cardiovascular', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Atorvastatin 20 mg', cat: 'Cardiovascular', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Rosuvastatin 10 mg', cat: 'Cardiovascular', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Amlodipine 5 mg', cat: 'Cardiovascular', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Losartan 50 mg', cat: 'Cardiovascular', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Enalapril 5 mg', cat: 'Cardiovascular', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Atenolol 50 mg', cat: 'Cardiovascular', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Clopidogrel 75 mg', cat: 'Cardiovascular', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Furosemide 40 mg', cat: 'Cardiovascular', unit: 'tablets', perCard: 10, perBox: 100 },

  // Vitamins & Other
  { name: 'Oral rehydration salts (ORS)', cat: 'Other', unit: 'sachets', perCard: 0, perBox: 20 },
  { name: 'Vitamin C 100 mg', cat: 'Vitamins', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Vitamin B Complex', cat: 'Vitamins', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Folic Acid 5 mg', cat: 'Vitamins', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Ferrous Sulfate 200 mg', cat: 'Vitamins', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Calcium + Vitamin D3', cat: 'Vitamins', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Zinc Sulfate 20 mg', cat: 'Vitamins', unit: 'tablets', perCard: 10, perBox: 100 },
  { name: 'Betadine solution 100 mL', cat: 'Other', unit: 'bottles', perCard: 0, perBox: 0 },
  { name: 'Hydrocortisone 1% cream', cat: 'Other', unit: 'tubes', perCard: 0, perBox: 0 },
  { name: 'Clotrimazole 1% cream', cat: 'Other', unit: 'tubes', perCard: 0, perBox: 0 },
  { name: 'Normal Saline 0.9% 500 mL', cat: 'Other', unit: 'bottles', perCard: 0, perBox: 20 },
  { name: 'Disposable Syringe 5 mL', cat: 'Other', unit: 'pcs', perCard: 0, perBox: 100 },
  { name: 'Examination Gloves (M)', cat: 'Other', unit: 'pcs', perCard: 0, perBox: 100 },
];
