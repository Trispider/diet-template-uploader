/**
 * Improved Template Upload Service
 * 
 * Extracts data from DOCX files and stores in Firestore matching
 * the existing PatientForm.jsx and AddTemplates.jsx structure.
 * 
 * Structure:
 * - users/{oderId} - Patient data (from CIF)
 * - users/{oderId}/dietPlans/{planId} - Individual diet plans
 * - templates/{templateId} - Diet templates (optional)
 */

import { db } from './firebase';
import { 
  doc, 
  setDoc, 
  collection,
  serverTimestamp,
  writeBatch,
  getDoc
} from 'firebase/firestore';
import { parseUserFiles } from '../utils/dietPlanParser';
import { generatePatientId } from '../utils/validation';

/**
 * Transform parsed CIF data to match PatientForm.jsx Firebase schema
 */
function transformCIFToPatientData(parsedCIF, folderName, dietPlanCount = 0) {
  const patientId = generatePatientId();
  
  return {
    // ===== IDENTIFICATION =====
    oderId: folderName,
    patientId: patientId,
    
    // ===== PERSONAL INFORMATION =====
    fullName: parsedCIF.fullName || '',
    dateOfBirth: parsedCIF.dateOfBirth || '',
    phoneCountryCode: parsedCIF.phoneCountryCode || '+91',
    phone: parsedCIF.phone || '',
    alternatePhoneCountryCode: parsedCIF.alternatePhoneCountryCode || '+91',
    alternatePhone: parsedCIF.alternatePhone || '',
    email: parsedCIF.email || '',
    gender: parsedCIF.gender || '',
    
    // ===== PHYSICAL MEASUREMENTS =====
    height: parsedCIF.height || '',
    heightUnit: parsedCIF.heightUnit || 'cm',
    heightFeet: parsedCIF.heightFeet || '',
    heightInches: parsedCIF.heightInches || '',
    weight: parsedCIF.weight || '',
    bmi: parsedCIF.bmi || '',
    idealWeight: parsedCIF.idealWeight || '',
    calorieRequirement: parsedCIF.calorieRequirement || '',
    proteinRequirement: parsedCIF.proteinRequirement || '',
    carbohydrateRequirement: parsedCIF.carbohydrateRequirement || '',
    fatRequirement: parsedCIF.fatRequirement || '',
    
    // ===== ACTIVITY & LOCATION =====
    activityLevel: parsedCIF.activityLevel || '',
    activityLevelDetails: parsedCIF.activityLevelDetails || '',
    address: parsedCIF.address || '',
    country: parsedCIF.country || 'India',
    state: parsedCIF.state || '',
    city: parsedCIF.city || '',
    referralSource: parsedCIF.referralSource || '',
    
    // ===== HEALTH CONCERNS =====
    mainHealthConcerns: Array.isArray(parsedCIF.mainHealthConcerns) 
      ? parsedCIF.mainHealthConcerns.join(', ')
      : parsedCIF.mainHealthConcerns || '',
    mainHealthConcernsOther: parsedCIF.mainHealthConcernsOther || '',
    complaints: parsedCIF.complaints || [],
    complaintNotes: parsedCIF.complaintNotes || '',
    
    // ===== HEALTH HISTORY =====
    diagnosedConditions: parsedCIF.diagnosedConditions || '',
    currentMedications: parsedCIF.currentMedications || '',
    currentSupplements: parsedCIF.currentSupplements || '',
    antibioticsTaken: parsedCIF.antibioticsTaken || '',
    familyHistory: parsedCIF.familyHistory || '',
    
    // ===== LIFESTYLE =====
    exercise: parsedCIF.exercise || '',
    exerciseDetails: parsedCIF.exerciseDetails || '',
    exerciseFrequency: parsedCIF.exerciseFrequency || '',
    workPhysicallyDemanding: parsedCIF.workPhysicallyDemanding || '',
    sleepHours: parsedCIF.sleepHours || '',
    caffeinated: parsedCIF.caffeinated || '',
    artificialSweeteners: parsedCIF.artificialSweeteners || '',
    energyLevelChanges: parsedCIF.energyLevelChanges || '',
    
    // ===== DIET =====
    allergies: Array.isArray(parsedCIF.allergies) 
      ? parsedCIF.allergies.join(', ')
      : parsedCIF.allergies || '',
    allergiesOther: parsedCIF.allergiesOther || '',
    bowelMovements: parsedCIF.bowelMovements || '',
    foodCravings: parsedCIF.foodCravings || '',
    dietaryRestrictions: Array.isArray(parsedCIF.dietaryRestrictions) 
      ? parsedCIF.dietaryRestrictions.join(', ')
      : parsedCIF.dietaryRestrictions || '',
    dietaryRestrictionsOther: parsedCIF.dietaryRestrictionsOther || '',
    foodsNotWillingToGiveUp: parsedCIF.foodsNotWillingToGiveUp || '',
    foodAddictions: parsedCIF.foodAddictions || '',
    
    // ===== HABITS =====
    smoking: parsedCIF.smoking || '',
    smokingDetails: parsedCIF.smokingDetails || '',
    smokingQuitWhen: parsedCIF.smokingQuitWhen || '',
    alcohol: parsedCIF.alcohol || '',
    alcoholFrequency: parsedCIF.alcoholFrequency || '',
    alcoholDetails: parsedCIF.alcoholDetails || '',
    alcoholQuitWhen: parsedCIF.alcoholQuitWhen || '',
    recreationalDrugs: parsedCIF.recreationalDrugs || '',
    drugsDetails: parsedCIF.drugsDetails || '',
    drugsQuitWhen: parsedCIF.drugsQuitWhen || '',
    waterIntake: parsedCIF.waterIntake || '',
    waterSource: parsedCIF.waterSource || '',
    
    // ===== MEAL TIMINGS =====
    mealTimings: parsedCIF.mealTimings || {
      breakfast: { time: '', foods: '' },
      amSnack: { time: '', foods: '' },
      lunch: { time: '', foods: '' },
      afternoonSnack: { time: '', foods: '' },
      dinner: { time: '', foods: '' },
      nightSnack: { time: '', foods: '' }
    },
    
    // ===== EMOTIONAL/STRESS =====
    eatMoreOrLessStress: parsedCIF.eatMoreOrLessStress || '',
    eatWhenEmotional: parsedCIF.eatWhenEmotional || '',
    stressLevel: parsedCIF.stressLevel || '',
    eatingDisorder: parsedCIF.eatingDisorder || '',
    
    // ===== MEDICAL =====
    surgeries: parsedCIF.surgeries || '',
    hasChildren: parsedCIF.hasChildren || '',
    childrenCount: parsedCIF.childrenCount || '',
    
    // ===== WOMEN'S HEALTH =====
    pmsSymptoms: parsedCIF.pmsSymptoms || '',
    periodType: parsedCIF.periodType || '',
    periodDuration: parsedCIF.periodDuration || '',
    cravingsBeforePeriod: parsedCIF.cravingsBeforePeriod || '',
    acneBeforePeriod: parsedCIF.acneBeforePeriod || '',
    menopausalSymptoms: parsedCIF.menopausalSymptoms || '',
    postMenopause: parsedCIF.postMenopause || '',
    menstrualCyclesPerYear: parsedCIF.menstrualCyclesPerYear || '',
    birthControl: parsedCIF.birthControl || '',
    birthControlYears: parsedCIF.birthControlYears || '',
    hormoneReplacement: parsedCIF.hormoneReplacement || '',
    givenBirth: parsedCIF.givenBirth || '',
    birthCount: parsedCIF.birthCount || '',
    miscarriage: parsedCIF.miscarriage || '',
    miscarriageCount: parsedCIF.miscarriageCount || '',
    melasma: parsedCIF.melasma || '',
    
    // ===== EXPECTATIONS =====
    visitExpectations: parsedCIF.visitExpectations || '',
    pastProgramsSuccess: parsedCIF.pastProgramsSuccess || '',
    specificGoals: parsedCIF.specificGoals || '',
    additionalComments: parsedCIF.additionalComments || '',
    
    // ===== STATUS =====
    dietPlanCount: dietPlanCount,
    registrationStatus: 'complete',
    dietPlanStatus: dietPlanCount > 0 ? 'active' : 'pending',
    
    // ===== METADATA =====
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    cifFileName: parsedCIF.fileName || '',
    parsedAt: parsedCIF.parsedAt || new Date().toISOString(),
    uploadSource: 'bulk-upload',
    parseConfidence: parsedCIF.parseConfidence || 0
  };
}

