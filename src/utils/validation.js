/**
 * Validation Utilities for Diet Plan Bulk Upload - FIXED VERSION
 * 
 * UPDATED: Comprehensive validation with detailed tracking
 * - CIF file contains client personal information
 * - Diet plan files contain meal plans and dates
 * - Tracks ALL files including unclassified ones
 * - Properly reports OTHER files (prescriptions, notes, etc.)
 */

/**
 * Validate a single user folder
 * Requires diet plan files and optionally CIF file
 */
export function validateUserFolder(folderName, files) {
  const result = {
    valid: false,
    errors: [],
    warnings: [],
    dietPlans: [],
    cifFile: null,
    otherFiles: [],  // ADD THIS: Track unclassified files
    validationDetails: {
      totalFiles: files.length,
      docxFiles: 0,
      tempFiles: 0,
      otherFiles: 0,
      cifFound: false,
      cifFileName: '',
      dietPlanCount: 0,
      dietPlanFiles: [],
      otherNamedFiles: [],  // ADD THIS: Store other file names
      invalidFiles: [],
      fileNameIssues: [],
      structureIssues: []
    }
  };
  
  // Validate folder name
  if (!folderName || folderName.trim() === '') {
    result.errors.push('Folder name is empty or invalid');
    return result;
  }
  
  // Check for special characters in folder name
  if (/[^a-zA-Z0-9_-]/.test(folderName)) {
    result.warnings.push('Folder name contains special characters');
    result.validationDetails.structureIssues.push('Special characters in folder name');
  }
  
  // Validate files exist
  if (files.length === 0) {
    result.errors.push('No files found in folder');
    return result;
  }
  
  // Categorize all files
  files.forEach(file => {
    const fileName = file.name.toLowerCase();
    
    // Check for temp files
    if (fileName.startsWith('~$')) {
      result.validationDetails.tempFiles++;
      return;
    }
    
    // Check for DOCX files
    if (fileName.endsWith('.docx')) {
      result.validationDetails.docxFiles++;
    } else {
      result.validationDetails.otherFiles++;
      result.validationDetails.invalidFiles.push(file.name);
      result.warnings.push(`Non-DOCX file found: ${file.name}`);
    }
  });
  
  // Filter for DOCX files only (exclude temp files)
  const docxFiles = files.filter(f => 
    f.name.toLowerCase().endsWith('.docx') && 
    !f.name.startsWith('~$')
  );
  
  if (docxFiles.length === 0) {
    result.errors.push('No valid DOCX files found in folder');
    return result;
  }
  
  // ===== FIND CIF FILE =====
  const cifFile = docxFiles.find(f => {
    const nameLower = f.name.toLowerCase();
    return nameLower.includes('cif') ||
           nameLower === 'cif.docx' ||
           nameLower.includes('client information') ||
           nameLower.includes('client_information') ||
           nameLower.includes('personal info') ||
           nameLower.includes('personal_info');
  });
  
  if (cifFile) {
    result.cifFile = cifFile;
    result.validationDetails.cifFound = true;
    result.validationDetails.cifFileName = cifFile.name;
  } else {
    result.warnings.push('No CIF file found - personal info will be limited');
    result.validationDetails.structureIssues.push('Missing CIF file');
  }
  
  // ===== SEPARATE FILES INTO CATEGORIES =====
  // Start with all non-CIF DOCX files
  const nonCifFiles = docxFiles.filter(f => f !== cifFile);
  
  // Category 1: Files with "diet" keyword
  const dietKeywordFiles = nonCifFiles.filter(f => 
    f.name.toLowerCase().includes('diet')
  );
  
  // Category 2: Files with numbers but no "diet" keyword (like "file1.docx", "meal2.docx")
  const numberedNonDietFiles = nonCifFiles.filter(f => {
    const nameLower = f.name.toLowerCase();
    return !nameLower.includes('diet') &&
           /\d+/.test(f.name) &&  // Has number
           !nameLower.includes('prescription') &&
           !nameLower.includes('note') &&
           !nameLower.includes('summary');
  });
  
  // Category 3: Everything else (prescriptions, notes, summaries, etc.)
  const unclassifiedFiles = nonCifFiles.filter(f => {
    const nameLower = f.name.toLowerCase();
    return !dietKeywordFiles.includes(f) &&
           !numberedNonDietFiles.includes(f);
  });
  
  // ===== DETERMINE DIET PLAN FILES =====
  let dietPlanFiles = [];
  
  if (dietKeywordFiles.length > 0) {
    // Strategy 1: Files with "diet" keyword
    dietPlanFiles = dietKeywordFiles;
  } else if (numberedNonDietFiles.length > 0) {
    // Strategy 2: Numbered files without "diet"
    dietPlanFiles = numberedNonDietFiles;
    const fileNames = numberedNonDietFiles.map(f => f.name).join(', ');
    result.warnings.push(`No files with "diet" keyword - using numbered files as diet plans: ${fileNames}`);
    result.validationDetails.structureIssues.push('Diet plan files do not contain "diet" keyword');
  } else if (unclassifiedFiles.length > 0) {
    // Strategy 3: Use unclassified files as diet plans (last resort)
    dietPlanFiles = unclassifiedFiles;
    const fileNames = unclassifiedFiles.map(f => f.name).join(', ');
    result.warnings.push(`Using unclassified files as diet plans: ${fileNames}`);
    result.validationDetails.structureIssues.push('Diet plans do not follow naming convention');
  } else {
    result.errors.push('No diet plan files found (only CIF file present)');
    return result;
  }
  
  // ===== TRACK OTHER FILES (NOT USED AS DIET PLANS) =====
  result.otherFiles = unclassifiedFiles.filter(f => !dietPlanFiles.includes(f));
  result.validationDetails.otherNamedFiles = result.otherFiles.map(f => f.name);
  
  // Warn about other files found
  if (result.otherFiles.length > 0) {
    const otherFileNames = result.otherFiles.map(f => f.name).join(', ');
    result.warnings.push(`⚠️ Other files found (not used as diet plans): ${otherFileNames}`);
    result.validationDetails.structureIssues.push(`Other files: ${otherFileNames}`);
  }
  
  // Validate diet plan file names
  dietPlanFiles.forEach(file => {
    const fileName = file.name;
    
    // Check for sequential numbering (diet 1, diet 2, etc.)
    const numberMatch = fileName.match(/\d+/);
    if (!numberMatch) {
      result.validationDetails.fileNameIssues.push(`${fileName} - No sequential number found`);
      result.warnings.push(`File missing sequence number: ${fileName}`);
    }
    
    // Check for proper naming convention
    if (!fileName.toLowerCase().match(/diet\s*\d+/i) && fileName.toLowerCase().includes('diet')) {
      result.validationDetails.fileNameIssues.push(`${fileName} - Non-standard naming`);
    }
  });
  
  // Validate we have at least 1 diet plan
  if (dietPlanFiles.length === 0) {
    result.errors.push('At least 1 diet plan file is required');
    return result;
  }
  
  // Check for too many diet plans
  if (dietPlanFiles.length > 50) {
    result.warnings.push(`Found ${dietPlanFiles.length} diet plans, only first 50 will be processed`);
    result.validationDetails.structureIssues.push('Excessive diet plan files (>50)');
    dietPlanFiles = dietPlanFiles.slice(0, 50);
  }
  
  // Sort diet plans by number
  dietPlanFiles.sort((a, b) => {
    const numA = parseInt(a.name.match(/\d+/)?.[0] || '0');
    const numB = parseInt(b.name.match(/\d+/)?.[0] || '0');
    return numA - numB;
  });
  
  // Check for gaps in numbering
  const numbers = dietPlanFiles.map(f => parseInt(f.name.match(/\d+/)?.[0] || '0')).filter(n => n > 0);
  if (numbers.length > 1) {
    const min = Math.min(...numbers);
    const max = Math.max(...numbers);
    const expectedCount = max - min + 1;
    
    if (numbers.length < expectedCount) {
      const missingNums = [];
      for (let i = min; i <= max; i++) {
        if (!numbers.includes(i)) missingNums.push(i);
      }
      result.warnings.push(`Gap in diet plan numbering: missing ${missingNums.join(', ')}`);
      result.validationDetails.structureIssues.push(`Missing diet plans: ${missingNums.join(', ')}`);
    }
  }
  
  // Populate result
  result.dietPlans = dietPlanFiles;
  result.validationDetails.dietPlanCount = dietPlanFiles.length;
  result.validationDetails.dietPlanFiles = dietPlanFiles.map(f => f.name);
  
  // Final validation
  result.valid = result.errors.length === 0;
  
  return result;
}

