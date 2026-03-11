/**
 * Diet Plan Parser v6 - WITH CIF EXTRACTION
 * 
 * KEY UPDATES:
 * - Added CIF (Client Information Form) parsing for personal info
 * - Personal info now extracted from CIF.docx file
 * - Diet plan dates still extracted from diet plan files
 * 
 * CIF Fields Extracted:
 * - Client Information: Name, DOB, Phone, Email, Gender, Height, Weight, Address
 * - Health Concerns & History
 * - Lifestyle: Activity, Sleep, Diet Restrictions, Water Intake
 * - Medical: Medications, Supplements, Allergies, Family History
 * - For Women: Menstrual info, PMS, Menopause
 * - Expectations & Goals
 */

import mammoth from 'mammoth';

// ===== EXTRACTION RESULT CLASS =====
class ExtractionResult {
  constructor() {
    this.fields = {};
    this.logs = [];
    this.warnings = [];
    this.errors = [];
    this.stats = { totalFields: 0, extractedFields: 0, emptyFields: 0 };
    this.rawText = '';
    this.rawHtml = '';
  }

  addField(name, value, source = null, confidence = 100) {
    this.stats.totalFields++;
    const hasValue = value !== null && value !== undefined && value !== '' && 
                    (Array.isArray(value) ? value.length > 0 : 
                     typeof value === 'object' ? Object.keys(value).length > 0 : true);
    if (hasValue) this.stats.extractedFields++;
    else this.stats.emptyFields++;
    this.fields[name] = { value, extracted: hasValue, source, confidence: hasValue ? confidence : 0 };
    return value;
  }

  addLog(message, type = 'info') {
    this.logs.push({
      timestamp: new Date().toLocaleTimeString('en-US', { hour12: false }),
      type,
      message
    });
  }

  addWarning(message) { this.warnings.push(message); this.addLog(`⚠️ ${message}`, 'warning'); }
  addError(message) { this.errors.push(message); this.addLog(`❌ ${message}`, 'error'); }
  getCompleteness() { return this.stats.totalFields === 0 ? 0 : Math.round((this.stats.extractedFields / this.stats.totalFields) * 100); }
  
  toJSON() {
    const data = {};
    for (const [key, field] of Object.entries(this.fields)) data[key] = field.value;
    return data;
  }
}

/**
 * Read DOCX file and extract BOTH text AND HTML
 */
export async function readDocxFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const arrayBuffer = event.target.result;
        const textResult = await mammoth.extractRawText({ arrayBuffer });
        const htmlResult = await mammoth.convertToHtml({ arrayBuffer });
        
        resolve({ 
          text: textResult.value, 
          html: htmlResult.value,
          messages: [...textResult.messages, ...htmlResult.messages]
        });
      } catch (error) {
        reject(new Error(`Failed to read DOCX: ${error.message}`));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsArrayBuffer(file);
  });
}

/**
 * Helper: Clean extracted value - remove underscores and clean up
 */