/**
 * Transform parsed diet plan to match Firebase schema
 */
function transformDietPlanData(parsedPlan, index) {
  // Create document ID from filename
  const planId = parsedPlan.fileName
    .replace('.docx', '')
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .toLowerCase();
  
  return {
    // ===== IDENTIFICATION =====
    planId: planId,
    fileName: parsedPlan.fileName,
    order: index + 1,
    
    // ===== CLIENT PROFILE =====
    clientName: parsedPlan.clientProfile?.name || '',
    dietDate: parsedPlan.clientProfile?.date || '',
    dietDuration: parsedPlan.clientProfile?.dietDuration || '',
    problemCase: parsedPlan.clientProfile?.problemCase || '',
    
    // ===== PATIENT PROFILE =====
    patientProfile: parsedPlan.patientProfile || {},
    
    // ===== NUTRITIONAL REQUIREMENTS =====
    nutritionalRequirements: parsedPlan.nutritionalRequirements || {},
    idealBodyWeight: parsedPlan.nutritionalRequirements?.idealBodyWeight || '',
    bmi: parsedPlan.nutritionalRequirements?.bmi || '',
    calorieRequirements: parsedPlan.nutritionalRequirements?.calorieRequirements || '',
    proteinRequirements: parsedPlan.nutritionalRequirements?.proteinRequirements || '',
    carbohydrateRequirements: parsedPlan.nutritionalRequirements?.carbohydrateRequirements || '',
    fatRequirements: parsedPlan.nutritionalRequirements?.fatRequirements || '',
    
    // ===== MEAL PLAN =====
    mealPlan: parsedPlan.mealPlan || [],
    
    // ===== RECOMMENDATIONS =====
    recommendations: parsedPlan.recommendations || [],
    
    // ===== GROCERY LIST =====
    groceryList: parsedPlan.groceryList || {},
    
    // ===== METADATA =====
    createdAt: serverTimestamp(),
    parsedAt: parsedPlan.parsedAt || new Date().toISOString(),
    uploadSource: 'bulk-upload'
  };
}