/**
 * Validate entire bulk upload folder structure
 * EXTRACTS ETHNICITY from folder structure
 */
export function validateBulkUpload(files) {
  const result = {
    rootFolder: '',
    totalFiles: files.length,
    users: new Map(),
    validUsers: 0,
    invalidUsers: 0,
    globalErrors: [],
    globalWarnings: [],
    globalStats: {
      totalDocxFiles: 0,
      totalTempFiles: 0,
      totalOtherFiles: 0,
      totalCifFiles: 0,
      totalDietPlans: 0,
      totalOtherNamedFiles: 0,  // ADD THIS
      ethnicityFolders: new Set(),
      missingEthnicity: 0,
      totalErrors: 0,
      totalWarnings: 0
    }
  };
  
  if (files.length === 0) {
    result.globalErrors.push('No files selected');
    return result;
  }
  
  // Group files by user folder AND extract ethnicity
  const userFiles = new Map();
  
  for (const file of files) {
    const pathParts = file.webkitRelativePath.split('/');
    
    // Set root folder from first file
    if (!result.rootFolder && pathParts.length > 0) {
      result.rootFolder = pathParts[0];
    }
    
    // Count file types globally
    if (file.name.toLowerCase().endsWith('.docx')) {
      if (file.name.startsWith('~$')) {
        result.globalStats.totalTempFiles++;
      } else {
        result.globalStats.totalDocxFiles++;
      }
    } else {
      result.globalStats.totalOtherFiles++;
    }
    
    let ethnicity = '';
    let userFolder = '';
    
    // EXPECTED STRUCTURE: root/ethnicity/user/file.docx
    if (pathParts.length >= 4) {
      ethnicity = pathParts[1];
      userFolder = pathParts[2];
      result.globalStats.ethnicityFolders.add(ethnicity);
      
      const userKey = userFolder;
      
      if (!userFiles.has(userKey)) {
        userFiles.set(userKey, {
          files: [],
          ethnicity: ethnicity
        });
      }
      userFiles.get(userKey).files.push(file);
    } 
    // FALLBACK: Old structure without ethnicity folder
    else if (pathParts.length === 3) {
      userFolder = pathParts[1];
      ethnicity = '';
      result.globalStats.missingEthnicity++;
      
      const userKey = userFolder;
      
      if (!userFiles.has(userKey)) {
        userFiles.set(userKey, {
          files: [],
          ethnicity: ''
        });
      }
      userFiles.get(userKey).files.push(file);
    }
  }
  
  // Validate structure
  if (userFiles.size === 0) {
    result.globalErrors.push('No user folders found. Expected: root/ethnicity/username/files.docx OR root/username/files.docx');
    return result;
  }
  
  // Check if ethnicity folders are used
  if (result.globalStats.ethnicityFolders.size === 0 && result.globalStats.missingEthnicity === 0) {
    result.globalWarnings.push('Unable to detect folder structure');
  } else if (result.globalStats.ethnicityFolders.size > 0) {
    const ethnicityList = Array.from(result.globalStats.ethnicityFolders).join(', ');
    result.globalWarnings.push(`Found ${result.globalStats.ethnicityFolders.size} ethnicity folder(s): ${ethnicityList}`);
  }
  
  if (result.globalStats.missingEthnicity > 0) {
    result.globalWarnings.push(`${result.globalStats.missingEthnicity} user(s) without ethnicity folder`);
  }
  
  // Validate each user folder
  for (const [userFolder, userData] of userFiles) {
    const validation = validateUserFolder(userFolder, userData.files);
    
    // Accumulate global stats
    if (validation.cifFile) result.globalStats.totalCifFiles++;
    result.globalStats.totalDietPlans += validation.dietPlans.length;
    result.globalStats.totalOtherNamedFiles += validation.otherFiles.length;  // ADD THIS
    result.globalStats.totalErrors += validation.errors.length;
    result.globalStats.totalWarnings += validation.warnings.length;
    
    result.users.set(userFolder, {
      files: userData.files,
      folderName: userFolder,
      ethnicity: userData.ethnicity,
      dietPlans: validation.dietPlans,
      otherFiles: validation.otherFiles,  // ADD THIS
      cifFile: validation.cifFile,
      validation: validation
    });
    
    if (validation.valid) {
      result.validUsers++;
    } else {
      result.invalidUsers++;
    }
  }
  
  return result;
}

/**
 * Generate a unique patient ID
 */
export function generatePatientId() {
  const timestamp = Date.now().toString().slice(-8);
  return `PD${timestamp}`;
}

/**
 * Extract user ID from folder name
 */
export function extractUserId(folderName) {
  return folderName
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

export default {
  validateUserFolder,
  validateBulkUpload,
  generatePatientId,
  extractUserId
};