function cleanValue(value) {
  if (!value) return '';
  return value
    .replace(/_+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Helper: Check if value is just a label/question (not actual data)
 */
function isJustLabel(value) {
  if (!value) return true;
  
  const labelPatterns = [
    /^\s*\(.*\)\s*$/,                    // Just parentheses content
    /^\s*\(.*\)[\s:]*$/,                 // Parentheses with colon
    /^\s*[.,:;]\s*$/,                    // Just punctuation
    /^\s*$/,                              // Empty
    /^please\s/i,                         // Starts with "please"
    /^list\s/i,                           // Starts with "list"
    /\?$/,                                // Ends with question mark
    /^Y\/N/i,                             // Y/N pattern
    /^\(and\s/i,                          // Starts with "(and"
    /^\(food\s/i,                         // Starts with "(food"
    /^if\syes/i,                          // Starts with "if yes"
  ];
  
  for (const pattern of labelPatterns) {
    if (pattern.test(value)) return true;
  }
  
  return false;
}

/**
 * Helper: Extract value after a field, skipping to next line if needed
 */
function extractFieldValue(text, fieldPattern, stopPatterns = []) {
  const regex = new RegExp(fieldPattern + '[:\\s_]*([^\\n]*)', 'i');
  const match = text.match(regex);
  
  if (!match) return '';
  
  let value = cleanValue(match[1]);
  
  // If value looks like a label, try to get the next line
  if (isJustLabel(value)) {
    // Find position after the match and get next line
    const matchIndex = text.indexOf(match[0]);
    const afterMatch = text.substring(matchIndex + match[0].length);
    const nextLineMatch = afterMatch.match(/^\s*\n\s*([^\n]+)/);
    
    if (nextLineMatch) {
      const nextLine = cleanValue(nextLineMatch[1]);
      // Make sure next line isn't a new field or label
      if (!isJustLabel(nextLine) && !nextLine.match(/^[A-Z]{2,}/)) {
        value = nextLine;
      }
    }
  }
  
  // Check for stop patterns
  for (const stopPattern of stopPatterns) {
    const stopIndex = value.search(stopPattern);
    if (stopIndex > 0) {
      value = value.substring(0, stopIndex).trim();
    }
  }
  
  return isJustLabel(value) ? '' : value;
}



/**
 * Parse HTML table into rows and columns
 */
function parseHtmlTable(tableHtml) {
  const rows = [];
  const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let trMatch;
  
  while ((trMatch = trRegex.exec(tableHtml)) !== null) {
    const rowHtml = trMatch[1];
    const cells = [];
    const cellRegex = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
    let cellMatch;
    
    while ((cellMatch = cellRegex.exec(rowHtml)) !== null) {
      let cellContent = cellMatch[1];
      cellContent = cellContent.replace(/<\/p>/gi, ', ');
      cellContent = cellContent.replace(/<br\s*\/?>/gi, ', ');
      cellContent = cellContent.replace(/<[^>]+>/g, '');
      cellContent = cellContent
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"');
      cellContent = cellContent
        .replace(/,\s*,/g, ',')
        .replace(/\s+/g, ' ')
        .replace(/^\s*,\s*/g, '')
        .replace(/\s*,\s*$/g, '')
        .trim();
      
      cells.push(cellContent);
    }
    
    if (cells.length > 0) {
      rows.push(cells);
    }
  }
  
  return rows;
}

/**
 * Extract all tables from HTML
 */
function extractTablesFromHtml(html) {
  const tables = [];
  const tableRegex = /<table[^>]*>([\s\S]*?)<\/table>/gi;
  let match;
  
  while ((match = tableRegex.exec(html)) !== null) {
    const tableHtml = match[1];
    const rows = parseHtmlTable(tableHtml);
    if (rows.length > 0) {
      tables.push(rows);
    }
  }
  
  return tables;
}

/**
 * Parse CIF (Client Information Form) document - COMPLETE v10
 * EXTRACTS ALL FIELDS FROM CIF DOCUMENT
 */
export async function parseCIF(file) {
  const result = new ExtractionResult();
  
  result.addLog('════════════════════════════════════════════════════════════', 'info');
  result.addLog(`📋 PARSING CIF: ${file.name}`, 'info');
  result.addLog('════════════════════════════════════════════════════════════', 'info');
  
  try {
    const { text, html } = await readDocxFile(file);
    result.rawText = text;
    result.rawHtml = html;
    result.addLog(`Document: ${text.length} chars`, 'success');
    
    // =========================================================================
    // SECTION 1: CLIENT INFORMATION
    // =========================================================================
    result.addLog('▶ SECTION 1: CLIENT INFORMATION', 'info');
    
    // FULL NAME
    let fullName = '';
    const fullNameMatch = text.match(/FULL\s*NAME[:\s_]+([a-zA-Z][a-zA-Z\s]*?)(?=\s*DATE\s*OF\s*BIRTH|\s*\n|\s{2,}|___|$)/i);
    if (fullNameMatch) {
      fullName = cleanValue(fullNameMatch[1]);
    }
    result.addField('fullName', fullName, 'FULL NAME', fullName ? 95 : 0);
    if (fullName) result.addLog(`  ✓ fullName: "${fullName}"`, 'success');
    
    // DATE OF BIRTH - FIX: Allow spaces within date
    let dateOfBirth = '';
    const dobMatch = text.match(/DATE\s*OF\s*BIRTH[:\s_]+(\d{1,2}\s*\/\s*\d{1,2}\s*\/\s*\d{2,4})/i);
    if (dobMatch) {
      dateOfBirth = dobMatch[1].replace(/\s+/g, ''); // Remove internal spaces
    }
    result.addField('dateOfBirth', dateOfBirth, 'DATE OF BIRTH', dateOfBirth ? 95 : 0);
    if (dateOfBirth) result.addLog(`  ✓ dateOfBirth: "${dateOfBirth}"`, 'success');
    
    // PHONE
    let phone = '';
    const phoneMatch = text.match(/\bPHONE[:\s_]+(\d{7,15})/i);
    if (phoneMatch) phone = phoneMatch[1];
    result.addField('phone', phone, 'PHONE', phone ? 95 : 0);
    if (phone) result.addLog(`  ✓ phone: "${phone}"`, 'success');
    
    // ALTERNATE PHONE
    let alternatePhone = '';
    const altPhoneMatch = text.match(/ALTERNATE\s*PHONE[:\s_]+(\d{7,15})/i);
    if (altPhoneMatch) alternatePhone = altPhoneMatch[1];
    result.addField('alternatePhone', alternatePhone, 'ALTERNATE PHONE', alternatePhone ? 90 : 0);
    if (alternatePhone) result.addLog(`  ✓ alternatePhone: "${alternatePhone}"`, 'success');
    
    // EMAIL
    let email = '';
    const emailSection = text.match(/EMAIL[:\s_]+([^\n]+)/i);
    if (emailSection) {
      const emailMatch = emailSection[1].match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/i);
      if (emailMatch) {
        const foundEmail = emailMatch[1].toLowerCase();
        if (!foundEmail.includes('prodiet') && !foundEmail.includes('shailja')) {
          email = foundEmail;
        }
      }
    }
    result.addField('email', email, 'EMAIL', email ? 95 : 0);
    if (email) result.addLog(`  ✓ email: "${email}"`, 'success');
    
    // GENDER - FIX: Reject field labels like HEIGHT, WEIGHT when gender is blank
    let gender = '';
    const genderMatch = text.match(/Gender[:\s_]+([a-zA-Z]+)/i);
    if (genderMatch) {
      const g = genderMatch[1].toLowerCase();
      // Reject if captured a field label instead of actual gender value
      const fieldLabels = ['height', 'weight', 'phone', 'email', 'address', 'date', 'name', 'alternate'];
      if (fieldLabels.includes(g)) {
        gender = ''; // Not a real gender value
      } else {
        gender = (g === 'male' || g === 'm') ? 'Male' : (g === 'female' || g === 'f') ? 'Female' : genderMatch[1];
      }
    }
    result.addField('gender', gender, 'Gender', gender ? 95 : 0);
    if (gender) result.addLog(`  ✓ gender: "${gender}"`, 'success');
    
    // HEIGHT
    let height = '';
    const heightMatch = text.match(/HEIGHT[:\s_]+([\d.]+)/i);
    if (heightMatch) height = heightMatch[1];
    result.addField('height', height, 'HEIGHT', height ? 95 : 0);
    result.addField('heightUnit', 'ft', 'Default', 80);
    if (height) result.addLog(`  ✓ height: "${height} ft"`, 'success');
    
    // WEIGHT
    let weight = '';
    const weightMatch = text.match(/WEIGHT[:\s_]+([\d.]+)/i);
    if (weightMatch) weight = weightMatch[1];
    result.addField('weight', weight, 'WEIGHT', weight ? 95 : 0);
    if (weight) result.addLog(`  ✓ weight: "${weight} kg"`, 'success');
    
    // ADDRESS
    let address = '';
    const addressMatch = text.match(/ADDRESS[:\s_]*\n?\s*([a-zA-Z][^\n]*)/i);
    if (addressMatch) {
      address = cleanValue(addressMatch[1]);
      if (address.length < 2 || address.match(/^_+$/)) address = '';
    }
    result.addField('address', address, 'ADDRESS', address ? 90 : 0);
    if (address) result.addLog(`  ✓ address: "${address}"`, 'success');
    
    // COUNTRY
    let country = '';
    const addrLower = address.toLowerCase();
    if (addrLower.includes('usa') || addrLower === 'usa') country = 'USA';
    else if (addrLower.includes('india')) country = 'India';
    else if (addrLower.includes('germany')) country = 'Germany';
    else if (addrLower.includes('uk') || addrLower.includes('united kingdom')) country = 'UK';
    else if (addrLower.includes('canada')) country = 'Canada';
    else if (addrLower.includes('australia')) country = 'Australia';
    result.addField('country', country, 'Country', country ? 80 : 0);
    
    // REFERRAL SOURCE - FIX: Don't match "facebook" from question text like "WEB/FACEBOOK"
    result.addLog('▶ REFERRAL SOURCE', 'info');
    let referralSource = '';
    
    // Strategy: Find the HOW DID YOU HEAR question, then look for the answer on SUBSEQUENT lines
    // The question line itself contains "REFERRAL, AD, WEB/FACEBOOK, OTHER" which we must NOT match
    const referralBlock = text.match(/HOW\s*DID\s*YOU\s*HEAR\s*ABOUT\s*US[^\n]*\n([\s\S]{0,300}?)(?=\n\s*\n\s*(?:HEALTH|CLIENT|\d+\.\s)|\nHEALTH\s*CONCERNS)/i);
    if (referralBlock) {
      const answerArea = referralBlock[1];
      const answerLines = answerArea.split('\n')
        .map(l => cleanValue(l))
        .filter(l => l && l.length > 1 && !l.match(/^(HEALTH|CLIENT|Please|\d+\.)/i));
      
      if (answerLines.length > 0) {
        const firstAnswer = answerLines[0].toLowerCase().trim();
        // Check if the answer is a known referral source
        const knownSources = ['facebook', 'instagram', 'google', 'friend', 'family', 'website', 'referral', 'ad', 'web', 'other', 'youtube', 'twitter'];
        for (const src of knownSources) {
          if (firstAnswer === src || firstAnswer.includes(src)) {
            referralSource = firstAnswer;
            break;
          }
        }
        // If no known source matched but there's actual text, use it
        if (!referralSource && firstAnswer.length > 1 && !firstAnswer.match(/^[\s_]+$/)) {
          referralSource = answerLines[0];
        }
      }
    }
    result.addField('referralSource', referralSource, 'Referral Source', referralSource ? 85 : 0);
    if (referralSource) result.addLog(`  ✓ referralSource: "${referralSource}"`, 'success');
    
    // =========================================================================
    // SECTION 2: HEALTH CONCERNS
    // =========================================================================
    result.addLog('▶ SECTION 2: HEALTH CONCERNS', 'info');
    
    // Main Health Concerns
    let mainHealthConcerns = '';
    const healthMatch = text.match(/main\s*health\s*concerns[^)]*\)[:\s_]*\n?\s*([a-zA-Z][^\n]*)/i);
    if (healthMatch) {
      mainHealthConcerns = cleanValue(healthMatch[1]);
      if (mainHealthConcerns.match(/^(\d+\.|Do you|APPETITE|CONSTIPATION)/i)) mainHealthConcerns = '';
    }
    result.addField('mainHealthConcerns', mainHealthConcerns, 'Health Concerns', mainHealthConcerns ? 90 : 0);
    if (mainHealthConcerns) result.addLog(`  ✓ mainHealthConcerns: "${mainHealthConcerns}"`, 'success');
    
    // Complaints - FIX: Extract free-text answers written below the options
    const complaints = [];
    
    // Find the complaints section between "complaints about the following" and "HEALTH HISTORY"
    const complaintsSection = text.match(/complaints\s*about\s*the\s*following[\s\S]*?(?=HEALTH\s*HISTORY)/i);
    if (complaintsSection) {
      const section = complaintsSection[0];
      
      // Standard keywords on their own lines (selected by marking)
      const keywords = [
        'Acidity', 'Bloating', 'Constipation', 'Gas', 'Headaches', 
        'Low Energy', 'Nausea', 'Depression', 'Dizziness', 'Acne', 'PMS',
        'Appetite', 'Acid Reflux', 'Diarrhea', 'Oily Skin', 'Bad Breath',
        'Heart Palpitations', 'Nervousness', 'Irritability', 'Sensitive Teeth',
        'Sinus Issues', 'Eczema', 'Menstrual Discomfort', 'Food Allergies'
      ];
      
      for (const kw of keywords) {
        if (new RegExp(`\\n\\s*${kw}[,.]?\\s*(?:\\n|$)`, 'i').test(section)) {
          complaints.push(kw);
        }
      }
      
      // Also check for free-text answers written AFTER the options list
      // The options list ends after "LOW ENERGY" line
      // Any text after that (before HEALTH HISTORY) is the user's written answer
      const afterOptionsMatch = section.match(/LOW\s*ENERGY\s*\n\s*([\s\S]*?)$/i);
      if (afterOptionsMatch) {
        const freeTextArea = afterOptionsMatch[1].trim();
        const freeTextLines = freeTextArea.split('\n')
          .map(l => cleanValue(l))
          .filter(l => l && l.length > 1 && !l.match(/^(HEALTH\s*HISTORY|\d+\.|_+)$/i));
        
        for (const line of freeTextLines) {
          const lineLower = line.toLowerCase().replace(/\s+/g, ' ').trim();
          
          // Map common written complaints to standard keywords
          if ((lineLower.includes('low') && lineLower.includes('energy')) || lineLower === 'lo w energy') {
            if (!complaints.includes('Low Energy')) complaints.push('Low Energy');
          } else if (lineLower.includes('acidity')) {
            if (!complaints.includes('Acidity')) complaints.push('Acidity');
          } else if (lineLower.includes('bloating')) {
            if (!complaints.includes('Bloating')) complaints.push('Bloating');
          } else if (lineLower.includes('constipation')) {
            if (!complaints.includes('Constipation')) complaints.push('Constipation');
          } else if (lineLower.includes('headache')) {
            if (!complaints.includes('Headaches')) complaints.push('Headaches');
          } else if (lineLower.includes('depression')) {
            if (!complaints.includes('Depression')) complaints.push('Depression');
          } else if (lineLower.includes('nausea')) {
            if (!complaints.includes('Nausea')) complaints.push('Nausea');
          } else if (lineLower.includes('dizziness') || lineLower.includes('dizzy')) {
            if (!complaints.includes('Dizziness')) complaints.push('Dizziness');
          } else if (lineLower.includes('acne')) {
            if (!complaints.includes('Acne')) complaints.push('Acne');
          } else if (lineLower.includes('pms')) {
            if (!complaints.includes('PMS')) complaints.push('PMS');
          } else if (lineLower.includes('gas')) {
            if (!complaints.includes('Gas')) complaints.push('Gas');
          } else {
            // Unknown complaint - add as-is if it looks like actual content
            if (line.length > 2 && !line.match(/^[\s_]+$/)) {
              complaints.push(line);
            }
          }
        }
      }
    }
    result.addField('complaints', [...new Set(complaints)], 'Complaints', complaints.length > 0 ? 85 : 0);
    if (complaints.length > 0) result.addLog(`  ✓ complaints: ${complaints.join(', ')}`, 'success');
    
    // =========================================================================
    // SECTION 3: HEALTH HISTORY
    // =========================================================================
    result.addLog('▶ SECTION 3: HEALTH HISTORY', 'info');
    
    // Diagnosed Conditions - FIX: Better "not any" / "None" detection
    let diagnosedConditions = '';
    const diagBlock = text.match(/diagnosed\s*with\s*recently[\s\S]*?as\s*far\s*back\s*as\s*birth[.\s_]*\n?([\s\S]{0,200}?)(?=\n\s*\d+\.\s|\nList\s*all\s*of\s*your\s*current\s*medications)/i);
    if (diagBlock) {
      const lines = diagBlock[1].split('\n')
        .map(l => cleanValue(l))
        .filter(l => l && l.length > 0 && !l.match(/^[\s_]+$/) && !l.match(/^\d+\./));
      
      if (lines.length > 0) {
        const combined = lines.join(' ').trim();
        // Check for "not any", "none", "no", "nil" etc.
        if (combined.toLowerCase().match(/^(not?\s*any|none|no|nil|n\/a|na|nothing)[\s.,]*$/i)) {
          diagnosedConditions = 'None';
        } else if (combined.length > 1) {
          diagnosedConditions = combined;
        }
      }
    }
    result.addField('diagnosedConditions', diagnosedConditions, 'Diagnosed Conditions', diagnosedConditions ? 85 : 0);
    if (diagnosedConditions) result.addLog(`  ✓ diagnosedConditions: "${diagnosedConditions}"`, 'success');
    
    // Current Medications
    let currentMedications = '';
    const medsBlock = text.match(/current\s*medications[\s\S]*?(?:past\s*12\s*months)\)?[.\s_]*\n?([\s\S]{0,200}?)(?=\n\s*\d+\.\s|\nList\s*all\s*of\s*your\s*current\s*supplements)/i);
    if (medsBlock) {
      const lines = medsBlock[1].split('\n')
        .map(l => cleanValue(l))
        .filter(l => l && l.length > 1 && !l.match(/^[\s_]+$/) && !l.match(/^\d+\./));
      if (lines.length > 0) currentMedications = lines.join(', ');
    }
    result.addField('currentMedications', currentMedications, 'Medications', currentMedications ? 85 : 0);
    if (currentMedications) result.addLog(`  ✓ currentMedications: "${currentMedications}"`, 'success');
    
    // Current Supplements
    let currentSupplements = '';
    const suppBlock = text.match(/current\s*supplements[\s\S]*?(?:combination\s*products)\)?[.\s_]*\n?([\s\S]{0,200}?)(?=\n\s*\d+\.\s|\nHow\s*many\s*times)/i);
    if (suppBlock) {
      const lines = suppBlock[1].split('\n')
        .map(l => cleanValue(l))
        .filter(l => l && l.length > 1 && !l.match(/^[\s_]+$/) && !l.match(/^\d+\./));
      if (lines.length > 0) currentSupplements = lines.join(', ');
    }
    result.addField('currentSupplements', currentSupplements, 'Supplements', currentSupplements ? 85 : 0);
    if (currentSupplements) result.addLog(`  ✓ currentSupplements: "${currentSupplements}"`, 'success');
    
    // Antibiotics
    let antibioticsTaken = '';
    let antibioticsFrequency = '';
    const antiBlock = text.match(/antibiotics\s*since\s*childhood[.\s_]*\n?([\s\S]{0,200}?)(?=\n\s*\d+\.\s|\nList\s*all\s*medical)/i);
    if (antiBlock) {
      const lines = antiBlock[1].split('\n')
        .map(l => cleanValue(l))
        .filter(l => l && l.length > 0 && !l.match(/^[\s_]+$/) && !l.match(/^\d+\./));
      if (lines.length > 0) {
        antibioticsTaken = lines.join(', ');
        if (antibioticsTaken.match(/\d+|times|often|rarely|frequently/i)) {
          antibioticsFrequency = antibioticsTaken;
        }
      }
    }
    result.addField('antibioticsTaken', antibioticsTaken, 'Antibiotics', antibioticsTaken ? 80 : 0);
    result.addField('antibioticsFrequency', antibioticsFrequency, 'Antibiotics Frequency', antibioticsFrequency ? 80 : 0);
    if (antibioticsTaken) result.addLog(`  ✓ antibioticsTaken: "${antibioticsTaken}"`, 'success');
    
    // Family History
    let familyHistory = '';
const famBlock = text.match(/parents,?\s*siblings,?\s*and\s*grandparents[.\s_]*\n?([\s\S]{0,300}?)(?=\n\s*(?:\d+\.\s*)?Do\s*you\s*exercise|\n\s*8\.)/i);
    if (famBlock) {
      const lines = famBlock[1].split('\n')
        .map(l => cleanValue(l))
        .filter(l => l && l.length > 1 && !l.match(/^[\s_]+$/) && !l.match(/^\d+\./));
      if (lines.length > 0) {
        familyHistory = lines.join(', ');
      }
    }
    result.addField('familyHistory', familyHistory, 'Family History', familyHistory ? 85 : 0);
    if (familyHistory) result.addLog(`  ✓ familyHistory: "${familyHistory}"`, 'success');
    
    // Exercise
    let exercise = '';
    const exMatch = text.match(/Do\s*you\s*exercise[?\s]*Y\/N[:\s_]*([YNyn])/i);
    if (exMatch) exercise = exMatch[1].toLowerCase() === 'y' ? 'Yes' : 'No';
    result.addField('exercise', exercise, 'Exercise', exercise ? 90 : 0);
    if (exercise) result.addLog(`  ✓ exercise: "${exercise}"`, 'success');
    
    // Exercise Frequency
    let exerciseFrequency = '';
    const exFreqMatch = text.match(/how\s*many\s*days\s*per\s*week[?\s_]*(\d+)/i);
    if (exFreqMatch) exerciseFrequency = exFreqMatch[1] + ' days/week';
    result.addField('exerciseFrequency', exerciseFrequency, 'Exercise Frequency', exerciseFrequency ? 85 : 0);
    if (exerciseFrequency) result.addLog(`  ✓ exerciseFrequency: "${exerciseFrequency}"`, 'success');
    
    // =========================================================================
    // SECTION 4: LIFESTYLE
    // =========================================================================
    result.addLog('▶ SECTION 4: LIFESTYLE', 'info');
    
    // ACTIVITY LEVEL + WORK TIMING - FIX: Complete rewrite for better detection
    let activityLevel = '';
    let activityTimes = '';
    let workTiming = '';
    
    // Get the entire activity block from "level of physical activity" to "ADDRESS"
    const activityBlock = text.match(/level\s*of\s*physical\s*activity[\s\S]*?(?=ADDRESS|HOW\s*DID\s*YOU)/i);
    if (activityBlock) {
      const block = activityBlock[0];
      const blockLines = block.split('\n');
      
      // Extract work/school timing - look for time patterns anywhere in the block
    const timingPatterns = [
  /(\d{1,2}\s*(?:am|pm)\s*[-–to\s]+\d{1,2}\s*(?:am|pm))/i,  // "2 pm 11 pm" or "2 pm - 11 pm"
  /(?:school|work)\s*time[:\s]*([^\n]+)/i,                      // "School time 8-4 mon-thur..."
  /(\d{1,2}\s*[-–]\s*\d{1,2}\s+(?:mon|tue|wed|thu|fri)[^\n]*)/i, // "8-4 mon-thur, fri day at 3"
];

for (const pattern of timingPatterns) {
  const match = block.match(pattern);
  if (match) {
    workTiming = cleanValue(match[1]);
    activityTimes = workTiming;
    break;
  }
}
      
      // Also try to get full timing line if it contains a time range
      if (!workTiming) {
        for (const line of blockLines) {
          const trimmed = line.trim();
          // Look for lines with time patterns that aren't option labels
          if (trimmed.match(/\d{1,2}\s*[-–:]\s*\d{1,2}/i) && 
              !trimmed.match(/^(SEDENTARY|MODERATE|ACTIVE|VERY)/i) &&
              !trimmed.match(/exercise\s*\d+x/i)) {
            workTiming = cleanValue(trimmed);
            activityTimes = workTiming;
            break;
          }
        }
      }
      
      // Detect activity level
      // Strategy: The selected option typically has additional text/content on the line after it
      // or it's the last option before timing/address info
      let optionPositions = [];
      
      for (let i = 0; i < blockLines.length; i++) {
        const line = blockLines[i].trim();
        
        if (/VERY\s*ACTIVE\s*\(/i.test(line)) {
          optionPositions.push({ level: 'Very Active', lineIndex: i });
        } else if (/ACTIVE\s*\(physically/i.test(line) && !/VERY/i.test(line)) {
          optionPositions.push({ level: 'Active', lineIndex: i });
        } else if (/MODERATE/i.test(line)) {
          optionPositions.push({ level: 'Moderately Active', lineIndex: i });
        } else if (/SEDENTARY/i.test(line)) {
          optionPositions.push({ level: 'Sedentary', lineIndex: i });
        }
      }
      
      // Check which option has content after it (before the next option or before ADDRESS)
      for (let j = 0; j < optionPositions.length; j++) {
        const opt = optionPositions[j];
        const nextOptIndex = j < optionPositions.length - 1 ? optionPositions[j + 1].lineIndex : blockLines.length;
        
        // Look at lines between this option and the next
        for (let k = opt.lineIndex + 1; k < nextOptIndex; k++) {
          const interLine = blockLines[k].trim();
          // If there's non-empty content that isn't just underscores or another section
          if (interLine && 
              interLine.length > 0 && 
              !interLine.match(/^[\s_]+$/) &&
              !interLine.match(/^(ADDRESS|HOW\s*DID)/i)) {
            activityLevel = opt.level;
            break;
          }
        }
        if (activityLevel) break;
      }
    }
    
    result.addField('activityLevel', activityLevel, 'Activity Level', activityLevel ? 85 : 0);
    result.addField('activityTimes', activityTimes, 'Activity Times', activityTimes ? 85 : 0);
    result.addField('workTiming', workTiming, 'Work Timing', workTiming ? 85 : 0);
    if (activityLevel) result.addLog(`  ✓ activityLevel: "${activityLevel}"`, 'success');
    if (workTiming) result.addLog(`  ✓ workTiming: "${workTiming}"`, 'success');
    
    // Work Physically Demanding
    let workPhysicallyDemanding = '';
    const workMatch = text.match(/work\s*physically\s*demanding[?\s]*Y\/N[:\s_]*([YNyn])/i);
    if (workMatch) workPhysicallyDemanding = workMatch[1].toLowerCase() === 'y' ? 'Yes' : 'No';
    result.addField('workPhysicallyDemanding', workPhysicallyDemanding, 'Work Demanding', workPhysicallyDemanding ? 85 : 0);
    if (workPhysicallyDemanding) result.addLog(`  ✓ workPhysicallyDemanding: "${workPhysicallyDemanding}"`, 'success');
    
    // Sleep Hours
    let sleepHours = '';
    const sleepMatch = text.match(/hours\s*of\s*sleep[^?]*\?[:\s_]*([\d]+-?[\d]*)\s*hours?/i);
    if (sleepMatch) sleepHours = sleepMatch[1] + ' hours';
    result.addField('sleepHours', sleepHours, 'Sleep Hours', sleepHours ? 90 : 0);
    if (sleepHours) result.addLog(`  ✓ sleepHours: "${sleepHours}"`, 'success');
    
    // Caffeinated
    let caffeinated = '';
    const caffMatch = text.match(/caffeinated\s*beverages[^?]*\?[?\s]*Y\/N[:\s_]*([YNyn])/i);
    if (caffMatch) caffeinated = caffMatch[1].toLowerCase() === 'y' ? 'Yes' : 'No';
    result.addField('caffeinated', caffeinated, 'Caffeinated', caffeinated ? 85 : 0);
    if (caffeinated) result.addLog(`  ✓ caffeinated: "${caffeinated}"`, 'success');
    
    // Artificial Sweeteners
    let artificialSweeteners = '';
    const sweetMatch = text.match(/artificial\s*sweeteners[^?]*\?[?\s]*Y\/N[:\s_]*([YNyn])/i);
    if (sweetMatch) artificialSweeteners = sweetMatch[1].toLowerCase() === 'y' ? 'Yes' : 'No';
    result.addField('artificialSweeteners', artificialSweeteners, 'Artificial Sweeteners', artificialSweeteners ? 85 : 0);
    if (artificialSweeteners) result.addLog(`  ✓ artificialSweeteners: "${artificialSweeteners}"`, 'success');
    
    // Energy Level Changes
    let energyLevelChanges = '';
    const energyMatch = text.match(/energy\s*level\s*change[^?]*\?[?\s]*Y\/N[:\s_]*([YNyn])/i);
    if (energyMatch) energyLevelChanges = energyMatch[1].toLowerCase() === 'y' ? 'Yes' : 'No';
    result.addField('energyLevelChanges', energyLevelChanges, 'Energy Changes', energyLevelChanges ? 80 : 0);
    if (energyLevelChanges) result.addLog(`  ✓ energyLevelChanges: "${energyLevelChanges}"`, 'success');
    
    // Allergies
    let allergies = '';
    const allergyBlock = text.match(/allergies\s*or\s*sensitivities[^:]*:[:\s_]*\n?([\s\S]{0,200}?)(?=\n\s*\d+\.\s*How\s*many\s*bowel)/i);
    if (allergyBlock) {
      const lines = allergyBlock[1].split('\n')
        .map(l => cleanValue(l))
        .filter(l => l && l.length > 1 && !l.match(/^[\s_]+$/) && !l.match(/^\d+\./));
      if (lines.length > 0) allergies = lines.join(', ');
    }
    result.addField('allergies', allergies, 'Allergies', allergies ? 85 : 0);
    if (allergies) result.addLog(`  ✓ allergies: "${allergies}"`, 'success');
    
    // =========================================================================
    // SECTION 5: DIET & HABITS
    // =========================================================================
    result.addLog('▶ SECTION 5: DIET & HABITS', 'info');
    
    // Bowel Movements - FIX: Completely rewritten to avoid grabbing exercise/complaint data
    let bowelMovements = '';
    let bowelMovementsPerDay = '';
    
    // Pattern: "15. How many bowel movements do you have per day?" 
    // Answer is on the same line or next line, before question 16
    const bowelBlock = text.match(/(?:how\s*many\s*)?bowel\s*movements\s*(?:do\s*you\s*have\s*)?(?:per\s*day)?[?\s_]*\n?([\s\S]{0,200}?)(?=\n\s*\d+\.\s*Do\s*you\s*have\s*any\s*food\s*cravings|\n\s*16\.)/i);
    if (bowelBlock) {
      const lines = bowelBlock[1].split('\n')
        .map(l => cleanValue(l))
        .filter(l => l && l.length > 0 && !l.match(/^[\s_]+$/) && !l.match(/^\d+\./));
      
      if (lines.length > 0) {
        let val = lines[0];
        // CRITICAL: Filter out content that's clearly from other fields
        if (val.match(/exercise|days?\s*per\s*week|Y\/N|physically|DRY\s*HAIR|JOINT|MUSCLE|HEART|NAILS|PALPITATION|APPETITE|CONSTIPATION|ACID|BLOATING|DIARRHEA|OILY|BREATH|HEMORRHOID|NAUSEA|PAINFUL|NERVOUSNESS|COLD\s*HANDS|SENSITIVE|STERILITY|DEPRESSION|HEADACHES|DIZZINESS|SINUS|ECZEMA|MENSTRUAL|FOOD\s*ALLERGIES|PMS|UNUSUAL|LOW\s*ENERGY/i)) {
          val = ''; // This is clearly complaint or exercise text, not bowel movement data
        }
        if (val && val.length > 0) {
          bowelMovements = val;
          const numMatch = val.match(/^(\d+)$/);
          if (numMatch) {
            bowelMovementsPerDay = numMatch[1];
          }
        }
      }
    }
    result.addField('bowelMovements', bowelMovements, 'Bowel Movements', bowelMovements ? 80 : 0);
    result.addField('bowelMovementsPerDay', bowelMovementsPerDay, 'Bowel Movements Per Day', bowelMovementsPerDay ? 80 : 0);
    if (bowelMovements) result.addLog(`  ✓ bowelMovements: "${bowelMovements}"`, 'success');
    
    // Food Cravings
    let foodCravings = '';
    const cravBlock = text.match(/food\s*cravings[^?]*\?\s*If\s*yes[,\s]*list\s*all[^:]*:[:\s_]*\n?([\s\S]{0,200}?)(?=\n\s*\d+\.\s*Do\s*you\s*have\s*any\s*dietary|\n\s*17\.)/i);
    if (cravBlock) {
      const lines = cravBlock[1].split('\n')
        .map(l => cleanValue(l))
        .filter(l => l && l.length > 1 && !l.match(/^[\s_]+$/) && !l.match(/^\d+\./));
      if (lines.length > 0) foodCravings = lines.join(', ');
    }
    result.addField('foodCravings', foodCravings, 'Food Cravings', foodCravings ? 80 : 0);
    if (foodCravings) result.addLog(`  ✓ foodCravings: "${foodCravings}"`, 'success');
    
    // Dietary Restrictions
    let dietaryRestrictions = '';
    const dietBlock = text.match(/(?:vegan,?\s*kosher,?\s*no\s*dairy\s*etc\.?\)?)[:\s_]*\n?([\s\S]{0,400}?)(?=\n\s*(?:\d+\.\s*)?Are\s*there\s*any\s*foods|\n\s*18\.)/i);
    if (dietBlock) {
      const lines = dietBlock[1].split('\n')
        .map(l => cleanValue(l))
        .filter(l => l && l.length > 2 && !l.match(/^[\s_]+$/) && !l.match(/^\d+\./) && !l.match(/^(Are there|Is there|Do you)/i));
      dietaryRestrictions = lines.join(', ');
    }
    result.addField('dietaryRestrictions', dietaryRestrictions, 'Dietary Restrictions', dietaryRestrictions ? 85 : 0);
    if (dietaryRestrictions) result.addLog(`  ✓ dietaryRestrictions: "${dietaryRestrictions}"`, 'success');
    
    // Foods Not Willing to Give Up
    let foodsNotWillingToGiveUp = '';
    const notGiveBlock = text.match(/NOT\s*willing\s*to\s*give\s*up[?\s_]*\n?([\s\S]{0,200}?)(?=\n\s*\d+\.\s*Is\s*there\s*any\s*food|\n\s*19\.)/i);
    if (notGiveBlock) {
      const lines = notGiveBlock[1].split('\n')
        .map(l => cleanValue(l))
        .filter(l => l && l.length > 1 && !l.match(/^[\s_]+$/) && !l.match(/^\d+\./) && !l.match(/^(Is there)/i));
      if (lines.length > 0) foodsNotWillingToGiveUp = lines.join(', ');
    }
    result.addField('foodsNotWillingToGiveUp', foodsNotWillingToGiveUp, 'Not Give Up', foodsNotWillingToGiveUp ? 80 : 0);
    if (foodsNotWillingToGiveUp) result.addLog(`  ✓ foodsNotWillingToGiveUp: "${foodsNotWillingToGiveUp}"`, 'success');
    
    // Food Addictions
    let foodAddictions = '';
    const addictBlock = text.match(/feel\s*addicted\s*to[?\s_]*\n?([\s\S]{0,200}?)(?=\n\s*\d+\.\s*Do\s*you\s*smoke|\n\s*20\.)/i);
    if (addictBlock) {
      const lines = addictBlock[1].split('\n')
        .map(l => cleanValue(l))
        .filter(l => l && l.length > 1 && !l.match(/^[\s_]+$/) && !l.match(/^\d+\./));
      if (lines.length > 0) foodAddictions = lines.join(', ');
    }
    result.addField('foodAddictions', foodAddictions, 'Food Addictions', foodAddictions ? 80 : 0);
    if (foodAddictions) result.addLog(`  ✓ foodAddictions: "${foodAddictions}"`, 'success');
    
    // Smoking
    let smoking = '';
    const smokeMatch = text.match(/Do\s*you\s*smoke[^?]*\?[?\s]*Y\/N[:\s_]*([YNyn])/i);
    if (smokeMatch) smoking = smokeMatch[1].toLowerCase() === 'y' ? 'Yes' : 'No';
    result.addField('smoking', smoking, 'Smoking', smoking ? 90 : 0);
    if (smoking) result.addLog(`  ✓ smoking: "${smoking}"`, 'success');
    
    // Smoking Cessation Products
    let smokingCessationProducts = '';
    const cessMatch = text.match(/smoking\s*cessation\s*products[^)]*\)[?\s_]*([^\n]+)/i);
    if (cessMatch) {
      let val = cleanValue(cessMatch[1]);
      if (!val.match(/^(\d+\.|Do you)/i)) smokingCessationProducts = val;
    }
    result.addField('smokingCessationProducts', smokingCessationProducts, 'Cessation Products', smokingCessationProducts ? 80 : 0);
    if (smokingCessationProducts) result.addLog(`  ✓ smokingCessationProducts: "${smokingCessationProducts}"`, 'success');
    
    // Alcohol
    let alcohol = '';
    const alcMatch = text.match(/consume\s*alcohol[?\s]*Y\/N[:\s_]*([YNyn])/i);
    if (alcMatch) alcohol = alcMatch[1].toLowerCase() === 'y' ? 'Yes' : 'No';
    result.addField('alcohol', alcohol, 'Alcohol', alcohol ? 90 : 0);
    if (alcohol) result.addLog(`  ✓ alcohol: "${alcohol}"`, 'success');
    
    // Alcohol Frequency
    let alcoholFrequency = '';
    const alcFreqBlock = text.match(/how\s*much\s*and\s*how\s*often[?\s_]*\n?([\s\S]{0,150}?)(?=\n\s*\d+\.\s*Do\s*you\s*use\s*recreational|\n\s*22\.)/i);
    if (alcFreqBlock) {
      const lines = alcFreqBlock[1].split('\n')
        .map(l => cleanValue(l))
        .filter(l => l && l.length > 1 && !l.match(/^[\s_]+$/) && !l.match(/^\d+\./));
      if (lines.length > 0) alcoholFrequency = lines.join(', ');
    }
    result.addField('alcoholFrequency', alcoholFrequency, 'Alcohol Frequency', alcoholFrequency ? 80 : 0);
    if (alcoholFrequency) result.addLog(`  ✓ alcoholFrequency: "${alcoholFrequency}"`, 'success');
    
    // Recreational Drugs
    let recreationalDrugs = '';
    const drugMatch = text.match(/recreational\s*drugs[?\s]*Y\/N[:\s_]*([YNyn])/i);
    if (drugMatch) recreationalDrugs = drugMatch[1].toLowerCase() === 'y' ? 'Yes' : 'No';
    result.addField('recreationalDrugs', recreationalDrugs, 'Recreational Drugs', recreationalDrugs ? 85 : 0);
    if (recreationalDrugs) result.addLog(`  ✓ recreationalDrugs: "${recreationalDrugs}"`, 'success');
    
    // Water Intake
    let waterIntake = '';
    const waterMatch = text.match(/glasses\s*of\s*water[^?]*\?[:\s_]*([\d]+-?[\d]*)\s*glasses?/i);
    if (waterMatch) waterIntake = waterMatch[1] + ' glasses';
    result.addField('waterIntake', waterIntake, 'Water Intake', waterIntake ? 90 : 0);
    if (waterIntake) result.addLog(`  ✓ waterIntake: "${waterIntake}"`, 'success');
    
    // Water Source - FIX: Only extract actual answer, not question options
    let waterSource = '';
    // The question lists "TAP FILTERED BOTTLED DISTILLED SPRING" as options
    // The actual answer is written BELOW these options on the next line(s)
    const waterSrcBlock = text.match(/source\s*of\s*your\s*water\??\s*TAP\s+FILTERED\s+BOTTLED\s+DISTILLED\s+SPRING\s*\n?([\s\S]{0,200}?)(?=\n\s*\d+\.\s*Please\s*indicate\s*your\s*meal|\n\s*25\.)/i);
    if (waterSrcBlock) {
      const answerLines = waterSrcBlock[1].split('\n')
        .map(l => cleanValue(l))
        .filter(l => l && l.length > 1 && !l.match(/^[\s_]+$/) && !l.match(/^\d+\./));
      
      if (answerLines.length > 0) {
        const answer = answerLines[0].toLowerCase();
        // Check if the answer is one of the valid water sources
        const sources = [];
        if (/\btap\b/i.test(answer)) sources.push('TAP');
        if (/\bfiltered?\b/i.test(answer)) sources.push('FILTERED');
        if (/\bbottled?\b/i.test(answer)) sources.push('BOTTLED');
        if (/\bdistilled?\b/i.test(answer)) sources.push('DISTILLED');
        if (/\bspring\b/i.test(answer)) sources.push('SPRING');
        
        if (sources.length > 0) {
          waterSource = sources.join(', ');
        } else if (answer.length > 1) {
          // Unknown source format, use as-is
          waterSource = answerLines[0];
        }
      }
    }
    result.addField('waterSource', waterSource, 'Water Source', waterSource ? 80 : 0);
    if (waterSource) result.addLog(`  ✓ waterSource: "${waterSource}"`, 'success');
    
    // =========================================================================
    // MEAL TIMINGS
    // =========================================================================
    result.addLog('▶ MEAL TIMINGS', 'info');
    
    const mealTimings = {
      breakfast: { time: '', foods: '' },
      amSnack: { time: '', foods: '' },
      lunch: { time: '', foods: '' },
      afternoonSnack: { time: '', foods: '' },
      dinner: { time: '', foods: '' },
      nightSnack: { time: '', foods: '' }
    };
    
    // Helper to parse a meal line into time + foods
    function parseMealLine(line) {
      const val = cleanValue(line);
      if (!val) return { time: '', foods: '' };
      
      // Try to extract time at start
      const timeMatch = val.match(/^([\d.:]+\s*(?:am|pm|pg)?)\s+(.+)$/i);
      if (timeMatch) {
        return { time: cleanValue(timeMatch[1]), foods: cleanValue(timeMatch[2]) };
      }
      return { time: '', foods: val };
    }
    
    // BREAKFAST
    const bfMatch = text.match(/BREAKFAST[:\s_]*([^\n]+)/i);
    if (bfMatch) {
      const parsed = parseMealLine(bfMatch[1]);
      mealTimings.breakfast = parsed;
    }
    
    // A.M. SNACK
    const amMatch = text.match(/A\.?M\.?\s*SNACK[:\s_]*([^\n]+)/i);
    if (amMatch) {
      const val = cleanValue(amMatch[1]);
      if (val && !val.match(/^(LUNCH|DINNER)/i)) {
        mealTimings.amSnack = parseMealLine(amMatch[1]);
      }
    }
    
    // LUNCH
    const lnMatch = text.match(/LUNCH[:\s_]*([^\n]+)/i);
    if (lnMatch) {
      mealTimings.lunch = parseMealLine(lnMatch[1]);
    }
    
    // AFTERNOON SNACK
    const afMatch = text.match(/AFTERNOON\s*SNACK[:\s_]*([^\n]+)/i);
    if (afMatch) {
      const val = cleanValue(afMatch[1]);
      if (val && !val.match(/^(DINNER|NIGHT)/i)) {
        mealTimings.afternoonSnack = parseMealLine(afMatch[1]);
      }
    }
    
    // DINNER
    const dnMatch = text.match(/DINNER[:\s_]*([^\n]+)/i);
    if (dnMatch) {
      mealTimings.dinner = parseMealLine(dnMatch[1]);
    }
    
    // NIGHT SNACK
    const nsMatch = text.match(/NIGHT\s*SNACK[:\s_]*([^\n]+)/i);
    if (nsMatch) {
      const val = cleanValue(nsMatch[1]);
      if (val && val.length > 0) {
        mealTimings.nightSnack = parseMealLine(nsMatch[1]);
      }
    }
    
    result.addField('mealTimings', mealTimings, 'Meal Timings', 85);
    
    // Log extracted meals
    let mealCount = 0;
    for (const [key, data] of Object.entries(mealTimings)) {
      if (data.time || data.foods) {
        const mealName = key.replace(/([A-Z])/g, ' $1').trim();
        result.addLog(`  ✓ ${mealName}: ${data.time} - ${data.foods}`, 'success');
        mealCount++;
      }
    }
    if (mealCount === 0) result.addLog(`  ⚠ No meal timings extracted`, 'warning');
    else result.addLog(`  ✓ ${mealCount} meals extracted`, 'success');
    
    // =========================================================================
    // SECTION 6: EMOTIONAL EATING
    // =========================================================================
    result.addLog('▶ SECTION 6: EMOTIONAL EATING', 'info');
    
    // Eat More or Less During Stress
    let eatMoreOrLessStress = '';
    const stressEatBlock = text.match(/eat\s*more\s*or\s*less[^?]*(?:stress|emotional)[^?]*\?[:\s_]*\n?([\s\S]{0,150}?)(?=\n\s*\d+\.\s*Do\s*you\s*eat\s*when|\n\s*27\.)/i);
    if (stressEatBlock) {
      const lines = stressEatBlock[1].split('\n')
        .map(l => cleanValue(l))
        .filter(l => l && l.length > 1 && !l.match(/^[\s_]+$/) && !l.match(/^\d+\./));
      if (lines.length > 0) eatMoreOrLessStress = lines.join(', ');
    }
    result.addField('eatMoreOrLessStress', eatMoreOrLessStress, 'Stress Eating', eatMoreOrLessStress ? 80 : 0);
    if (eatMoreOrLessStress) result.addLog(`  ✓ eatMoreOrLessStress: "${eatMoreOrLessStress}"`, 'success');
    
    // Eat When Emotional
    let eatWhenEmotional = '';
    const emotBlock = text.match(/eat\s*when\s*bored[^?]*\?[:\s_]*\n?([\s\S]{0,150}?)(?=\n\s*\d+\.\s*Indicate|\n\s*28\.)/i);
    if (emotBlock) {
      const lines = emotBlock[1].split('\n')
        .map(l => cleanValue(l))
        .filter(l => l && l.length > 1 && !l.match(/^[\s_]+$/) && !l.match(/^\d+\./));
      if (lines.length > 0) eatWhenEmotional = lines.join(', ');
    }
    result.addField('eatWhenEmotional', eatWhenEmotional, 'Emotional Eating', eatWhenEmotional ? 80 : 0);
    if (eatWhenEmotional) result.addLog(`  ✓ eatWhenEmotional: "${eatWhenEmotional}"`, 'success');
    
    // Stress Level
    let stressLevel = '';
    const stressLvlBlock = text.match(/stress\s*level[^)]*\)[:\s_]*\n?([\s\S]{0,150}?)(?=\n\s*\d+\.\s*Do\s*you\s*have\s*or|\n\s*29\.)/i);
    if (stressLvlBlock) {
      const lines = stressLvlBlock[1].split('\n')
        .map(l => cleanValue(l))
        .filter(l => l && l.length > 0 && !l.match(/^[\s_]+$/) && !l.match(/^\d+\./));
      if (lines.length > 0) stressLevel = lines.join(', ');
    }
    result.addField('stressLevel', stressLevel, 'Stress Level', stressLevel ? 80 : 0);
    if (stressLevel) result.addLog(`  ✓ stressLevel: "${stressLevel}"`, 'success');
    
    // Eating Disorder
    let eatingDisorder = '';
    const edBlock = text.match(/(?:have\s*or\s*have\s*you\s*ever\s*had\s*)?an?\s*eating\s*disorder[?\s_]*\n?([\s\S]{0,150}?)(?=\n\s*\d+\.\s*Please\s*list|\n\s*30\.)/i);
    if (edBlock) {
      const lines = edBlock[1].split('\n')
        .map(l => cleanValue(l))
        .filter(l => l && l.length > 1 && !l.match(/^[\s_]+$/) && !l.match(/^\d+\./));
      if (lines.length > 0) eatingDisorder = lines.join(', ');
    }
    result.addField('eatingDisorder', eatingDisorder, 'Eating Disorder', eatingDisorder ? 80 : 0);
    if (eatingDisorder) result.addLog(`  ✓ eatingDisorder: "${eatingDisorder}"`, 'success');
    
    // Surgeries
    let surgeries = '';
    let surgeriesDetail = '';
    const surgBlock = text.match(/surgeries\s*you['']ve\s*had\s*since\s*birth[:\s_]*\n?([\s\S]{0,200}?)(?=\n\s*\d+\.\s*Do\s*you\s*have\s*children|\n\s*31\.)/i);
    if (surgBlock) {
      const lines = surgBlock[1].split('\n')
        .map(l => cleanValue(l))
        .filter(l => l && l.length > 1 && !l.match(/^[\s_]+$/) && !l.match(/^\d+\./));
      if (lines.length > 0) {
        surgeries = lines.join(', ');
        surgeriesDetail = surgeries;
      }
    }
    result.addField('surgeries', surgeries, 'Surgeries', surgeries ? 80 : 0);
    result.addField('surgeriesDetail', surgeriesDetail, 'Surgeries Detail', surgeriesDetail ? 80 : 0);
    if (surgeries) result.addLog(`  ✓ surgeries: "${surgeries}"`, 'success');
    
    // Has Children
    let hasChildren = '';
    const childMatch = text.match(/have\s*children[^?]*\?[?\s]*Y\/N[:\s_]*([YNyn])?/i);
    if (childMatch && childMatch[1]) hasChildren = childMatch[1].toLowerCase() === 'y' ? 'Yes' : 'No';
    result.addField('hasChildren', hasChildren, 'Has Children', hasChildren ? 85 : 0);
    if (hasChildren) result.addLog(`  ✓ hasChildren: "${hasChildren}"`, 'success');
    
    // Children Count
    let childrenCount = '';
    const childCntMatch = text.match(/children[^?]*If\s*yes,?\s*how\s*many[?\s_]*(\d+)/i);
    if (childCntMatch) childrenCount = childCntMatch[1];
    result.addField('childrenCount', childrenCount, 'Children Count', childrenCount ? 85 : 0);
    if (childrenCount) result.addLog(`  ✓ childrenCount: "${childrenCount}"`, 'success');
    
    // =========================================================================
    // SECTION 7: FOR WOMEN ONLY
    // =========================================================================
    result.addLog('▶ SECTION 7: FOR WOMEN ONLY', 'info');
    
    // PMS Symptoms
    let pmsSymptoms = '';
    const pmsMatch = text.match(/experience\s*PMS[^?]*\?[:\s]*(YES|NO)/i);
    if (pmsMatch) pmsSymptoms = pmsMatch[1].toUpperCase();
    result.addField('pmsSymptoms', pmsSymptoms, 'PMS', pmsSymptoms ? 85 : 0);
    if (pmsSymptoms) result.addLog(`  ✓ pmsSymptoms: "${pmsSymptoms}"`, 'success');
    
    // Period Type - FIX: Better extraction with boundary detection
    let periodType = '';
    const perBlock = text.match(/periods?\s*normal,?\s*heavy,?\s*heavy\s*with\s*clots\s*or\s*light[?\s_]*([\s\S]{0,200}?)(?=\nHow\s*many\s*days\s*on\s*average|\nDo\s*you\s*experience\s*any\s*strong)/i);
    if (perBlock) {
      const lines = perBlock[1].split('\n')
        .map(l => cleanValue(l))
        .filter(l => l && l.length > 0 && !l.match(/^[\s_]+$/) && !l.match(/^How\s*many/i));
   if (lines.length > 0) {
periodType = lines.join(' ').replace(/\s+/g, ' ').trim();
// Remove trailing standalone numbers (1-2 digits at end after space)
periodType = periodType.replace(/\s+\d{1,2}$/, '').trim();
if (periodType.length < 2) periodType = '';
}
    }
    result.addField('periodType', periodType, 'Period Type', periodType ? 80 : 0);
    if (periodType) result.addLog(`  ✓ periodType: "${periodType}"`, 'success');
    
    // Period Duration
    let periodDuration = '';
    let periodDurationDays = '';
    const perDurBlock = text.match(/(?:how\s*many\s*)?days\s*on\s*average\s*(?:do\s*)?your\s*period\s*last[?\s_]*([\s\S]{0,100}?)(?=\nDo\s*you\s*experience)/i);
    if (perDurBlock) {
      const lines = perDurBlock[1].split('\n')
        .map(l => cleanValue(l))
        .filter(l => l && l.length > 0 && !l.match(/^[\s_]+$/) && !l.match(/^Do you/i));
      if (lines.length > 0) {
        periodDuration = lines[0];
        const daysMatch = periodDuration.match(/(\d+)\s*(?:days?)?/i);
        if (daysMatch) periodDurationDays = daysMatch[1];
      }
    }
    result.addField('periodDuration', periodDuration, 'Period Duration', periodDuration ? 80 : 0);
    result.addField('periodDurationDays', periodDurationDays, 'Period Duration Days', periodDurationDays ? 80 : 0);
    if (periodDuration) result.addLog(`  ✓ periodDuration: "${periodDuration}"`, 'success');
    
    // Cravings Before Period
    let cravingsBeforePeriod = '';
    const cravPerMatch = text.match(/(?:strong\s*)?food\s*cravings\s*before\s*or\s*during\s*your\s*period[?\s]*(YES|NO)/i) ||
                         text.match(/cravings\s*before[^?]*(?:your\s*)?period[?\s]*(YES|NO)/i);
    if (cravPerMatch) cravingsBeforePeriod = cravPerMatch[1].toUpperCase();
    result.addField('cravingsBeforePeriod', cravingsBeforePeriod, 'Cravings Before Period', cravingsBeforePeriod ? 80 : 0);
    if (cravingsBeforePeriod) result.addLog(`  ✓ cravingsBeforePeriod: "${cravingsBeforePeriod}"`, 'success');
    
    // Acne Before Period
    let acneBeforePeriod = '';
    const acneMatch = text.match(/acne\s*before\s*or\s*during\s*your\s*period[?\s]*(YES|NO)/i) ||
                      text.match(/experience\s*acne[^?]*period[?\s]*(YES|NO)/i);
    if (acneMatch) acneBeforePeriod = acneMatch[1].toUpperCase();
    result.addField('acneBeforePeriod', acneBeforePeriod, 'Acne Before Period', acneBeforePeriod ? 80 : 0);
    if (acneBeforePeriod) result.addLog(`  ✓ acneBeforePeriod: "${acneBeforePeriod}"`, 'success');
    
    // Menopausal Symptoms
    let menopausalSymptoms = '';
    const menoMatch = text.match(/menopausal\s*symptoms[?\s]*(YES|NO)/i);
    if (menoMatch) menopausalSymptoms = menoMatch[1].toUpperCase();
    result.addField('menopausalSymptoms', menopausalSymptoms, 'Menopausal Symptoms', menopausalSymptoms ? 85 : 0);
    if (menopausalSymptoms) result.addLog(`  ✓ menopausalSymptoms: "${menopausalSymptoms}"`, 'success');
    
    // Post Menopause
    let postMenopause = '';
    const postMenoMatch = text.match(/post\s*menopause[^?]*\?[?\s]*(YES|NO)/i);
    if (postMenoMatch) postMenopause = postMenoMatch[1].toUpperCase();
    result.addField('postMenopause', postMenopause, 'Post Menopause', postMenopause ? 85 : 0);
    if (postMenopause) result.addLog(`  ✓ postMenopause: "${postMenopause}"`, 'success');
    
    // Menstrual Cycles Per Year
    let menstrualCyclesPerYear = '';
    let cyclesPerYearCount = '';
    const cycBlock = text.match(/menstrual\s*cycle\s*per\s*year[?\s_]*([\s\S]{0,100}?)(?=\nAre\s*you\s*currently\s*using\s*birth)/i);
    if (cycBlock) {
      const lines = cycBlock[1].split('\n')
        .map(l => cleanValue(l))
        .filter(l => l && l.length > 0 && !l.match(/^[\s_]+$/) && !l.match(/^Are you/i));
      if (lines.length > 0) {
        menstrualCyclesPerYear = lines[0];
        const numMatch = menstrualCyclesPerYear.match(/(\d+)/);
        if (numMatch) cyclesPerYearCount = numMatch[1];
      }
    }
    result.addField('menstrualCyclesPerYear', menstrualCyclesPerYear, 'Cycles Per Year', menstrualCyclesPerYear ? 80 : 0);
    result.addField('cyclesPerYearCount', cyclesPerYearCount, 'Cycles Per Year Count', cyclesPerYearCount ? 80 : 0);
    if (menstrualCyclesPerYear) result.addLog(`  ✓ menstrualCyclesPerYear: "${menstrualCyclesPerYear}"`, 'success');
    
    // Birth Control
    let birthControl = '';
    const bcMatch = text.match(/using\s*birth\s*control[?\s]*(YES|NO)/i);
    if (bcMatch) birthControl = bcMatch[1].toUpperCase();
    result.addField('birthControl', birthControl, 'Birth Control', birthControl ? 85 : 0);
    if (birthControl) result.addLog(`  ✓ birthControl: "${birthControl}"`, 'success');
    
    // Birth Control Years
    let birthControlYears = '';
    const bcYearsMatch = text.match(/birth\s*control[^?]*how\s*many\s*years[?\s_]*(\d+)/i) ||
                         text.match(/using\s*birth\s*control[\s\S]{0,50}years[?\s_]*(\d+)/i);
    if (bcYearsMatch) birthControlYears = bcYearsMatch[1];
    result.addField('birthControlYears', birthControlYears, 'Birth Control Years', birthControlYears ? 80 : 0);
    if (birthControlYears) result.addLog(`  ✓ birthControlYears: "${birthControlYears}"`, 'success');
    
    // Hormone Replacement
    let hormoneReplacement = '';
    const hrMatch = text.match(/hormone\s*replacement[^?]*\?[?\s]*(YES|NO)/i);
    if (hrMatch) hormoneReplacement = hrMatch[1].toUpperCase();
    result.addField('hormoneReplacement', hormoneReplacement, 'Hormone Replacement', hormoneReplacement ? 85 : 0);
    if (hormoneReplacement) result.addLog(`  ✓ hormoneReplacement: "${hormoneReplacement}"`, 'success');
    
    // Given Birth
    let givenBirth = '';
    const gbMatch = text.match(/Have\s*you\s*given\s*birth[?\s]*(YES|NO)/i) ||
                    text.match(/given\s*birth[?\s]*(YES|NO)/i);
    if (gbMatch) givenBirth = gbMatch[1].toUpperCase();
    result.addField('givenBirth', givenBirth, 'Given Birth', givenBirth ? 85 : 0);
    if (givenBirth) result.addLog(`  ✓ givenBirth: "${givenBirth}"`, 'success');
    
    // Birth Count
    let birthCount = '';
    const birthCntMatch = text.match(/given\s*birth[^?]*how\s*many\s*times[?\s_]*(\d+)/i);
    if (birthCntMatch) birthCount = birthCntMatch[1];
    result.addField('birthCount', birthCount, 'Birth Count', birthCount ? 80 : 0);
    if (birthCount) result.addLog(`  ✓ birthCount: "${birthCount}"`, 'success');
    
    // Miscarriage
    let miscarriage = '';
    const miscMatch = text.match(/had\s*a\s*miscarriage[?\s]*(YES|NO)/i);
    if (miscMatch) miscarriage = miscMatch[1].toUpperCase();
    result.addField('miscarriage', miscarriage, 'Miscarriage', miscarriage ? 85 : 0);
    if (miscarriage) result.addLog(`  ✓ miscarriage: "${miscarriage}"`, 'success');
    
    // Miscarriage Count
    let miscarriageCount = '';
    const miscCntMatch = text.match(/miscarriage[^?]*how\s*many[?\s_]*(\d+)/i);
    if (miscCntMatch) miscarriageCount = miscCntMatch[1];
    result.addField('miscarriageCount', miscarriageCount, 'Miscarriage Count', miscarriageCount ? 80 : 0);
    if (miscarriageCount) result.addLog(`  ✓ miscarriageCount: "${miscarriageCount}"`, 'success');
    
    // Melasma
    let melasma = '';
    const melMatch = text.match(/melasma[^?]*\?[?\s]*(YES|NO)/i);
    if (melMatch) melasma = melMatch[1].toUpperCase();
    result.addField('melasma', melasma, 'Melasma', melasma ? 85 : 0);
    if (melasma) result.addLog(`  ✓ melasma: "${melasma}"`, 'success');
    
    // =========================================================================
    // SECTION 8: YOUR EXPECTATIONS - FIX: Better answer extraction
    // =========================================================================
    result.addLog('▶ SECTION 8: YOUR EXPECTATIONS', 'info');
    
    // Visit Expectations
    let visitExpectations = '';
    const expBlock = text.match(/expecting\s*from\s*your\s*visit[?\s_]*\n([\s\S]{0,300}?)(?=\n\s*(?:\d+\.\s*)?Have\s*you\s*tried|\n\s*33\.)/i);
    if (expBlock) {
      const lines = expBlock[1].split('\n')
        .map(l => cleanValue(l))
        .filter(l => l && l.length > 2 && !l.match(/^[\s_]+$/) && !l.match(/^\d+\./) && !l.match(/^(Have you|Is there)/i));
      if (lines.length > 0) visitExpectations = lines.join(', ');
    }
    result.addField('visitExpectations', visitExpectations, 'Visit Expectations', visitExpectations ? 85 : 0);
    if (visitExpectations) result.addLog(`  ✓ visitExpectations: "${visitExpectations}"`, 'success');
    
    // Past Programs Success - FIX: Skip "What did you like about them?" question text
    let pastProgramsSuccess = '';
    // The full question is: "Have you tried any nutrition programs...What did you like about them?"
    // Answer comes AFTER "What did you like about them?"
    const pastBlock = text.match(/What\s*did\s*you\s*(?:like|enjoy)\s*about\s*them\s*\?[:\s_]*\n?([\s\S]{0,300}?)(?=\n\s*\d+\.\s*Is\s*there\s*a\s*particular|\n\s*34\.)/i);
    if (pastBlock) {
      const lines = pastBlock[1].split('\n')
        .map(l => cleanValue(l))
        .filter(l => l && l.length > 2 && !l.match(/^[\s_]+$/) && !l.match(/^\d+\./) && !l.match(/^(Is there|What did)/i));
      if (lines.length > 0) pastProgramsSuccess = lines.join(', ');
    }
    // Fallback: try the broader pattern
    if (!pastProgramsSuccess) {
      const pastBlockFallback = text.match(/nutrition\s*programs[\s\S]*?about\s*them\s*\?[:\s_]*\n?([\s\S]{0,200}?)(?=\n\s*\d+\.|\n\s*Is\s*there\s*a\s*particular)/i);
      if (pastBlockFallback) {
        const lines = pastBlockFallback[1].split('\n')
          .map(l => cleanValue(l))
          .filter(l => l && l.length > 2 && !l.match(/^[\s_]+$/) && !l.match(/^\d+\./) && !l.match(/^(Is there|What did)/i));
        if (lines.length > 0) pastProgramsSuccess = lines.join(', ');
      }
    }
    result.addField('pastProgramsSuccess', pastProgramsSuccess, 'Past Programs', pastProgramsSuccess ? 80 : 0);
    if (pastProgramsSuccess) result.addLog(`  ✓ pastProgramsSuccess: "${pastProgramsSuccess}"`, 'success');
    
    // Specific Goals
    let specificGoals = '';
    const goalBlock = text.match(/particular\s*goal[^.]*specific[^.]*\.[:\s_]*\n?([\s\S]{0,300}?)(?=\n\s*\d+\.\s*Please\s*indicate\s*any\s*other|\n\s*35\.)/i);
    if (goalBlock) {
      const lines = goalBlock[1].split('\n')
        .map(l => cleanValue(l))
        .filter(l => l && l.length > 2 && !l.match(/^[\s_]+$/) && !l.match(/^\d+\./) && !l.match(/^(Please|Be as)/i));
      if (lines.length > 0) specificGoals = lines.join(', ');
    }
    result.addField('specificGoals', specificGoals, 'Specific Goals', specificGoals ? 85 : 0);
    if (specificGoals) result.addLog(`  ✓ specificGoals: "${specificGoals}"`, 'success');
    
    // Additional Comments
    let additionalComments = '';
    const commBlock = text.match(/other\s*comments[^:]*session[:\s_]*\n?([\s\S]{0,300}?)(?=\nFollowing|\nPackages|\n\s*$)/i);
    if (commBlock) {
      const lines = commBlock[1].split('\n')
        .map(l => cleanValue(l))
        .filter(l => l && l.length > 2 && !l.match(/^[\s_]+$/) && !l.match(/^(Following|Packages)/i));
      if (lines.length > 0) additionalComments = lines.join(', ');
    }
    result.addField('additionalComments', additionalComments, 'Additional Comments', additionalComments ? 80 : 0);
    if (additionalComments) result.addLog(`  ✓ additionalComments: "${additionalComments}"`, 'success');
    
    // METADATA
    result.addField('parsedAt', new Date().toISOString(), 'System', 100);
    
    result.addLog('════════════════════════════════════════════════════════════', 'info');
    result.addLog(`✅ CIF PARSING COMPLETE: ${result.getCompleteness()}%`, 'success');
    
  } catch (error) {
    result.addError(`CIF Parse error: ${error.message}`);
    console.error('CIF Parse Error:', error);
  }
  
  return result;
}

