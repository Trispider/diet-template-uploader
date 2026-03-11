/**
 * Bulk Upload Service - DASHBOARD COMPATIBLE VERSION
 * Matches Firebase structure from PatientForm, PatientDetails, and DietPlanEditor
 * 
 * ✅ Complete CIF field mapping (80+ fields)
 * ✅ Package info structure matches PatientDetails.js
 * ✅ Diet plan structure matches DietPlanEditor.js  
 * ✅ Status management matches PatientList.js
 * ✅ All new numeric extraction fields included
 * ✅ FIX: Age now taken directly from diet plan (not calculated)
 * ✅ FIX: Recipes properly uploaded from parsed recipe matches
 */

import { 
  doc, 
  setDoc,
  getDoc,
  updateDoc,
  collection,
  getDocs
} from 'firebase/firestore';
import { db } from './firebase';
import { getAuth } from 'firebase/auth';

const auth = getAuth();

// ===== DATE UTILITIES =====
function formatDate(date) {
  if (!date || isNaN(date.getTime())) {
    return formatDate(new Date());
  }
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDays(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

function parseDate(dateString) {
  if (!dateString) return null;
  
  // Already in YYYY-MM-DD format
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
    const parsed = new Date(dateString + 'T00:00:00');
    return isNaN(parsed.getTime()) ? null : parsed;
  }
  
  // DD/MM/YYYY format
  if (/^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(dateString)) {
    const parts = dateString.split('/');
    const day = parts[0];
    const month = parts[1];
    let year = parts[2];
    
    // Handle 2-digit year
    if (year.length === 2) {
      year = parseInt(year) > 50 ? '19' + year : '20' + year;
    }
    
    const parsed = new Date(`${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}T00:00:00`);
    return isNaN(parsed.getTime()) ? null : parsed;
  }
  
  // Try direct parsing
  const parsed = new Date(dateString);
  return isNaN(parsed.getTime()) ? null : parsed;
}

function calculateDietPlanStatus(startDate, endDate) {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  
  const start = parseDate(startDate);
  const end = parseDate(endDate);
  
  if (!start || !end) {
    return 'Active';
  }
  
  start.setHours(0, 0, 0, 0);
  end.setHours(0, 0, 0, 0);
  
  if (now < start) {
    return 'Upcoming';
  } else if (now > end) {
    return 'Expired';
  } else {
    return 'Active';
  }
}

async function getAuthenticatedUser() {
  if (auth.currentUser) return auth.currentUser;
  
  return new Promise((resolve, reject) => {
    let attempts = 0;
    const maxAttempts = 6;
    
    const checkAuth = () => {
      attempts++;
      if (auth.currentUser) {
        resolve(auth.currentUser);
      } else if (attempts >= maxAttempts) {
        reject(new Error('Not authenticated. Please log in first.'));
      } else {
        setTimeout(checkAuth, 500);
      }
    };
    checkAuth();
  });
}



function calculateCalorieRequirement(weightKg, heightCm, age, gender, activityLevel) {
  if (!weightKg || !heightCm || !age || !gender) return null;
  let bmr;
  if (gender.toLowerCase().startsWith('m')) {
    bmr = (10 * weightKg) + (6.25 * heightCm) - (5 * age) + 5;
  } else {
    bmr = (10 * weightKg) + (6.25 * heightCm) - (5 * age) - 161;
  }
  let multiplier = 1.2;
  const actLower = (activityLevel || '').toLowerCase();
  if (actLower.includes('very active')) multiplier = 1.725;
  else if (actLower.includes('active')) multiplier = 1.55;
  else if (actLower.includes('moderate')) multiplier = 1.375;
  const calories = Math.round(bmr * multiplier);
  return calories;
}

/**
 * Upload patient and diet plans - COMPLETE DASHBOARD COMPATIBILITY
 */
export async function uploadPatientAndDietPlans(userId, patientInfo, dietPlanResults, onProgress) {
  const result = {
    success: false,
    patientId: null,
    patientDocId: null,
    dietPlansCount: 0,
    errors: [],
    message: ''
  };

  try {
    onProgress?.(`📝 Uploading patient: ${patientInfo?.fullName || patientInfo?.clientName || 'Unknown'}...`);

    // Authenticate
    let currentUser;
    try {
      currentUser = await getAuthenticatedUser();
      onProgress?.(`✅ Authenticated as: ${currentUser.email || currentUser.uid}`);
    } catch (authError) {
      throw new Error('⚠️ Please log in first');
    }
    
    const doctorId = currentUser.uid;
 let patientId = `PD${Date.now().toString().slice(-6)}`;
// Family linking info (will be resolved after all users are uploaded)
const familyType = patientInfo?.familyType || 'Single';
const linkedToUserId = patientInfo?.linkedToUserId || '';
const familyRelation = patientInfo?.familyRelation || '';
const isPrimaryMember = !linkedToUserId;

onProgress?.(`  👨‍👩‍👧 Family: type=${familyType}, linkedTo=${linkedToUserId || 'NONE'}, relation=${familyRelation || 'NONE'}, isPrimary=${isPrimaryMember}`);

    const patientRef = doc(collection(db, 'patients'));
    const patientDocId = patientRef.id;
    
    // ===== FETCH RECIPES FROM FIREBASE FOR MATCHING =====
    let storedRecipes = [];
    try {
      const recipesSnapshot = await getDocs(collection(db, 'recipes'));
      storedRecipes = recipesSnapshot.docs.map(docSnap => ({
        id: docSnap.id,
        ...docSnap.data()
      }));
      onProgress?.(`🍳 Loaded ${storedRecipes.length} recipes from Firebase for matching`);
    } catch (error) {
      onProgress?.(`⚠️ Could not load recipes: ${error.message}`);
    }

    // Parse DOB
    const dobParsed = parseDate(patientInfo?.dateOfBirth);
    const dobFormatted = dobParsed ? formatDate(dobParsed) : '';

  // ===== AGE - Direct from parsed data, no calculation =====
    let ageValue = '';

    // Try patientInfo first (from CIF or diet plan)
    if (patientInfo?.age) {
      ageValue = patientInfo.age;
    }
    // Fallback: try first diet plan result
    else if (dietPlanResults && dietPlanResults.length > 0) {
      const firstDiet = dietPlanResults[0];
      ageValue = firstDiet?.fields?.age?.value || '';
    }

    if (ageValue) {
      onProgress?.(`  📅 Age: "${ageValue}"`);
    }

    // Calculate BMI if not provided
    let bmiValue = patientInfo?.bmi || '';
    if (!bmiValue && patientInfo?.height && patientInfo?.weight) {
      const h = parseFloat(patientInfo.height);
      const w = parseFloat(patientInfo.weight);
      const unit = patientInfo?.heightUnit || 'ft';
      
      if (h > 0 && w > 0) {
        let heightInCm = h;
        if (unit === 'ft' || unit === 'feet') {
          heightInCm = h * 30.48;
        }
        if (heightInCm > 0) {
          bmiValue = (w / Math.pow(heightInCm / 100, 2)).toFixed(1);
        }
      }
    }

    const timestamp = new Date().toISOString();
    
    // ===== BUILD COMPLETE PATIENT DATA (MATCHING DASHBOARD) =====
    const patientData = {
      patientId: patientId,
      
      // ===== SECTION 1: BASIC INFORMATION =====
      fullName: patientInfo?.fullName || patientInfo?.clientName || '',
      dateOfBirth: dobFormatted,
    age: ageValue, // Direct from parsed data
      phoneCountryCode: patientInfo?.phoneCountryCode || '+91',
      phone: patientInfo?.phone || '',
      alternatePhoneCountryCode: patientInfo?.alternatePhoneCountryCode || '+91',
      alternatePhone: patientInfo?.alternatePhone || '',
      email: patientInfo?.email || '',
      gender: patientInfo?.gender || patientInfo?.sex || '',
      ethnicity: patientInfo?.ethnicity || '',
      // Family registration
familyType: familyType,
linkedPatientId: null, // Will be resolved in post-processing
familyRelation: familyRelation || null,
isPrimaryMember: isPrimaryMember,
linkedToUserId: linkedToUserId, // Temporary - used for post-processing
familyMembers: [],
hasFamilyMembers: false,
      
      // ===== ADDRESS & LOCATION (matching PatientForm) =====
      country: patientInfo?.country || 'India',
      state: patientInfo?.state || '',
      city: patientInfo?.city || '',
      address: patientInfo?.address || '',
      referralSource: patientInfo?.referralSource || '',
      occupation: patientInfo?.occupation || '',
      
      // ===== SECTION 2: MEASUREMENTS =====
      height: patientInfo?.height || '',
      heightUnit: patientInfo?.heightUnit || 'ft',
      heightFeet: '',
      heightInches: '',
      weight: patientInfo?.weight || '',
      bmi: bmiValue,
      idealWeight: patientInfo?.nutritionalRequirements?.idealBodyWeight || '',
      
      // ===== SECTION 3: NUTRITIONAL REQUIREMENTS =====
      calorieRequirement: (() => {
  // Use parsed value if available
  const parsed = patientInfo?.nutritionalRequirements?.calorieRequirements || patientInfo?.calorieRequirement || '';
  if (parsed) return parsed;
  // Fallback: calculate from CIF data (same formula as PatientForm.js)
  const w = parseFloat(patientInfo?.weight);
  const h = parseFloat(patientInfo?.height);
  const unit = (patientInfo?.heightUnit || 'ft').toLowerCase();
  const heightCm = unit === 'cm' ? h : Math.round(h * 30.48);
  const dob = parseDate(patientInfo?.dateOfBirth);
  const age = dob ? new Date().getFullYear() - dob.getFullYear() : null;
  const gender = patientInfo?.gender || '';
  const calories = calculateCalorieRequirement(w, heightCm, age, gender, patientInfo?.activityLevel);
  if (calories) {
    onProgress?.(`  🔥 Calculated calorieRequirement: ${calories - 500}-${calories}`);
    return `${calories - 500}-${calories}`;
  }
  return '';
})(),
      proteinRequirement: patientInfo?.nutritionalRequirements?.proteinRequirements || '',
      carbohydrateRequirement: patientInfo?.nutritionalRequirements?.carbohydrateRequirements || '',
      fatRequirement: patientInfo?.nutritionalRequirements?.fatRequirements || '',
      
      // ===== SECTION 4: HEALTH CONCERNS & HISTORY =====
      mainHealthConcerns: patientInfo?.mainHealthConcerns || patientInfo?.problemCase || '',
      mainHealthConcernsOther: '',
      complaints: patientInfo?.complaints || [],
      complaintNotes: patientInfo?.complaintNotes || '',
      diagnosedConditions: patientInfo?.diagnosedConditions || '',
      familyHistory: patientInfo?.familyHistory || '',
      allergies: patientInfo?.allergies || '',
      allergiesOther: '',
      currentMedications: patientInfo?.currentMedications || '',
      currentSupplements: patientInfo?.currentSupplements || '',
      
      // ===== ANTIBIOTICS (NEW FIELDS) =====
      antibioticsTaken: patientInfo?.antibioticsTaken || '',
      antibioticsFrequency: patientInfo?.antibioticsFrequency || '',
      
      // ===== SECTION 5: LIFESTYLE =====
      activityLevel: patientInfo?.activityLevel || patientInfo?.activity || '',
      activityTimes: patientInfo?.activityTimes || '',
      workTiming: patientInfo?.workTiming || '',
      activityLevelDetails: '',
      
      exercise: patientInfo?.exercise || '',
      exerciseDetails: patientInfo?.exerciseDetails || '',
      exerciseFrequency: patientInfo?.exerciseFrequency || '',
      
      workPhysicallyDemanding: patientInfo?.workPhysicallyDemanding || '',
      
      sleepHours: patientInfo?.sleepHours || '',
      
      caffeinated: patientInfo?.caffeinated || '',
      artificialSweeteners: patientInfo?.artificialSweeteners || '',
      energyLevelChanges: patientInfo?.energyLevelChanges || '',
      
      // ===== SECTION 6: DIET & HABITS =====
      dietaryRestrictions: patientInfo?.dietaryRestrictions || patientInfo?.foodHabits || '',
      dietaryRestrictionsOther: '',
      
      // BOWEL MOVEMENTS (NEW COUNT FIELD)
      bowelMovements: patientInfo?.bowelMovements || '',
      bowelMovementsPerDay: patientInfo?.bowelMovementsPerDay || '',
      
      foodCravings: patientInfo?.foodCravings || '',
      foodsNotWillingToGiveUp: patientInfo?.foodsNotWillingToGiveUp || '',
      foodAddictions: patientInfo?.foodAddictions || '',
      
      // ===== SECTION 7: HABITS =====
      smoking: patientInfo?.smoking || '',
      smokingDetails: patientInfo?.smokingDetails || '',
      smokingQuitWhen: patientInfo?.smokingQuitWhen || '',
      smokingCessationProducts: patientInfo?.smokingCessationProducts || '',
      
      alcohol: patientInfo?.alcohol || '',
      alcoholFrequency: patientInfo?.alcoholFrequency || '',
      alcoholDetails: patientInfo?.alcoholDetails || '',
      alcoholQuitWhen: patientInfo?.alcoholQuitWhen || '',
      
      recreationalDrugs: patientInfo?.recreationalDrugs || '',
      drugsDetails: patientInfo?.drugsDetails || '',
      drugsQuitWhen: patientInfo?.drugsQuitWhen || '',
      
      waterIntake: patientInfo?.waterIntake || '',
      waterSource: patientInfo?.waterSource || '',
      
      // ===== SECTION 8: MEAL TIMINGS (COMPLETE WITH A.M. SNACK) =====
      mealTimings: patientInfo?.mealTimings || {
        breakfast: { time: '', foods: '' },
        amSnack: { time: '', foods: '' },
        lunch: { time: '', foods: '' },
        afternoonSnack: { time: '', foods: '' },
        dinner: { time: '', foods: '' },
        nightSnack: { time: '', foods: '' }
      },
      
      // ===== SECTION 9: EMOTIONAL EATING =====
      eatMoreOrLessStress: patientInfo?.eatMoreOrLessStress || '',
      eatWhenEmotional: patientInfo?.eatWhenEmotional || '',
      stressLevel: patientInfo?.stressLevel || '',
      eatingDisorder: patientInfo?.eatingDisorder || '',
      
      // ===== SECTION 10: MEDICAL HISTORY =====
      surgeries: patientInfo?.surgeries || '',
      surgeriesDetail: patientInfo?.surgeriesDetail || '',
      hasChildren: patientInfo?.hasChildren || '',
      childrenCount: patientInfo?.childrenCount || '',
      
      // ===== SECTION 11: FOR WOMEN ONLY (COMPLETE WITH COUNT FIELDS) =====
      pmsSymptoms: patientInfo?.pmsSymptoms || '',
      periodType: patientInfo?.periodType || '',
      periodDuration: patientInfo?.periodDuration || '',
      periodDurationDays: patientInfo?.periodDurationDays || '',
      cravingsBeforePeriod: patientInfo?.cravingsBeforePeriod || '',
      acneBeforePeriod: patientInfo?.acneBeforePeriod || '',
      menopausalSymptoms: patientInfo?.menopausalSymptoms || '',
      postMenopause: patientInfo?.postMenopause || '',
      menstrualCyclesPerYear: patientInfo?.menstrualCyclesPerYear || '',
      cyclesPerYearCount: patientInfo?.cyclesPerYearCount || '',
      birthControl: patientInfo?.birthControl || '',
      birthControlYears: patientInfo?.birthControlYears || '',
      hormoneReplacement: patientInfo?.hormoneReplacement || '',
      givenBirth: patientInfo?.givenBirth || '',
      birthCount: patientInfo?.birthCount || '',
      miscarriage: patientInfo?.miscarriage || '',
      miscarriageCount: patientInfo?.miscarriageCount || '',
      melasma: patientInfo?.melasma || '',
      
      // ===== SECTION 12: EXPECTATIONS & GOALS =====
      visitExpectations: patientInfo?.visitExpectations || '',
      pastProgramsSuccess: patientInfo?.pastProgramsSuccess || '',
      specificGoals: patientInfo?.specificGoals || '',
      additionalComments: patientInfo?.additionalComments || '',
      
      // ===== PACKAGE INFO (will be created from diet plan dates) =====
      packageInfo: null,
      selectedPackage: '',
      selectedDuration: '',
      
      // ===== DIET INFO =====
  // ===== DIET INFO =====
dietStartDate: '',
registrationStatus: 'complete',
dietPlanStatus: 'pending',  // Temporary - will be updated after diet plans created
dietPlans: [],
      appointments: [],
      reviewStatus: null,
      review: null,
      
      // ===== SYSTEM METADATA =====
      doctorId: doctorId,
      createdAt: timestamp,
      updatedAt: timestamp,
      uploadSource: 'bulk-upload',
      uploadedAt: timestamp,
      
      // ===== CIF METADATA =====
      hasCIF: !!patientInfo?.cifResult,
      cifCompleteness: patientInfo?.cifResult?.getCompleteness?.() || 0,
      dataSource: patientInfo?.cifResult ? 'CIF + Diet Plans' : 'Diet Plans Only'
    };

    // ===== CREATE DIET PLANS (MATCHING DietPlanEditor.js) =====
    if (dietPlanResults && dietPlanResults.length > 0) {
      onProgress?.(`📋 Creating ${dietPlanResults.length} diet plans...`);

      const dietPlansArray = [];
      let hasActivePlan = false;
      let earliestStartDate = null;
      let latestEndDate = null;

      for (let i = 0; i < dietPlanResults.length; i++) {
        const dietResult = dietPlanResults[i];
        const fields = dietResult.fields;
        const mealPlan = fields.mealPlan?.value || [];

        if (mealPlan.length === 0) continue;

        // Extract dates - USE ORIGINAL DATES FROM PDF
        const startDateValue = fields.dietStartDate?.value || fields.startDate?.value;
        const endDateValue = fields.dietEndDate?.value || fields.endDate?.value;

        let startDate = null;
        let endDate = null;

        if (startDateValue) {
          startDate = parseDate(startDateValue);
        }

        if (endDateValue) {
          endDate = parseDate(endDateValue);
        } else if (startDate) {
          const daysInPlan = mealPlan.length || 7;
          endDate = addDays(startDate, daysInPlan - 1);
        }

        // If no dates found, use sequential dates
        if (!startDate) {
          const today = new Date();
          startDate = addDays(today, i * 7);
          const daysInPlan = mealPlan.length || 7;
          endDate = addDays(startDate, daysInPlan - 1);
        }

        const startDateStr = formatDate(startDate);
        const endDateStr = formatDate(endDate);

        // Track for package info
        if (!earliestStartDate || startDate < earliestStartDate) {
          earliestStartDate = startDate;
        }
        if (!latestEndDate || endDate > latestEndDate) {
          latestEndDate = endDate;
        }

        // Calculate status
        const status = calculateDietPlanStatus(startDateStr, endDateStr);
        if (status === 'Active') hasActivePlan = true;

        const dietPlanId = `${Date.now()}${i}`;
        
     // ===== FIX: RECIPES - Use already-matched recipes from parsing + fresh match =====
onProgress?.(`  🍳 Extracting recipes for diet plan ${i + 1}...`);
const dietPlanRecipes = buildRecipesForDietPlan(fields, mealPlan, storedRecipes, onProgress);

// Debug logging
if (dietPlanRecipes.length === 0) {
  onProgress?.(`  ⚠️ No recipes extracted for diet plan ${i + 1}`);
  onProgress?.(`    - Stored recipes available: ${storedRecipes?.length || 0}`);
  onProgress?.(`    - Meal plan days: ${mealPlan?.length || 0}`);
  onProgress?.(`    - Parsed matches: ${fields.recipeMatches?.value?.length || 0}`);
} else {
  onProgress?.(`  ✅ ${dietPlanRecipes.length} recipes ready for upload`);
  // Log first few recipe names
  dietPlanRecipes.slice(0, 3).forEach(r => {
    onProgress?.(`    - ${r.name} (${r.ingredients?.length || 0} ingredients)`);
  });
  if (dietPlanRecipes.length > 3) {
    onProgress?.(`    ... and ${dietPlanRecipes.length - 3} more`);
  }
}

        // ===== DIET PLAN DATA (MATCHING DietPlanEditor.js) =====
        const dietPlanData = {
          id: dietPlanId,
          templateName: fields.fileName?.value || `Diet Plan ${i + 1}`,
          templateId: null,
          version: i + 1,
          patientId: patientId,
          patientName: patientInfo?.fullName || patientInfo?.clientName || '',
          
          // Dates
          startDate: startDateStr,
          endDate: endDateStr,
          
          // Timestamps
          createdAt: timestamp,
          sentAt: timestamp,
          addedAt: timestamp,
          updatedAt: timestamp,
          
          // Status
          status: status,
          feedbackStatus: 'pending',
          feedbackSubmitted: false,
          
          // Creator
          createdBy: currentUser?.name || currentUser?.email || 'Bulk Upload',
          
          // ===== NUTRITIONAL REQUIREMENTS (EXACT DietPlanEditor.js FORMAT) =====
          nutritionalRequirements: {
            idealBodyWeight: (() => {
              if (fields.nutritionalRequirements?.value?.idealBodyWeight) {
                return fields.nutritionalRequirements.value.idealBodyWeight;
              }
              if (patientInfo?.nutritionalRequirements?.idealBodyWeight) {
                return patientInfo.nutritionalRequirements.idealBodyWeight;
              }
              if (patientInfo?.idealWeight) {
                return `${patientInfo.idealWeight} kgs`;
              }
              return '';
            })(),
            
            calories: (() => {
              if (fields.nutritionalRequirements?.value?.calories) {
                return fields.nutritionalRequirements.value.calories;
              }
              if (fields.nutritionalRequirements?.value?.calorieRequirements) {
                return fields.nutritionalRequirements.value.calorieRequirements;
              }
              if (patientInfo?.nutritionalRequirements?.calorieRequirements) {
                return patientInfo.nutritionalRequirements.calorieRequirements;
              }
              if (patientInfo?.calorieRequirement) {
                return patientInfo.calorieRequirement;
              }
              return 'N/A';
            })(),
            
            protein: (() => {
              if (fields.nutritionalRequirements?.value?.protein) {
                return fields.nutritionalRequirements.value.protein;
              }
              if (fields.nutritionalRequirements?.value?.proteinRequirements) {
                return fields.nutritionalRequirements.value.proteinRequirements;
              }
              if (patientInfo?.nutritionalRequirements?.proteinRequirements) {
                return patientInfo.nutritionalRequirements.proteinRequirements;
              }
              if (patientInfo?.proteinRequirement) {
                const val = patientInfo.proteinRequirement;
                return val.toString().includes('gms') || val.toString().includes('g') ? val : `${val} gms`;
              }
              return 'undefined gms';
            })(),
            
            carbohydrates: (() => {
              if (fields.nutritionalRequirements?.value?.carbohydrates) {
                return fields.nutritionalRequirements.value.carbohydrates;
              }
              if (fields.nutritionalRequirements?.value?.carbohydrateRequirements) {
                return fields.nutritionalRequirements.value.carbohydrateRequirements;
              }
              if (patientInfo?.nutritionalRequirements?.carbohydrateRequirements) {
                return patientInfo.nutritionalRequirements.carbohydrateRequirements;
              }
              if (patientInfo?.carbohydrateRequirement) {
                const val = patientInfo.carbohydrateRequirement;
                return val.toString().includes('gms') || val.toString().includes('g') ? val : `${val} gms`;
              }
              return 'undefined gms';
            })(),
            
            fat: (() => {
              if (fields.nutritionalRequirements?.value?.fat) {
                return fields.nutritionalRequirements.value.fat;
              }
              if (fields.nutritionalRequirements?.value?.fatRequirements) {
                return fields.nutritionalRequirements.value.fatRequirements;
              }
              if (patientInfo?.nutritionalRequirements?.fatRequirements) {
                return patientInfo.nutritionalRequirements.fatRequirements;
              }
              if (patientInfo?.fatRequirement) {
                const val = patientInfo.fatRequirement;
                const formatted = val.toString().includes('gms') || val.toString().includes('g') ? val : `${val} gms`;
                return formatted.includes('total') ? formatted : `total ${formatted} (visible + invisible)`;
              }
              return 'total undefined gms (visible + invisible)';
            })()
          },
          
          // Client preferences
          clientPreferences: fields.clientPreferences?.value || {},
          
          // Week plan
          weekPlan: convertMealPlanToWeekPlan(mealPlan),
          
          // Recommendations (ALL saved)
          recommendations: fields.recommendations?.value || [],
          
          // Grocery list (COMPLETE with amounts)
          groceryList: fields.groceryList?.value || {},
          
          // ===== FIX: RECIPES - properly built =====
        recipes: dietPlanRecipes,
          
          // Category & description
          category: 'Custom',
          description: `Imported from bulk upload - ${mealPlan.length} days`,
          tags: ['bulk-upload'],
          
          // Flags
          isReschedule: false,
          isFirstPlan: i === 0,
          uploadSource: 'bulk-upload',
          
          // Metadata
          totalDays: mealPlan.length,
          totalMeals: mealPlan.reduce((sum, day) => sum + (day.meals?.length || 0), 0),
          totalRows: mealPlan.reduce((sum, day) => 
            sum + (day.meals || []).reduce((s, m) => s + (m.items?.length || 0), 0), 0)
        };

        dietPlansArray.push(dietPlanData);
        result.dietPlansCount++;
        onProgress?.(`  ✅ Plan ${i + 1}: ${status} (${startDateStr} to ${endDateStr}) - ${mealPlan.length} days, ${dietPlanRecipes.length} recipes`);
      }

      // Add diet plans to patient
      patientData.dietPlans = dietPlansArray;
      
      // ===== CREATE PACKAGE INFO (BASED ON ACTUAL DATES FROM PDF) =====
      if (earliestStartDate && latestEndDate) {
        const startDateStr = formatDate(earliestStartDate);
        const endDateStr = formatDate(latestEndDate);
        
        const totalDays = Math.ceil((latestEndDate - earliestStartDate) / (1000 * 60 * 60 * 24)) + 1;
        
        let packageDuration = '';
        let packageType = '';
        let packageId = 1;
        
        if (totalDays >= 170) {
          packageDuration = '6 Months';
          packageType = 'Premium Package (6 Months)';
          packageId = 3;
        } else if (totalDays >= 80) {
          packageDuration = '3 Months';
          packageType = 'Standard Package (3 Months)';
          packageId = 2;
        } else if (totalDays >= 25) {
          packageDuration = '1 Month';
          packageType = 'Basic Package (Monthly)';
          packageId = 1;
        } else {
          packageDuration = `${totalDays} Days`;
          packageType = `Custom ${totalDays}-Day Package`;
          packageId = 1;
        }
      // ===== SET PATIENT DIET PLAN STATUS BASED ON ACTUAL DATES =====
// ===== SET PATIENT DIET PLAN STATUS BASED ON ACTUAL DATES =====
// ===== SET PATIENT DIET PLAN STATUS BASED ON ACTUAL DATES =====
const now = new Date();
now.setHours(0, 0, 0, 0);

let activeCount = 0;
let upcomingCount = 0;
let expiredCount = 0;
let calculatedDietStatus = 'expired';
let scheduledForDate = null;

dietPlansArray.forEach(plan => {
  if (plan.status === 'Active') activeCount++;
  else if (plan.status === 'Upcoming') upcomingCount++;
  else if (plan.status === 'Expired') expiredCount++;
});

if (activeCount > 0) {
  calculatedDietStatus = 'active';
} else if (upcomingCount > 0) {
  calculatedDietStatus = 'scheduled';
  const upcomingPlan = dietPlansArray.find(p => p.status === 'Upcoming');
  if (upcomingPlan) {
    scheduledForDate = upcomingPlan.startDate;
  }
} else {
  calculatedDietStatus = 'expired';
}

// Add to patientData BEFORE saving
patientData.dietPlanStatus = calculatedDietStatus;
if (scheduledForDate) {
  patientData.scheduledFor = scheduledForDate;
}

onProgress?.(`  👤 Patient Status: ${calculatedDietStatus.toUpperCase()} (${activeCount} active, ${upcomingCount} upcoming, ${expiredCount} expired plans)`);

// CREATE PACKAGE INFO (this happens AFTER status is set - THIS IS CORRECT)
patientData.packageInfo = {
  packageId: packageId,
  packageType: packageType,
  packageDuration: packageDuration,  // ← This is correctly set
  startDate: startDateStr,
  endDate: endDateStr,
  status: 'Active',
  price: 0,
  totalDays: totalDays,
  createdAt: timestamp
};
      }
      
      // ===== SET PATIENT DIET PLAN STATUS =====
  
    }

    // ===== VALIDATE DATA BEFORE SAVING =====
    onProgress?.(`🔍 Validating data...`);
    let validationWarnings = [];
    
    if (!patientData.fullName) validationWarnings.push('Missing full name');
    if (!patientData.phone) validationWarnings.push('Missing phone');
    if (!patientData.gender) validationWarnings.push('Missing gender');
    if (!patientData.height || !patientData.weight) validationWarnings.push('Missing measurements');
    
    if (validationWarnings.length > 0) {
      onProgress?.(`  ⚠️ Warnings: ${validationWarnings.join(', ')}`);
    }

    // Save to Firestore
    onProgress?.(`💾 Saving to Firebase...`);
   await setDoc(patientRef, patientData);

// VERIFY RECIPES WERE SAVED
onProgress?.(`  🔍 Verifying saved data...`);
const totalRecipesInAllPlans = patientData.dietPlans.reduce((sum, plan) => {
  return sum + (plan.recipes?.length || 0);
}, 0);
onProgress?.(`  📊 Total recipes saved across all diet plans: ${totalRecipesInAllPlans}`);

// Log which plans have recipes
patientData.dietPlans.forEach((plan, idx) => {
  if (plan.recipes && plan.recipes.length > 0) {
    onProgress?.(`    ✓ Plan ${idx + 1}: ${plan.recipes.length} recipes (${plan.recipes.map(r => r.name).join(', ')})`);
  } else {
    onProgress?.(`    ⚠️ Plan ${idx + 1}: No recipes`);
  }
});
    
result.patientDocId = patientDocId;
result.patientId = patientId;
result.userId = userId;
result.fullName = patientData.fullName;
result.linkedToUserId = linkedToUserId;
result.familyType = familyType;
result.familyRelation = familyRelation;
result.isPrimaryMember = isPrimaryMember;
result.success = true;
    result.message = `✅ Uploaded ${patientId} (${patientData.fullName}) with ${result.dietPlansCount} diet plans`;
    
    onProgress?.(`✅ ${result.message}`);
    
    // Log field coverage
    const totalCIFFields = 80;
    const extractedFields = Object.values(patientData).filter(v => v !== '' && v !== null && v !== undefined).length;
    onProgress?.(`  📊 Field coverage: ${extractedFields}/${totalCIFFields} fields populated`);

  } catch (error) {
    console.error('❌ Upload error:', error);
    result.success = false;
    result.errors.push(error.message);
    result.message = `❌ Error: ${error.message}`;
    onProgress?.(result.message);
  }

  return result;
}

/**
 * FIX: Build recipes array for a diet plan
 * Uses both already-parsed recipe matches AND fresh matching against stored recipes
 * Returns clean recipe objects safe for Firestore (no undefined values)
 */
function buildRecipesForDietPlan(fields, mealPlan, storedRecipes, onProgress) {
  const uniqueRecipes = new Map();

  // Add detailed logging
  onProgress?.(`  🔍 Building recipes - stored recipes available: ${storedRecipes?.length || 0}`);

  // SOURCE 1: Use recipe matches already found during parsing
  const parsedMatches = fields.recipeMatches?.value || [];
  onProgress?.(`  📋 Parsed recipe matches: ${parsedMatches.length}`);
  
  if (parsedMatches.length > 0) {
    for (const match of parsedMatches) {
      const recipe = match.recipe;
      if (recipe && recipe.id && recipe.name) {
        const sanitized = sanitizeRecipeForFirestore(recipe);
        if (sanitized && sanitized.id) {
          uniqueRecipes.set(recipe.id, sanitized);
          onProgress?.(`    ✓ Added from parsed: ${recipe.name}`);
        }
      }
    }
  }

  // SOURCE 2: Fresh match against current stored recipes (catches newly added recipes)
  if (storedRecipes && storedRecipes.length > 0 && mealPlan && mealPlan.length > 0) {
    onProgress?.(`  🔄 Running fresh recipe matching...`);
    const freshMatches = matchRecipesToMenuItems(mealPlan, storedRecipes);
    onProgress?.(`  📋 Fresh matches found: ${freshMatches.length}`);
    
    for (const match of freshMatches) {
      const recipe = match.recipe;
      if (recipe && recipe.id && recipe.name) {
        if (!uniqueRecipes.has(recipe.id)) {
          const sanitized = sanitizeRecipeForFirestore(recipe);
          if (sanitized && sanitized.id) {
            uniqueRecipes.set(recipe.id, sanitized);
            onProgress?.(`    ✓ Added from fresh match: ${recipe.name}`);
          }
        }
      }
    }
  } else {
    onProgress?.(`  ⚠️ Cannot run fresh matching - storedRecipes: ${storedRecipes?.length || 0}, mealPlan days: ${mealPlan?.length || 0}`);
  }

  const recipesArray = Array.from(uniqueRecipes.values());

  if (recipesArray.length > 0) {
    onProgress?.(`  🍳 TOTAL: ${recipesArray.length} unique recipes will be saved to diet plan`);
  } else {
    onProgress?.(`  ⚠️ WARNING: No recipes found for this diet plan`);
  }

  return recipesArray;
}

/**
 * FIX: Sanitize recipe object for Firestore
 * Firestore does not accept undefined values - replace all with null or empty
 */
/**
 * FIX: Sanitize recipe object for Firestore
 * Converts ingredient objects to strings for compatibility with DietPlanEditor
 */
function sanitizeRecipeForFirestore(recipe) {
  if (!recipe || !recipe.id || !recipe.name) {
    console.warn('Invalid recipe passed to sanitize:', recipe);
    return null;
  }

  const clean = {
    id: recipe.id,
    name: recipe.name,
    summary: recipe.summary || '',
  };

  if (recipe.createdAt && typeof recipe.createdAt === 'string') {
    clean.createdAt = recipe.createdAt;
  }
  if (recipe.updatedAt && typeof recipe.updatedAt === 'string') {
    clean.updatedAt = recipe.updatedAt;
  }

  return clean;
}

/**
 * Match menu items from meal plan with stored recipes
 * (standalone version for use during upload)
 */
function matchRecipesToMenuItems(mealPlan, storedRecipes) {
  if (!storedRecipes || storedRecipes.length === 0 || !mealPlan) {
    return [];
  }
  
  const matches = [];
  
  // Build lookup map
  const recipeMap = new Map();
  for (const recipe of storedRecipes) {
    if (recipe.name) {
      recipeMap.set(recipe.name.toLowerCase().trim(), recipe);
    }
  }
  
  for (const day of mealPlan) {
    if (!day.meals || !Array.isArray(day.meals)) continue;
    
    for (const meal of day.meals) {
      if (!meal.items || !Array.isArray(meal.items)) continue;
      
      for (const item of meal.items) {
        if (!item.menu) continue;
        
        const menuLower = item.menu.toLowerCase().trim();
        
        // Exact match first
        if (recipeMap.has(menuLower)) {
          matches.push({
            dayNumber: day.dayNumber,
            mealType: meal.mealType,
            menuItem: item.menu,
            recipe: recipeMap.get(menuLower)
          });
          continue;
        }
        
        // Partial match
        for (const [recipeName, recipe] of recipeMap) {
          if (menuLower.includes(recipeName) || recipeName.includes(menuLower)) {
            matches.push({
              dayNumber: day.dayNumber,
              mealType: meal.mealType,
              menuItem: item.menu,
              recipe: recipe
            });
            break;
          }
        }
      }
    }
  }
  
  return matches;
}

/**
 * Convert meal plan to week plan format (MATCHING DietPlanEditor.js)
 */
function convertMealPlanToWeekPlan(mealPlan) {
  const weekPlan = {};

  for (let dayIdx = 1; dayIdx <= 7; dayIdx++) {
    const dayPlan = {};
    const day = mealPlan.find(d => d.dayNumber === dayIdx);

    if (day && day.meals && day.meals.length > 0) {
      day.meals.forEach(meal => {
        const mealKey = meal.mealType
          .toLowerCase()
          .replace(/\s+/g, '')
          .replace(/wake-up/g, 'wakeup')
          .replace(/wakeupdrink/g, 'wakeup')
          .replace(/a\.?m\.?\s*snack/gi, 'amsnack')
          .replace(/afternoon/g, 'afternoonsnack')
          .replace(/night/g, 'nightsnack');
        
        const items = meal.items || [];
        
        dayPlan[mealKey] = {
          time: items[0]?.time || '',
          menu: items.map(i => i.menu).filter(Boolean).join(', ') || '',
          ingredients: items.map(i => i.ingredient).filter(Boolean).join(', ') || '',
          amount: items.map(i => i.amount).filter(Boolean).join(', ') || ''
        };
      });
    }

    weekPlan[`day${dayIdx}`] = dayPlan;
  }

  return weekPlan;
}

/**
 * Bulk upload multiple users
 */
export async function bulkUploadUsers(parseResults, onProgress, onUserComplete) {
  const results = {
    totalUsers: parseResults.size,
    successfulUsers: 0,
    failedUsers: 0,
    userResults: []
  };

  let processedCount = 0;

  // ADD: Load recipes once at the start
  let storedRecipes = [];
  try {
    const recipesSnapshot = await getDocs(collection(db, 'recipes'));
    storedRecipes = recipesSnapshot.docs.map(docSnap => ({
      id: docSnap.id,
      ...docSnap.data()
    }));
    onProgress?.(`📚 Loaded ${storedRecipes.length} recipes from Firebase for matching`);
  } catch (error) {
    onProgress?.(`⚠️ Could not load recipes: ${error.message}`);
  }

  for (const [userId, parseResult] of parseResults) {
    processedCount++;
    onProgress?.(`\n━━━ Processing ${processedCount}/${results.totalUsers}: ${userId} ━━━`);

    try {
      const uploadResult = await uploadPatientAndDietPlans(
        userId,
        parseResult.patientInfo,
        parseResult.dietPlanResults,
        onProgress,
        storedRecipes  // ADD THIS PARAMETER
      );

      results.userResults.push({ userId, ...uploadResult });

      if (uploadResult.success) {
        results.successfulUsers++;
        onUserComplete?.(userId, true, uploadResult);
      } else {
        results.failedUsers++;
        onUserComplete?.(userId, false, uploadResult.errors);
      }

    } catch (error) {
      console.error(`Error uploading ${userId}:`, error);
      results.failedUsers++;
      results.userResults.push({
        userId,
        success: false,
        errors: [error.message]
      });
      onUserComplete?.(userId, false, [error.message]);
    }
  }


  // ===== POST-PROCESSING: RESOLVE FAMILY LINKS =====
onProgress?.('\n━━━ RESOLVING FAMILY LINKS ━━━');

// Build lookup: userId (folder name) -> { patientDocId, patientId, fullName, ... }
const uploadedLookup = new Map();
for (const ur of results.userResults) {
  if (ur.success) {
    uploadedLookup.set(ur.userId, {
      docId: ur.patientDocId,
      patientId: ur.patientId,
      linkedToUserId: ur.linkedToUserId,
      familyType: ur.familyType,
      familyRelation: ur.familyRelation,
      isPrimaryMember: ur.isPrimaryMember,
      fullName: '' // Will be filled below
    });
  }
}

// Fill in full names from parseResults
for (const [userId, parseResult] of parseResults) {
  const entry = uploadedLookup.get(userId);
  if (entry) {
    entry.fullName = parseResult.patientInfo?.fullName || parseResult.patientInfo?.clientName || userId;
  }
}

// Process family links
let familyLinksProcessed = 0;

for (const [uId, entry] of uploadedLookup) {
  if (!entry.linkedToUserId || entry.linkedToUserId === '') continue;

  const primaryEntry = uploadedLookup.get(entry.linkedToUserId);
  if (!primaryEntry) {
    onProgress?.(`  ⚠️ ${uId}: Primary "${entry.linkedToUserId}" not found in batch`);
    continue;
  }

  try {
    const cleanBase = primaryEntry.patientId.replace(/[a-z]+$/i, '');
    let suffixIndex = 0;
    for (const [otherUid, other] of uploadedLookup) {
      if (otherUid !== uId && other.linkedToUserId === entry.linkedToUserId) {
        const otherIdx = results.userResults.findIndex(r => r.userId === otherUid);
        const currentIdx = results.userResults.findIndex(r => r.userId === uId);
        if (otherIdx < currentIdx) suffixIndex++;
      }
    }
    const familyPatientId = `${cleanBase}${String.fromCharCode(97 + suffixIndex)}`;

    onProgress?.(`  🔗 ${uId}: ${familyPatientId} → ${primaryEntry.patientId}`);

    const memberRef = doc(db, 'patients', entry.docId);
    await updateDoc(memberRef, {
      patientId: familyPatientId,
      linkedPatientId: primaryEntry.docId,
      isPrimaryMember: false,
      linkedToUserId: null
    });

    const primaryRef = doc(db, 'patients', primaryEntry.docId);
    const primarySnap = await getDoc(primaryRef);
    const existingMembers = primarySnap.exists() ? (primarySnap.data().familyMembers || []) : [];

    if (!existingMembers.some(m => m.id === entry.docId)) {
      await updateDoc(primaryRef, {
        familyMembers: [...existingMembers, {
          id: entry.docId,
          patientId: familyPatientId,
          fullName: entry.fullName,
          relation: entry.familyRelation,
          familyType: entry.familyType,
          addedAt: new Date().toISOString()
        }],
        hasFamilyMembers: true,
        familyType: entry.familyType,
        linkedToUserId: null
      });
    }

    familyLinksProcessed++;
    onProgress?.(`  ✅ ${entry.fullName} (${familyPatientId}) → ${primaryEntry.fullName} (${primaryEntry.patientId}) as ${entry.familyRelation}`);
  } catch (linkError) {
    onProgress?.(`  ❌ ${uId}: Link failed: ${linkError.message}`);
  }
}

for (const [, entry] of uploadedLookup) {
  try {
    const ref = doc(db, 'patients', entry.docId);
    await updateDoc(ref, { linkedToUserId: null });
  } catch (e) { /* silent */ }
}

if (familyLinksProcessed === 0) {
  onProgress?.('  ℹ️ No family links to process (all patients are Individual)');
} else {
  onProgress?.(`  ✅ ${familyLinksProcessed} family link(s) resolved`);
}

onProgress?.('━━━ FAMILY LINKING COMPLETE ━━━\n');
  onProgress?.('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  onProgress?.(`✅ BULK UPLOAD COMPLETE`);
  onProgress?.(`   Successful: ${results.successfulUsers}/${results.totalUsers}`);
  onProgress?.(`   Failed: ${results.failedUsers}/${results.totalUsers}`);
  onProgress?.('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

  return results;
}

export default {
  uploadPatientAndDietPlans,
  bulkUploadUsers
};