/**
 * Upload a single user's templates to Firestore
 */
export async function uploadUserTemplates(userData, onProgress) {
  const { folderName } = userData;
  const userId = folderName;
  
  const result = {
    userId,
    success: true,
    errors: [],
    warnings: [],
    cifUploaded: false,
    dietPlansUploaded: 0,
    patientData: null,
    dietPlansData: []
  };

  try {
    // Step 1: Parse all DOCX files
    onProgress?.(`[${userId}] Parsing DOCX files...`);
    const parsedData = await parseUserFiles(userData);
    
    if (parsedData.errors.length > 0) {
      result.errors.push(...parsedData.errors);
    }
    if (parsedData.warnings.length > 0) {
      result.warnings.push(...parsedData.warnings);
    }

    // Step 2: Transform and store CIF (Patient Details)
    if (parsedData.cif) {
      onProgress?.(`[${userId}] Transforming CIF data...`);
      
      const patientData = transformCIFToPatientData(
        parsedData.cif, 
        userId, 
        parsedData.dietPlans.length
      );
      
      result.patientData = patientData;
      
      onProgress?.(`[${userId}] Saving patient to Firestore...`);
      
      const userDocRef = doc(db, 'users', userId);
      await setDoc(userDocRef, patientData, { merge: true });
      
      result.cifUploaded = true;
      onProgress?.(`[${userId}] ✓ Patient saved (ID: ${patientData.patientId})`);
    }

    // Step 3: Transform and store each Diet Plan
    if (parsedData.dietPlans.length > 0) {
      onProgress?.(`[${userId}] Saving ${parsedData.dietPlans.length} diet plans...`);
      
      const batch = writeBatch(db);
      
      for (let i = 0; i < parsedData.dietPlans.length; i++) {
        const plan = parsedData.dietPlans[i];
        const dietPlanData = transformDietPlanData(plan, i);
        
        result.dietPlansData.push(dietPlanData);
        
        const planDocRef = doc(db, 'users', userId, 'dietPlans', dietPlanData.planId);
        batch.set(planDocRef, dietPlanData);
        result.dietPlansUploaded++;
      }
      
      await batch.commit();
      onProgress?.(`[${userId}] ✓ ${result.dietPlansUploaded} diet plans saved`);
    }

  } catch (error) {
    result.success = false;
    result.errors.push(error.message);
    onProgress?.(`[${userId}] ERROR: ${error.message}`);
  }

  return result;
}