// ============================================================================
// DIET PLAN PARSING FUNCTIONS (unchanged from v5)
// ============================================================================

/**
 * Parse Client Profile (from raw text) - for diet plan dates
 */
function parseClientProfile(text, result) {
  result.addLog('▶ CLIENT PROFILE (Diet Plan)', 'info');
  
  const nameMatch = text.match(/Name:\s*([^\n]+)/i);
  if (nameMatch) {
    result.addField('clientName', nameMatch[1].trim(), 'Name:', 95);
    result.addLog(`  ✓ clientName: "${nameMatch[1].trim()}"`, 'success');
  } else {
    result.addField('clientName', '', null, 0);
  }
  
  const dateMatch = text.match(/DATE:\s*(\d{1,2}\/\d{1,2}\/\d{4})/i);
  if (dateMatch) {
    result.addField('dietStartDate', dateMatch[1].trim(), 'DATE:', 95);
    result.addLog(`  ✓ dietStartDate: "${dateMatch[1].trim()}"`, 'success');
  } else {
    result.addField('dietStartDate', '', null, 0);
  }
  
  const durationMatch = text.match(/diet\s*duration:\s*([^\n]+)/i);
  if (durationMatch) {
    const duration = durationMatch[1].trim();
    result.addField('dietDuration', duration, 'diet duration:', 95);
    result.addLog(`  ✓ dietDuration: "${duration}"`, 'success');
    
    const endDateMatch = duration.match(/[-–]\s*(\d{1,2}\/\d{1,2}\/\d{4})/);
    if (endDateMatch) {
      result.addField('dietEndDate', endDateMatch[1], 'Parsed', 90);
      result.addLog(`  ✓ dietEndDate: "${endDateMatch[1]}"`, 'success');
    }
  } else {
    result.addField('dietDuration', '', null, 0);
  }
  
  const problemMatch = text.match(/PROBLEM\/CASE:\s*([^\n]+)/i);
  if (problemMatch) {
    result.addField('problemCase', problemMatch[1].trim(), 'PROBLEM/CASE:', 95);
  } else {
    result.addField('problemCase', '', null, 0);
  }
}


/**
 * Parse Patient Profile (from raw text) - backup from diet plan if no CIF
 */
function parsePatientProfile(text, result) {
  result.addLog('▶ PATIENT PROFILE (Diet Plan - Backup)', 'info');
  
  const profile = {};
  const patterns = [
    { key: 'age', regex: /AGE\s*[-–:]\s*(\d+)\s*(yrs|years|yr)?/i, suffix: ' yrs' },
    { key: 'sex', regex: /SEX\s*[-–:]\s*(\w+)/i },
    { key: 'occupation', regex: /OCCUPATION\s*[-–:]\s*([^\n]+)/i },
    { key: 'foodHabits', regex: /FOOD\s*HABITS\s*[-–:]\s*([^\n]+)/i },
    { key: 'activity', regex: /ACTIVITY\s*[-–:]\s*(\w+)/i },
    { key: 'height', regex: /HEIGHT\s*[-–:]\s*(\d+)\s*(cm)?/i, suffix: 'cm' },
    { key: 'weight', regex: /WEIGHT\s*[-–:]\s*(\d+(?:\.\d+)?)\s*(kgs?)?/i, suffix: ' kgs' }
  ];
  
  for (const { key, regex, suffix } of patterns) {
    const match = text.match(regex);
    if (match) {
      profile[key] = match[1].trim() + (suffix || '');
      result.addLog(`  ✓ ${key}: "${profile[key]}"`, 'success');
    }
  }
  
  result.addField('patientProfile', profile, 'Patient Profile', 90);
  for (const key of ['age', 'sex', 'occupation', 'foodHabits', 'activity', 'height', 'weight']) {
    result.addField(key, profile[key] || '', key.toUpperCase(), profile[key] ? 95 : 0);
  }
}