/**
 * Preview upload - parse and transform without saving
 */
export async function previewUserData(userData, onProgress) {
  const { folderName } = userData;
  const userId = folderName;
  
  const result = {
    userId,
    success: true,
    errors: [],
    warnings: [],
    patientData: null,
    dietPlansData: [],
    rawParsedData: null
  };

  try {
    onProgress?.(`[${userId}] Parsing files for preview...`);
    const parsedData = await parseUserFiles(userData);
    
    result.rawParsedData = parsedData;
    
    if (parsedData.errors.length > 0) {
      result.errors.push(...parsedData.errors);
    }
    if (parsedData.warnings.length > 0) {
      result.warnings.push(...parsedData.warnings);
    }

    // Transform CIF to preview
    if (parsedData.cif) {
      result.patientData = transformCIFToPatientData(
        parsedData.cif, 
        userId, 
        parsedData.dietPlans.length
      );
      
      // Remove serverTimestamp for preview (can't serialize)
      result.patientData.createdAt = new Date().toISOString();
      result.patientData.updatedAt = new Date().toISOString();
    }

    // Transform diet plans to preview
    for (let i = 0; i < parsedData.dietPlans.length; i++) {
      const plan = parsedData.dietPlans[i];
      const dietPlanData = transformDietPlanData(plan, i);
      dietPlanData.createdAt = new Date().toISOString();
      result.dietPlansData.push(dietPlanData);
    }

  } catch (error) {
    result.success = false;
    result.errors.push(error.message);
  }

  return result;
}

/**
 * Bulk upload all users' templates
 */
export async function bulkUploadTemplates(validatedData, onProgress, onUserComplete) {
  const results = {
    totalUsers: validatedData.users.size,
    successfulUsers: 0,
    failedUsers: 0,
    skippedUsers: 0,
    userResults: []
  };

  let processedCount = 0;

  for (const [userId, userData] of validatedData.users) {
    processedCount++;
    onProgress?.(`\n━━━ Processing ${processedCount}/${results.totalUsers}: ${userId} ━━━`);
    
    // Skip invalid folders
    if (!userData.validation.valid) {
      results.skippedUsers++;
      results.userResults.push({
        userId,
        success: false,
        errors: userData.validation.errors,
        skipped: true
      });
      onProgress?.(`[${userId}] SKIPPED - validation errors`);
      onUserComplete?.(userId, false, userData.validation.errors);
      continue;
    }

    // Upload valid folder
    const uploadResult = await uploadUserTemplates(userData, onProgress);
    results.userResults.push(uploadResult);

    if (uploadResult.success) {
      results.successfulUsers++;
      onUserComplete?.(userId, true);
    } else {
      results.failedUsers++;
      onUserComplete?.(userId, false, uploadResult.errors);
    }
  }

  return results;
}

/**
 * Bulk preview - parse all without uploading
 */
export async function bulkPreviewTemplates(validatedData, onProgress) {
  const results = {
    totalUsers: validatedData.users.size,
    parsedUsers: 0,
    failedUsers: 0,
    userPreviews: []
  };

  for (const [userId, userData] of validatedData.users) {
    if (!userData.validation.valid) {
      results.failedUsers++;
      results.userPreviews.push({
        userId,
        success: false,
        errors: userData.validation.errors,
        skipped: true
      });
      continue;
    }

    const preview = await previewUserData(userData, onProgress);
    results.userPreviews.push(preview);
    
    if (preview.success) {
      results.parsedUsers++;
    } else {
      results.failedUsers++;
    }
  }

  return results;
}

/**
 * Check if user already exists in Firestore
 */
export async function checkUserExists(userId) {
  try {
    const userDocRef = doc(db, 'users', userId);
    const userDoc = await getDoc(userDocRef);
    return userDoc.exists();
  } catch (error) {
    console.error('Error checking user existence:', error);
    return false;
  }
}

export default {
  uploadUserTemplates,
  previewUserData,
  bulkUploadTemplates,
  bulkPreviewTemplates,
  checkUserExists
};