/**
 * Parse Nutritional Requirements (from raw text)
 */
function parseNutritionalRequirements(text, result) {
  result.addLog('▶ NUTRITIONAL REQUIREMENTS', 'info');
  const reqs = {};
  const patterns = [
    { key: 'idealBodyWeight', regex: /IDEAL\s*BODY\s*WEIGHT\s*[-–:]\s*([^\n]+)/i },
    { key: 'bmi', regex: /BMI\s*[-–:]\s*([^\n(]+)/i },
    { key: 'calorieRequirements', regex: /CALORIE\s*REQU?I?REMENTS?\s*[-–:]\s*([^\n]+)/i },
    { key: 'proteinRequirements', regex: /PROTEIN\s*REQUIREMENTS?\s*[-–:]\s*([^\n]+)/i },
    { key: 'carbohydrateRequirements', regex: /CARBOHYDRATE?S?\s*REQUIREMENTS?\s*[-–:]\s*([^\n]+)/i },
    { key: 'fatRequirements', regex: /FAT\s*REQUIREMENTS?\s*[-–:]\s*([^\n]+)/i }
  ];
  
  for (const { key, regex } of patterns) {
    const match = text.match(regex);
    if (match) {
      reqs[key] = match[1].trim();
      result.addLog(`  ✓ ${key}: "${reqs[key]}"`, 'success');
    }
  }
  result.addField('nutritionalRequirements', reqs, 'Nutritional Requirements', Object.keys(reqs).length > 0 ? 90 : 0);
}

/**
 * Meal type detection patterns
 */
const MEAL_TYPE_PATTERNS = {
  'wake up drink': 'Wake up drink',
  'wake up': 'Wake up drink',
  'wakeup': 'Wake up drink',
  'wake': 'Wake up drink',
  "b 'fast": 'Breakfast',
  'b\'fast': 'Breakfast',
  'b fast': 'Breakfast',
  'bfast': 'Breakfast',
  'breakfast': 'Breakfast',
  'lunch': 'Lunch',
  'after noon snack': 'Afternoon Snack',
  'after noon': 'Afternoon Snack',
  'afternoon snack': 'Afternoon Snack',
  'afternoon': 'Afternoon Snack',
  'after': 'Afternoon Snack',
  'dinner': 'Dinner',
  'night snack': 'Night Snack',
  'night': 'Night Snack'
};

/**
 * Detect meal type from text
 */
function detectMealType(text) {
  if (!text) return null;

  let lower = text
    .replace(/[\u2018\u2019\uFF07]/g, "'")
    .replace(/[\u201C\u201D\uFF02]/g, '"')
    .toLowerCase()
    .trim();

  lower = lower.replace(/\s+/g, ' ');

  for (const [keyword, mealName] of Object.entries(MEAL_TYPE_PATTERNS)) {
    if (lower === keyword || lower.startsWith(keyword)) {
      return mealName;
    }
  }
  return null;
}

/**
 * Check if string is a time
 */
function isTime(str) {
  if (!str) return false;
  const s = str.trim();
  return /^\d{1,2}[.:]\d{2}\s*(am|pm)?$/i.test(s) ||
         /^\d{1,2}\s*(am|pm)$/i.test(s) ||
         /^\d{1,2}[.:]\d{2}$/i.test(s);
}

/**
 * Check if this is a header row
 */
function isHeaderRow(cells) {
  if (!cells || cells.length < 3) return false;
  const cellsLower = cells.map(c => (c || '').toLowerCase().trim());
  
  const headerKeywords = ['meal', 'time', 'menu', 'ingredients', 'amount'];
  let matchCount = 0;
  
  for (const cell of cellsLower) {
    if (headerKeywords.some(keyword => cell === keyword || cell.includes(keyword))) {
      matchCount++;
    }
  }
  
  return matchCount >= 2;
}

/**
 * MEAL PLAN PARSER - Uses HTML tables
 */
function parseMealPlanFromHtml(html, text, result) {
  result.addLog('▶ MEAL PLAN (HTML Table Extraction)', 'info');
  
  const mealPlan = [];
  const tables = extractTablesFromHtml(html);
  
  result.addLog(`  Found ${tables.length} tables in HTML`, 'info');
  
  let currentDayNumber = 0;
  
  for (let tableIdx = 0; tableIdx < tables.length; tableIdx++) {
    const tableRows = tables[tableIdx];
    
    if (tableRows.length < 2) continue;
    
    let hasHeader = isHeaderRow(tableRows[0]);
    let startRow = hasHeader ? 1 : 0;
    
    const firstDataRow = tableRows[startRow];
    if (!firstDataRow || firstDataRow.length < 3) continue;
    
    const firstCellMealType = detectMealType(firstDataRow[0]);
    if (!firstCellMealType && !hasHeader) {
      continue;
    }
    
    currentDayNumber++;
    result.addLog(`  Processing table ${tableIdx + 1} as Day ${currentDayNumber}`, 'info');
    
    const dayData = {
      dayNumber: currentDayNumber,
      meals: []
    };
    
    let currentMealType = '';
    let currentMeal = null;
    
    for (let rowIdx = startRow; rowIdx < tableRows.length; rowIdx++) {
      const cells = tableRows[rowIdx];
      
      if (!cells || cells.length < 3) continue;
      
      while (cells.length < 5) {
        cells.push('');
      }
      
      let [col1, col2, col3, col4, col5] = cells.map(c => (c || '').trim());
      
      const detectedMealType = detectMealType(col1);
      
      if (detectedMealType) {
        if (currentMeal && currentMeal.items.length > 0) {
          dayData.meals.push(currentMeal);
        }
        
        currentMealType = detectedMealType;
        currentMeal = {
          mealType: currentMealType,
          items: []
        };
        
        const time = isTime(col2) ? col2 : '';
        const menu = col3;
        const ingredient = col4;
        const amount = col5;
        
        if (time || menu || ingredient || amount) {
          currentMeal.items.push({ time, menu, ingredient, amount });
        }
      } else if (currentMeal) {
        let time = '';
        let menu = '';
        let ingredient = '';
        let amount = '';
        
        if (col1 === '' || col1 === '-') {
          time = isTime(col2) ? col2 : '';
          menu = col3;
          ingredient = col4;
          amount = col5;
        } else if (isTime(col1)) {
          time = col1;
          menu = col2;
          ingredient = col3;
          amount = col4;
        } else {
          if (isTime(col2)) {
            time = col2;
            menu = col3;
            ingredient = col4;
            amount = col5;
          } else {
            menu = col2 || col1;
            ingredient = col3 || col2;
            amount = col4 || col3;
          }
        }
        
        if (time || menu || ingredient || amount) {
          currentMeal.items.push({ time, menu, ingredient, amount });
        }
      }
    }
    
    if (currentMeal && currentMeal.items.length > 0) {
      dayData.meals.push(currentMeal);
    }
    
    const totalItems = dayData.meals.reduce((sum, m) => sum + m.items.length, 0);
    result.addLog(`    Day ${dayData.dayNumber}: ${dayData.meals.length} meals, ${totalItems} items`, 
                  dayData.meals.length > 0 ? 'success' : 'warning');
    
    if (dayData.meals.length > 0) {
      mealPlan.push(dayData);
    }
  }
  
  if (mealPlan.length === 0) {
    result.addLog('  No HTML tables found, falling back to text parsing', 'warning');
    return parseMealPlanFromText(text, result);
  }
  
  const totalMeals = mealPlan.reduce((sum, d) => sum + d.meals.length, 0);
  const totalItems = mealPlan.reduce((sum, d) => 
    sum + d.meals.reduce((s, m) => s + m.items.length, 0), 0);
  
  result.addField('mealPlan', mealPlan, 'Meal Plan Tables (HTML)', mealPlan.length > 0 ? 95 : 0);
  result.addLog(`  TOTAL: ${mealPlan.length} days, ${totalMeals} meals, ${totalItems} items`, 'success');
  
  const menuItems = new Set();
  for (const day of mealPlan) {
    for (const meal of day.meals) {
      for (const item of meal.items) {
        if (item.menu && item.menu.length > 2) {
          menuItems.add(item.menu.toLowerCase().trim());
        }
      }
    }
  }
  result.addField('uniqueMenuItems', Array.from(menuItems), 'Extracted menus', menuItems.size > 0 ? 85 : 0);
  
  return mealPlan;
}

/**
 * Fallback: Parse meal plan from raw text
 */
function parseMealPlanFromText(text, result) {
  result.addLog('  Using text-based parsing (fallback)', 'info');
  
  const mealPlan = [];
  const dayMatches = [...text.matchAll(/Day\s*(\d+)/gi)];
  
  const recommendationsStart = text.search(/Recomm[eo]ndations?\s*:?/i);
  const mealPlanEndPos = recommendationsStart !== -1 ? recommendationsStart : text.length;
  
  for (let i = 0; i < dayMatches.length; i++) {
    const dayNum = parseInt(dayMatches[i][1]);
    const dayStartPos = dayMatches[i].index;
    const dayEndPos = i < dayMatches.length - 1 ? dayMatches[i + 1].index : mealPlanEndPos;
    
    const dayContent = text.substring(dayStartPos, dayEndPos);
    const lines = dayContent.split('\n');
    
    const dayData = { dayNumber: dayNum, meals: [] };
    let currentMeal = null;
    
    for (const line of lines) {
      const trimmedLine = line.trim();
      if (!trimmedLine) continue;
      if (trimmedLine.match(/^(Meal|Time|Menu|Ingredients?|Amount)$/i)) continue;
      if (trimmedLine.match(/^Day\s*\d+/i)) continue;
      
      let columns = line.includes('\t') ? line.split('\t') : line.split(/\s{2,}/);
      columns = columns.map(c => c.trim());
      while (columns.length < 5) columns.push('');
      
      let [col1, col2, col3, col4, col5] = columns;
      const detectedMealType = detectMealType(col1);
      
      if (detectedMealType) {
        if (currentMeal && currentMeal.items.length > 0) {
          dayData.meals.push(currentMeal);
        }
        currentMeal = { mealType: detectedMealType, items: [] };
        
        const time = isTime(col2) ? col2 : '';
        const menu = isTime(col2) ? col3 : col2;
        const ingredient = isTime(col2) ? col4 : col3;
        const amount = isTime(col2) ? col5 : col4;
        
        if (time || menu || ingredient || amount) {
          currentMeal.items.push({ time, menu, ingredient, amount });
        }
      } else if (currentMeal) {
        let time = '', menu = '', ingredient = '', amount = '';
        
        if (isTime(col1)) {
          time = col1; menu = col2; ingredient = col3; amount = col4;
        } else if (isTime(col2)) {
          time = col2; menu = col3; ingredient = col4; amount = col5;
        } else if (col1 === '' || col1 === '-') {
          menu = col3; ingredient = col4; amount = col5;
        } else {
          menu = col1; ingredient = col2; amount = col3;
        }
        
        if (time || menu || ingredient || amount) {
          currentMeal.items.push({ time, menu, ingredient, amount });
        }
      }
    }
    
    if (currentMeal && currentMeal.items.length > 0) {
      dayData.meals.push(currentMeal);
    }
    
    if (dayData.meals.length > 0) {
      mealPlan.push(dayData);
    }
  }
  
  result.addField('mealPlan', mealPlan, 'Meal Plan (Text fallback)', mealPlan.length > 0 ? 75 : 0);
  return mealPlan;
}

/**
 * Parse Recommendations
 */
function parseRecommendations(text, result) {
  result.addLog('▶ RECOMMENDATIONS', 'info');
  
  const recommendations = [];
  
  // Find recommendations section
  const startMatch = text.match(/Recomm[eo]ndations?\s*:?/i);
  
  if (!startMatch) {
    result.addField('recommendations', [], null, 0);
    result.addLog('  No recommendations section found', 'warning');
    return;
  }
  
  // Extract section until next major heading
  let section = text.substring(startMatch.index + startMatch[0].length);
  const endMatch = section.match(/\n(Grocery\s*list|Notes?|Additional|Recipes?)\n/i);
  if (endMatch) {
    section = section.substring(0, endMatch.index);
  }
  
  const lines = section.split('\n');
  let currentRecommendation = '';
  
  for (const line of lines) {
    let cleanLine = line.trim();
    
    // Skip empty lines
    if (!cleanLine) {
      if (currentRecommendation) {
        recommendations.push(currentRecommendation.trim());
        currentRecommendation = '';
      }
      continue;
    }
    
    // Skip if this is a section header
    if (cleanLine.match(/^(Grocery|Food|Recipes|Notes)/i)) {
      break;
    }
    
    // Remove bullet points and numbering
    cleanLine = cleanLine.replace(/^[•\*\-►▪○●]\s*/, '');
    cleanLine = cleanLine.replace(/^\d+[\.)]\s*/, '');
    cleanLine = cleanLine.trim();
    
    // Skip if too short (likely not a real recommendation)
    if (cleanLine.length < 10) continue;
    
    // Check if this is a continuation (indented line starting with >, or just continuation text)
    if (line.match(/^\s{2,}/) || line.match(/^\s*>/)) {
      // This is a continuation of previous recommendation
      if (currentRecommendation) {
        currentRecommendation += ' ' + cleanLine.replace(/^>\s*/, '');
      } else {
        currentRecommendation = cleanLine.replace(/^>\s*/, '');
      }
    } else {
      // This is a new recommendation
      if (currentRecommendation) {
        recommendations.push(currentRecommendation.trim());
      }
      currentRecommendation = cleanLine;
    }
  }
  
  // Don't forget the last one
  if (currentRecommendation && currentRecommendation.length >= 10) {
    recommendations.push(currentRecommendation.trim());
  }
  
  // Remove duplicates while preserving order
  const uniqueRecommendations = [...new Set(recommendations)];
  
  // NO LIMIT - Return ALL recommendations
  result.addField('recommendations', uniqueRecommendations, 'Recommendations', uniqueRecommendations.length > 0 ? 85 : 0);
  result.addLog(`  ✓ ${uniqueRecommendations.length} recommendations extracted (ALL)`, 'success');
}

/**
 * Parse Grocery List
 */
/**
 * Parse Grocery List - COMPLETE VERSION WITH HTML TABLE SUPPORT
 * Handles: Food categories | Ingredients | Amount
 * Extracts ALL items even without amounts
 */
function parseGroceryList(text, html, result) {
  result.addLog('▶ GROCERY LIST', 'info');
  
  const groceryList = {
    cereals: [], 
    pulses: [], 
    fruits: [], 
    vegetables: [],
    nutsAndOilSeeds: [], 
    dairyProducts: [], 
    miscellaneous: []
  };
  
  // Try HTML table extraction first (more accurate)
  const htmlResult = extractGroceryFromHtml(html, result);
  if (htmlResult.success) {
    const total = Object.values(htmlResult.groceryList).reduce((s, a) => s + a.length, 0);
    result.addField('groceryList', htmlResult.groceryList, 'Grocery List (HTML)', total > 0 ? 90 : 0);
    result.addLog(`  TOTAL: ${total} items extracted from HTML`, total > 0 ? 'success' : 'warning');
    return;
  }
  
  // Fallback to text extraction
  result.addLog('  HTML extraction failed, using text extraction', 'warning');
  const textResult = extractGroceryFromText(text, result);
  const total = Object.values(textResult).reduce((s, a) => s + a.length, 0);
  result.addField('groceryList', textResult, 'Grocery List (Text)', total > 0 ? 75 : 0);
  result.addLog(`  TOTAL: ${total} items extracted from text`, total > 0 ? 'success' : 'warning');
}

/**
 * Extract grocery list from HTML table
 */
function extractGroceryFromHtml(html, result) {
  const groceryList = {
    cereals: [], 
    pulses: [], 
    fruits: [], 
    vegetables: [],
    nutsAndOilSeeds: [], 
    dairyProducts: [], 
    miscellaneous: []
  };
  
  // Category name mapping (case-insensitive)
  const categoryMap = {
    'cereals': 'cereals',
    'cereal': 'cereals',
    'pulses': 'pulses',
    'pulse': 'pulses',
    'fruits': 'fruits',
    'fruit': 'fruits',
    'vegetables': 'vegetables',
    'vegetable': 'vegetables',
    'nuts and oil seeds': 'nutsAndOilSeeds',
    'nuts and oil seed': 'nutsAndOilSeeds',
    'milk and dairy products': 'dairyProducts',
    'milk and dairy product': 'dairyProducts',
    'dairy products': 'dairyProducts',
    'dairy': 'dairyProducts',
    'miscellaneous': 'miscellaneous'
  };
  
  // Extract all tables from HTML
  const tables = extractTablesFromHtml(html);
  
  if (tables.length === 0) {
    return { success: false, groceryList };
  }
  
  // Find the grocery list table (contains "Grocery list" or has food categories)
  let groceryTable = null;
  for (const table of tables) {
    if (table.length === 0) continue;
    
    const firstFewRows = table.slice(0, 3).map(row => row.join(' ').toLowerCase()).join(' ');
    
    if (firstFewRows.includes('grocery') || 
        firstFewRows.includes('food categories') || 
        (firstFewRows.includes('cereals') && firstFewRows.includes('ingredients'))) {
      groceryTable = table;
      result.addLog(`  Found grocery table with ${table.length} rows`, 'info');
      break;
    }
  }
  
  if (!groceryTable) {
    return { success: false, groceryList };
  }
  
  // Process table rows
  let currentCategory = null;
  let isFirstRow = true;
  
  for (let i = 0; i < groceryTable.length; i++) {
    const row = groceryTable[i];
    if (row.length === 0) continue;
    
    // Get cell values (handle tables with 2 or 3 columns)
    let col1 = (row[0] || '').trim();
    let col2 = (row[1] || '').trim();
    let col3 = (row[2] || '').trim();
    
    const rowLower = [col1, col2, col3].join(' ').toLowerCase();
    
    // Skip header row
    if (isFirstRow || rowLower.includes('food categories') || 
        (rowLower.includes('ingredients') && rowLower.includes('amount'))) {
      isFirstRow = false;
      continue;
    }
    
    // Skip empty rows
    if (!col1 && !col2 && !col3) continue;
    
    // Check if col1 is a category name
    const col1Lower = col1.toLowerCase();
    let foundCategory = false;
    
    for (const [key, value] of Object.entries(categoryMap)) {
      if (col1Lower === key) {
        currentCategory = value;
        foundCategory = true;
        result.addLog(`    Category: ${col1}`, 'info');
        break;
      }
    }
    
    if (foundCategory) {
      // Check if there's an ingredient in col2 (same row as category - merged cell case)
      if (col2 && col2.length > 0 && !categoryMap[col2.toLowerCase()]) {
        const ingredient = col2;
        const amount = col3 || '';
        
        if (amount && amount.length > 0) {
          groceryList[currentCategory].push(`${ingredient} - ${amount}`);
        } else {
          groceryList[currentCategory].push(ingredient);
        }
      }
      continue;
    }
    
    // This is an ingredient row
    if (!currentCategory) continue;
    
    // Determine ingredient and amount based on cell positions
    let ingredient = '';
    let amount = '';
    
    // Case 1: col1 is empty (merged category cell), ingredient in col2
    if (!col1 || col1.length === 0) {
      ingredient = col2;
      amount = col3 || '';
    }
    // Case 2: col1 has ingredient (new row under category)
    else if (col1 && !categoryMap[col1.toLowerCase()]) {
      ingredient = col1;
      amount = col2 || '';
    }
    // Case 3: col2 has ingredient (col1 might be category repeated or empty)
    else {
      ingredient = col2;
      amount = col3 || '';
    }
    
    // Clean up ingredient
    ingredient = ingredient.trim();
    amount = amount.trim();
    
    // Skip if no ingredient
    if (!ingredient || ingredient.length === 0) continue;
    
    // Skip if ingredient is actually a category name
    if (categoryMap[ingredient.toLowerCase()]) continue;
    
    // Skip column headers
    if (ingredient.match(/^(food\s*categories?|ingredients?|amount)$/i)) continue;
    
    // Add to grocery list
    if (amount && amount.length > 0) {
      groceryList[currentCategory].push(`${ingredient} - ${amount}`);
    } else {
      // Add ingredient even without amount
      groceryList[currentCategory].push(ingredient);
    }
  }
  
  // Log results
  let totalItems = 0;
  for (const [category, items] of Object.entries(groceryList)) {
    if (items.length > 0) {
      result.addLog(`    ✓ ${category}: ${items.length} items`, 'success');
      totalItems += items.length;
    }
  }
  
  return { success: totalItems > 0, groceryList };
}

/**
 * Extract grocery list from plain text (fallback)
 */
function extractGroceryFromText(text, result) {
  const groceryList = {
    cereals: [], 
    pulses: [], 
    fruits: [], 
    vegetables: [],
    nutsAndOilSeeds: [], 
    dairyProducts: [], 
    miscellaneous: []
  };
  
  const categoryMap = {
    'cereals': 'cereals',
    'cereal': 'cereals',
    'pulses': 'pulses',
    'pulse': 'pulses',
    'fruits': 'fruits',
    'fruit': 'fruits',
    'vegetables': 'vegetables',
    'vegetable': 'vegetables',
    'nuts and oil seeds': 'nutsAndOilSeeds',
    'milk and dairy products': 'dairyProducts',
    'dairy products': 'dairyProducts',
    'miscellaneous': 'miscellaneous'
  };
  
  // Find grocery section
  const startMatch = text.match(/Grocery\s*list/i);
  if (!startMatch) {
    return groceryList;
  }
  
  let section = text.substring(startMatch.index);
  const endMatch = section.match(/\n(Recipes?|Notes?|Additional)\n/i);
  if (endMatch) {
    section = section.substring(0, endMatch.index);
  }
  
  const lines = section.split('\n');
  let currentCategory = null;
  
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.length < 2) continue;
    
    // Skip headers
    if (trimmed.match(/^(food\s*categories?|ingredients?|amount|grocery\s*list)$/i)) continue;
    
    // Check for category
    const lowerTrimmed = trimmed.toLowerCase();
    let isCategory = false;
    
    for (const [key, value] of Object.entries(categoryMap)) {
      if (lowerTrimmed === key) {
        currentCategory = value;
        isCategory = true;
        break;
      }
    }
    
    if (isCategory) continue;
    if (!currentCategory) continue;
    
    // Parse ingredient line
    let parts;
    if (line.includes('\t')) {
      parts = line.split('\t').map(p => p.trim()).filter(p => p);
    } else {
      parts = line.split(/\s{2,}/).map(p => p.trim()).filter(p => p);
    }
    
    if (parts.length === 0) continue;
    
    const ingredient = parts[0];
    const amount = parts.length > 1 ? parts[1] : '';
    
    // Skip if ingredient is category
    if (categoryMap[ingredient.toLowerCase()]) continue;
    
    // Add to list
    if (amount) {
      groceryList[currentCategory].push(`${ingredient} - ${amount}`);
    } else {
      groceryList[currentCategory].push(ingredient);
    }
  }
  
  return groceryList;
}

/**
 * Parse Recipes from document
 */
function parseRecipes(text, result) {
  result.addLog('▶ RECIPES', 'info');
  
  const recipes = [];
  const startMatch = text.match(/\nRecipes?\n/i);
  
  if (!startMatch) {
    const recipePatterns = [/Chickpea\s*salad/i, /Sassy\s*water/i, /Tomato\s*soup/i, /Vegetable\s*soup/i];
    for (const pattern of recipePatterns) {
      const match = text.match(pattern);
      if (match) recipes.push(match[0]);
    }
    result.addField('recipes', recipes, 'Recipes', recipes.length > 0 ? 70 : 0);
    return;
  }
  
  const section = text.substring(startMatch.index);
  const recipeHeaderRegex = /\n([A-Z][a-zA-Z\s]+(?:salad|soup|curry|water|paneer|shake|smoothie)?)\s*\n(?:Method|Ingredients|For\s+The)/gi;
  
  let match;
  while ((match = recipeHeaderRegex.exec(section)) !== null) {
    const recipeName = match[1].trim();
    if (recipeName.length > 3 && recipeName.length < 50) {
      recipes.push(recipeName);
    }
  }
  
  result.addField('recipes', recipes, 'Recipes', recipes.length > 0 ? 75 : 0);
  result.addLog(`  ✓ ${recipes.length} recipes found`, 'success');
}

/**
 * Match menu items with stored recipes
 */
export function matchRecipesToMenu(mealPlan, storedRecipes) {
  const matches = [];
  if (!mealPlan || !storedRecipes) return matches;
  
  const recipeMap = new Map();
  for (const recipe of storedRecipes) {
    recipeMap.set(recipe.name.toLowerCase().trim(), recipe);
  }
  
  for (const day of mealPlan) {
    for (const meal of day.meals) {
      for (const item of meal.items) {
        if (item.menu) {
          const menuLower = item.menu.toLowerCase().trim();
          
          if (recipeMap.has(menuLower)) {
            matches.push({
              dayNumber: day.dayNumber,
              mealType: meal.mealType,
              menuItem: item.menu,
              recipe: recipeMap.get(menuLower)
            });
          } else {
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
    }
  }
  
  return matches;
}

/**
 * MAIN: Parse Diet Plan
 */
export async function parseDietPlan(file, storedRecipes = []) {
  const result = new ExtractionResult();
  
  result.addLog('════════════════════════════════════════════════════════════', 'info');
  result.addLog(`📄 PARSING DIET PLAN: ${file.name}`, 'info');
  result.addLog('════════════════════════════════════════════════════════════', 'info');
  
  try {
    const { text, html } = await readDocxFile(file);
    result.rawText = text;
    result.rawHtml = html;
    result.addLog(`Document: ${text.length} chars (text), ${html.length} chars (HTML)`, 'success');
    
    result.addField('fileName', file.name, 'File', 100);
    
    parseClientProfile(text, result);
    parsePatientProfile(text, result);
    parseNutritionalRequirements(text, result);
    parseMealPlanFromHtml(html, text, result);
    parseRecommendations(text, result);
    parseGroceryList(text, html, result);
    parseRecipes(text, result);
    
    if (storedRecipes.length > 0) {
      const mealPlan = result.fields.mealPlan?.value || [];
      const recipeMatches = matchRecipesToMenu(mealPlan, storedRecipes);
      result.addField('recipeMatches', recipeMatches, 'Recipe Matching', recipeMatches.length > 0 ? 85 : 0);
      result.addLog(`  ✓ ${recipeMatches.length} recipe matches found`, 'success');
    }
    
    result.addField('parsedAt', new Date().toISOString(), 'System', 100);
    
    result.addLog('════════════════════════════════════════════════════════════', 'info');
    result.addLog(`✅ COMPLETE: ${result.getCompleteness()}%`, 'success');
    
  } catch (error) {
    result.addError(`Parse error: ${error.message}`);
  }
  
  return result;
}

/**
 * Parse all user files - UPDATED to use CIF for personal info
 */
export async function parseUserFiles(userData, onLog, storedRecipes = []) {
  const { folderName, dietPlans, cifFile, ethnicity } = userData; // ADD: Extract ethnicity
  
  const userResult = {
    userId: folderName,
    patientInfo: null,
    cifResult: null,
    dietPlanResults: [],
    recipeMatches: [],
    summary: {
      totalFiles: dietPlans?.length || 0,
      hasCIF: !!cifFile,
      successfulParsed: 0,
      failedParsed: 0,
      warnings: [],
      errors: []
    }
  };
  
  onLog?.(`[${folderName}] Parsing ${userResult.summary.totalFiles} diet plans...`);
  if (ethnicity) {
    onLog?.(`[${folderName}] 🌍 Ethnicity: ${ethnicity}`); // NEW: Log ethnicity
  }
  
  // ===== PARSE CIF FILE FIRST (for personal info) =====
  if (cifFile) {
    onLog?.(`[${folderName}] 📋 Parsing CIF: ${cifFile.name}`);
    
    try {
      const cifResult = await parseCIF(cifFile);
      userResult.cifResult = cifResult;
      
      // Extract patient info from CIF
      userResult.patientInfo = {
        // Basic Info
        fullName: cifResult.fields.fullName?.value || '',
        clientName: cifResult.fields.fullName?.value || '',
        dateOfBirth: cifResult.fields.dateOfBirth?.value || '',
        phone: cifResult.fields.phone?.value || '',
        alternatePhone: cifResult.fields.alternatePhone?.value || '',
        email: cifResult.fields.email?.value || '',
        gender: cifResult.fields.gender?.value || '',
        sex: cifResult.fields.gender?.value || '',
        height: cifResult.fields.height?.value || '',
        heightUnit: cifResult.fields.heightUnit?.value || 'ft',
        weight: cifResult.fields.weight?.value || '',
        ethnicity: ethnicity || '', // ADD THIS LINE
        address: cifResult.fields.address?.value || '',
        country: cifResult.fields.country?.value || '',
        referralSource: cifResult.fields.referralSource?.value || '',
        
        // Activity & Lifestyle
        activityLevel: cifResult.fields.activityLevel?.value || '',
        activity: cifResult.fields.activityLevel?.value || '',
        sleepHours: cifResult.fields.sleepHours?.value || '',
        waterIntake: cifResult.fields.waterIntake?.value || '',
        waterSource: cifResult.fields.waterSource?.value || '',
        exercise: cifResult.fields.exercise?.value || '',
        exerciseFrequency: cifResult.fields.exerciseFrequency?.value || '',
        workPhysicallyDemanding: cifResult.fields.workPhysicallyDemanding?.value || '',
        
        // Health
        mainHealthConcerns: cifResult.fields.mainHealthConcerns?.value || '',
        problemCase: cifResult.fields.mainHealthConcerns?.value || '',
        complaints: cifResult.fields.complaints?.value || [],
        diagnosedConditions: cifResult.fields.diagnosedConditions?.value || '',
        currentMedications: cifResult.fields.currentMedications?.value || '',
        currentSupplements: cifResult.fields.currentSupplements?.value || '',
        antibioticsTaken: cifResult.fields.antibioticsTaken?.value || '',
        familyHistory: cifResult.fields.familyHistory?.value || '',
        allergies: cifResult.fields.allergies?.value || '',
        
        // Diet & Habits
        dietaryRestrictions: cifResult.fields.dietaryRestrictions?.value || '',
        foodHabits: cifResult.fields.dietaryRestrictions?.value || '',
        foodCravings: cifResult.fields.foodCravings?.value || '',
        foodsNotWillingToGiveUp: cifResult.fields.foodsNotWillingToGiveUp?.value || '',
        foodAddictions: cifResult.fields.foodAddictions?.value || '',
        caffeinated: cifResult.fields.caffeinated?.value || '',
        artificialSweeteners: cifResult.fields.artificialSweeteners?.value || '',
        mealTimings: cifResult.fields.mealTimings?.value || {},
        bowelMovements: cifResult.fields.bowelMovements?.value || '',
        
        // Habits
        smoking: cifResult.fields.smoking?.value || '',
        alcohol: cifResult.fields.alcohol?.value || '',
        alcoholFrequency: cifResult.fields.alcoholFrequency?.value || '',
        recreationalDrugs: cifResult.fields.recreationalDrugs?.value || '',
        
        // Emotional
        eatMoreOrLessStress: cifResult.fields.eatMoreOrLessStress?.value || '',
        eatWhenEmotional: cifResult.fields.eatWhenEmotional?.value || '',
        stressLevel: cifResult.fields.stressLevel?.value || '',
        eatingDisorder: cifResult.fields.eatingDisorder?.value || '',
        energyLevelChanges: cifResult.fields.energyLevelChanges?.value || '',
        
        // Medical
        surgeries: cifResult.fields.surgeries?.value || '',
        hasChildren: cifResult.fields.hasChildren?.value || '',
        childrenCount: cifResult.fields.childrenCount?.value || '',
        
        // Women Only
        pmsSymptoms: cifResult.fields.pmsSymptoms?.value || '',
        periodType: cifResult.fields.periodType?.value || '',
        periodDuration: cifResult.fields.periodDuration?.value || '',
        cravingsBeforePeriod: cifResult.fields.cravingsBeforePeriod?.value || '',
        acneBeforePeriod: cifResult.fields.acneBeforePeriod?.value || '',
        menopausalSymptoms: cifResult.fields.menopausalSymptoms?.value || '',
        postMenopause: cifResult.fields.postMenopause?.value || '',
        menstrualCyclesPerYear: cifResult.fields.menstrualCyclesPerYear?.value || '',
        birthControl: cifResult.fields.birthControl?.value || '',
        birthControlYears: cifResult.fields.birthControlYears?.value || '',
        hormoneReplacement: cifResult.fields.hormoneReplacement?.value || '',
        givenBirth: cifResult.fields.givenBirth?.value || '',
        birthCount: cifResult.fields.birthCount?.value || '',
        miscarriage: cifResult.fields.miscarriage?.value || '',
        miscarriageCount: cifResult.fields.miscarriageCount?.value || '',
        melasma: cifResult.fields.melasma?.value || '',
        
        // Expectations
        visitExpectations: cifResult.fields.visitExpectations?.value || '',
        pastProgramsSuccess: cifResult.fields.pastProgramsSuccess?.value || '',
        specificGoals: cifResult.fields.specificGoals?.value || '',
        additionalComments: cifResult.fields.additionalComments?.value || '',
        
        // Family (default to Single — user can edit in preview)
familyType: 'Single',
linkedToUserId: '',
familyRelation: '',
isPrimaryMember: true,

        // Diet dates - will be filled from diet plans
        dietStartDate: '',
        dietEndDate: '',
        nutritionalRequirements: {}
      };
      
      onLog?.(`[${folderName}] ✓ CIF parsed: ${userResult.patientInfo.fullName || 'Unknown'}`);
      onLog?.(`[${folderName}]   Phone: ${userResult.patientInfo.phone || '-'}, Email: ${userResult.patientInfo.email || '-'}`);
      onLog?.(`[${folderName}]   DOB: ${userResult.patientInfo.dateOfBirth || '-'}, Gender: ${userResult.patientInfo.gender || '-'}`);
      
    } catch (error) {
      userResult.summary.errors.push(`CIF: ${error.message}`);
      onLog?.(`[${folderName}] ✗ CIF parse error: ${error.message}`);
    }
  } else {
    onLog?.(`[${folderName}] ⚠️ No CIF file found - will use diet plan data for basic info`);
    userResult.summary.warnings.push('No CIF file found');
  }
  
  // ===== PARSE DIET PLANS =====
  for (let i = 0; i < (dietPlans || []).length; i++) {
    const dietFile = dietPlans[i];
    onLog?.(`[${folderName}] Parsing: ${dietFile.name}`);
    
    try {
      const dietResult = await parseDietPlan(dietFile, storedRecipes);
      userResult.dietPlanResults.push(dietResult);
      userResult.summary.successfulParsed++;
      
      if (dietResult.fields.recipeMatches?.value) {
        userResult.recipeMatches.push(...dietResult.fields.recipeMatches.value);
      }
      
      const dayCount = dietResult.fields.mealPlan?.value?.length || 0;
      const mealCount = (dietResult.fields.mealPlan?.value || []).reduce((s, d) => s + d.meals.length, 0);
      const itemCount = (dietResult.fields.mealPlan?.value || []).reduce((s, d) => 
        s + d.meals.reduce((ss, m) => ss + m.items.length, 0), 0);
      
      onLog?.(`[${folderName}] ✓ ${dietFile.name}: ${dayCount} days, ${mealCount} meals, ${itemCount} rows`);
      
    } catch (error) {
      userResult.summary.failedParsed++;
      userResult.summary.errors.push(`${dietFile.name}: ${error.message}`);
      onLog?.(`[${folderName}] ✗ ${dietFile.name}: ${error.message}`);
    }
  }
  
  // ===== EXTRACT DATES FROM DIET PLANS =====
// ===== EXTRACT DATES FROM DIET PLANS =====
const firstDiet = userResult.dietPlanResults[0];
const lastDiet = userResult.dietPlanResults[userResult.dietPlanResults.length - 1];

if (firstDiet) {
  const startDate = firstDiet.fields.dietStartDate?.value || '';
  const endDate = lastDiet?.fields.dietEndDate?.value || '';
  
  if (userResult.patientInfo) {
    userResult.patientInfo.dietStartDate = startDate;
    userResult.patientInfo.dietEndDate = endDate;
    userResult.patientInfo.nutritionalRequirements = firstDiet.fields.nutritionalRequirements?.value || {};
  }
  
  onLog?.(`[${folderName}] Diet Dates: Start: ${startDate}, End: ${endDate}`);
}
  
  // If no CIF, use diet plan data for basic info (fallback)
  if (!userResult.patientInfo && firstDiet?.fields.patientProfile?.extracted) {
    userResult.patientInfo = {
      clientName: firstDiet.fields.clientName?.value || '',
      fullName: firstDiet.fields.clientName?.value || '',
      age: firstDiet.fields.age?.value || '',
      sex: firstDiet.fields.sex?.value || '',
      gender: firstDiet.fields.sex?.value || '',
      occupation: firstDiet.fields.occupation?.value || '',
      foodHabits: firstDiet.fields.foodHabits?.value || '',
      dietaryRestrictions: firstDiet.fields.foodHabits?.value || '',
      activity: firstDiet.fields.activity?.value || '',
      activityLevel: firstDiet.fields.activity?.value || '',
      height: firstDiet.fields.height?.value || '',
      weight: firstDiet.fields.weight?.value || '',
      problemCase: firstDiet.fields.problemCase?.value || '',
      mainHealthConcerns: firstDiet.fields.problemCase?.value || '',
      nutritionalRequirements: firstDiet.fields.nutritionalRequirements?.value || {},
      dietStartDate: firstDiet.fields.dietStartDate?.value || '',
      ethnicity: ethnicity || '', // ADD THIS LINE
      familyType: 'Single',
linkedToUserId: '',
familyRelation: '',
isPrimaryMember: true,
      dietEndDate: lastDiet?.fields.dietEndDate?.value || ''
    };
    
    onLog?.(`[${folderName}] Patient (from diet plan): ${userResult.patientInfo.clientName}`);
  }

    // If patientInfo exists but ethnicity wasn't set, add it
  if (userResult.patientInfo && !userResult.patientInfo.ethnicity) {
    userResult.patientInfo.ethnicity = ethnicity || ''; // ADD THIS LINE
  }

  
  onLog?.(`[${folderName}] Complete: ${userResult.summary.successfulParsed}/${userResult.summary.totalFiles}`);
  
  return userResult;
}

export { ExtractionResult };
export default { readDocxFile, parseDietPlan, parseCIF, parseUserFiles, matchRecipesToMenu, ExtractionResult };