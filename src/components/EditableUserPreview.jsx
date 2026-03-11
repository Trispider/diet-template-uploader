/**
 * EditableUserPreview
 * Every extracted field is editable. Draft saved to Firebase bulkUploadDrafts.
 */
import React, { useState, useCallback } from 'react';
import { saveDraft } from '../services/bulkDraftService';

const th = {
  primary: '#6366f1', primaryDark: '#4f46e5',
  success: '#10b981', successLight: '#d1fae5',
  warning: '#f59e0b', warningLight: '#fef3c7',
  error: '#ef4444', errorLight: '#fee2e2',
  info: '#3b82f6', infoLight: '#dbeafe',
  gray50: '#f9fafb', gray100: '#f3f4f6', gray200: '#e5e7eb',
  gray300: '#d1d5db', gray400: '#9ca3af', gray500: '#6b7280',
  gray600: '#4b5563', gray700: '#374151', gray900: '#111827',
};

/* ─── tiny reusable pieces ─── */

const F = ({ label, value, onChange, multi = false, half = false }) => (
  <div style={{ gridColumn: half ? 'span 1' : 'span 1' }}>
    <div style={{ fontSize: '10px', fontWeight: '700', color: th.gray500, textTransform: 'uppercase', marginBottom: '4px', letterSpacing: '.4px' }}>{label}</div>
    {multi
      ? <textarea rows={3} value={value ?? ''} onChange={e => onChange(e.target.value)}
          style={{ width: '100%', padding: '7px 10px', border: `1px solid ${th.gray300}`, borderRadius: '6px', fontSize: '13px', fontFamily: 'inherit', resize: 'vertical', boxSizing: 'border-box' }} />
      : <input value={value ?? ''} onChange={e => onChange(e.target.value)}
          style={{ width: '100%', padding: '7px 10px', border: `1px solid ${th.gray300}`, borderRadius: '6px', fontSize: '13px', boxSizing: 'border-box' }} />
    }
  </div>
);

const Section = ({ title, children }) => (
  <div style={{ marginBottom: '20px' }}>
    <div style={{ fontSize: '13px', fontWeight: '700', color: th.gray600, borderBottom: `2px solid ${th.gray200}`, paddingBottom: '6px', marginBottom: '12px' }}>{title}</div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: '10px' }}>
      {children}
    </div>
  </div>
);

const EditableUserPreview = ({ userId, parseResult, sessionId, isExpanded, onToggle, storedRecipes, onDataChange }) => {
  const [isEditMode, setIsEditMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState(null);
  const [saveErr, setSaveErr] = useState('');

  // Deep clone on init
  const [pi, setPi] = useState(() => JSON.parse(JSON.stringify(parseResult.patientInfo || {})));
  const [dp, setDp] = useState(() => JSON.parse(JSON.stringify(
    parseResult.dietPlanResults.map(d => d.fields)
  )));

  const hasErrors = parseResult.summary.errors.length > 0;

  /* helpers */
  const setP = useCallback((key, val) => setPi(prev => ({ ...prev, [key]: val })), []);
  const setMealTiming = useCallback((slot, subkey, val) =>
    setPi(prev => ({ ...prev, mealTimings: { ...prev.mealTimings, [slot]: { ...(prev.mealTimings?.[slot] || {}), [subkey]: val } } })), []);
  const setComplaint = useCallback((idx, val) =>
    setPi(prev => { const c = [...(prev.complaints || [])]; c[idx] = val; return { ...prev, complaints: c }; }), []);
  const addComplaint = useCallback(() =>
    setPi(prev => ({ ...prev, complaints: [...(prev.complaints || []), ''] })), []);
  const removeComplaint = useCallback(idx =>
    setPi(prev => { const c = [...(prev.complaints || [])]; c.splice(idx, 1); return { ...prev, complaints: c }; }), []);

  const setDField = useCallback((di, key, val) =>
    setDp(prev => { const n = JSON.parse(JSON.stringify(prev)); if (!n[di][key]) n[di][key] = {}; n[di][key].value = val; return n; }), []);

  const setNutrReq = useCallback((di, key, val) =>
    setDp(prev => {
      const n = JSON.parse(JSON.stringify(prev));
      if (!n[di].nutritionalRequirements) n[di].nutritionalRequirements = { value: {} };
      if (!n[di].nutritionalRequirements.value) n[di].nutritionalRequirements.value = {};
      n[di].nutritionalRequirements.value[key] = val;
      return n;
    }), []);

  const setMealItem = useCallback((di, dayI, mealI, itemI, field, val) =>
    setDp(prev => {
      const n = JSON.parse(JSON.stringify(prev));
      n[di].mealPlan.value[dayI].meals[mealI].items[itemI][field] = val;
      return n;
    }), []);

  const addMealItem = useCallback((di, dayI, mealI) =>
    setDp(prev => {
      const n = JSON.parse(JSON.stringify(prev));
      n[di].mealPlan.value[dayI].meals[mealI].items.push({ time: '', menu: '', ingredient: '', amount: '' });
      return n;
    }), []);

  const removeMealItem = useCallback((di, dayI, mealI, itemI) =>
    setDp(prev => {
      const n = JSON.parse(JSON.stringify(prev));
      n[di].mealPlan.value[dayI].meals[mealI].items.splice(itemI, 1);
      return n;
    }), []);

  const setRec = useCallback((di, ri, val) =>
    setDp(prev => { const n = JSON.parse(JSON.stringify(prev)); n[di].recommendations.value[ri] = val; return n; }), []);
  const addRec = useCallback(di =>
    setDp(prev => { const n = JSON.parse(JSON.stringify(prev)); if (!n[di].recommendations) n[di].recommendations = { value: [] }; n[di].recommendations.value.push(''); return n; }), []);
  const removeRec = useCallback((di, ri) =>
    setDp(prev => { const n = JSON.parse(JSON.stringify(prev)); n[di].recommendations.value.splice(ri, 1); return n; }), []);

  const setGrocery = useCallback((di, cat, idx, val) =>
    setDp(prev => { const n = JSON.parse(JSON.stringify(prev)); n[di].groceryList.value[cat][idx] = val; return n; }), []);
  const addGrocery = useCallback((di, cat) =>
    setDp(prev => { const n = JSON.parse(JSON.stringify(prev)); n[di].groceryList.value[cat].push(''); return n; }), []);
  const removeGrocery = useCallback((di, cat, idx) =>
    setDp(prev => { const n = JSON.parse(JSON.stringify(prev)); n[di].groceryList.value[cat].splice(idx, 1); return n; }), []);

  /* save draft */
  const handleSaveDraft = useCallback(async () => {
    setSaving(true); setSaveErr('');
    try {
      const draftData = {
        patientInfo: pi,
        dietPlanResults: parseResult.dietPlanResults.map((dr, i) => ({ ...dr, fields: { ...dr.fields, ...dp[i] } })),
        summary: parseResult.summary
      };
      await saveDraft(sessionId, userId, draftData);
      setSavedAt(new Date().toLocaleTimeString());
      onDataChange?.(userId, draftData);
    } catch (e) { setSaveErr(e.message); }
    finally { setSaving(false); }
  }, [pi, dp, parseResult, sessionId, userId, onDataChange]);

  const handleDiscard = useCallback(() => {
    setPi(JSON.parse(JSON.stringify(parseResult.patientInfo || {})));
    setDp(JSON.parse(JSON.stringify(parseResult.dietPlanResults.map(d => d.fields))));
    setIsEditMode(false);
  }, [parseResult]);

  const btn = (label, onClick, color = th.primary, disabled = false) => (
    <button onClick={onClick} disabled={disabled} style={{
      padding: '8px 16px', background: disabled ? th.gray200 : color, color: disabled ? th.gray500 : 'white',
      border: 'none', borderRadius: '8px', fontSize: '13px', fontWeight: '600',
      cursor: disabled ? 'not-allowed' : 'pointer'
    }}>{label}</button>
  );

  const GROCERY_CATS = ['cereals', 'pulses', 'fruits', 'vegetables', 'nutsAndOilSeeds', 'dairyProducts', 'miscellaneous'];
  const MEAL_SLOTS = ['breakfast', 'amSnack', 'lunch', 'afternoonSnack', 'dinner', 'nightSnack'];

  return (
    <div style={{ border: `2px solid ${isEditMode ? th.warning : th.gray200}`, borderRadius: '12px', marginBottom: '16px', overflow: 'hidden' }}>

      {/* HEADER */}
      <div style={{ padding: '14px 20px', background: hasErrors ? th.errorLight : th.successLight, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ cursor: 'pointer', flex: 1 }} onClick={onToggle}>
          <div style={{ fontWeight: '700', fontSize: '17px', color: th.gray900 }}>
            {userId}
            {isEditMode && <span style={{ marginLeft: '8px', fontSize: '11px', background: th.warningLight, color: th.warning, padding: '2px 8px', borderRadius: '4px' }}>✏️ EDIT MODE</span>}
            {savedAt && !isEditMode && <span style={{ marginLeft: '8px', fontSize: '11px', background: th.successLight, color: th.success, padding: '2px 8px', borderRadius: '4px' }}>💾 Saved {savedAt}</span>}
          </div>
          <div style={{ fontSize: '13px', color: th.gray600, marginTop: '2px' }}>
            {pi?.fullName || pi?.clientName || 'Unknown'} • {parseResult.dietPlanResults.length} plan(s)
          </div>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          {!isEditMode
            ? btn('✏️ Edit', () => setIsEditMode(true), th.warning)
            : <>
                {btn(saving ? '⏳ Saving...' : '💾 Save Draft', handleSaveDraft, th.success, saving)}
                {btn('✕ Discard', handleDiscard, th.gray500)}
              </>
          }
          <span onClick={onToggle} style={{ fontSize: '22px', cursor: 'pointer', color: th.gray500, lineHeight: 1, padding: '4px' }}>{isExpanded ? '▼' : '▶'}</span>
        </div>
      </div>

      {saveErr && <div style={{ padding: '8px 20px', background: th.errorLight, color: th.error, fontSize: '13px' }}>❌ {saveErr}</div>}

      {isExpanded && (
        <div style={{ padding: '20px', background: th.gray50 }}>

          {/* ════════════════════════════════════
              PATIENT INFO CARD
          ════════════════════════════════════ */}
          <div style={{ background: 'white', borderRadius: '10px', padding: '18px', marginBottom: '16px', border: `1px solid ${th.gray200}` }}>
            <div style={{ fontSize: '15px', fontWeight: '700', color: th.gray900, marginBottom: '16px', borderBottom: `2px solid ${th.primary}`, paddingBottom: '8px' }}>
              👤 Patient Information
            </div>

            <Section title="📋 Basic Information">
              <F label="Full Name" value={pi.fullName} onChange={v => setP('fullName', v)} />
              <F label="Date of Birth" value={pi.dateOfBirth} onChange={v => setP('dateOfBirth', v)} />
              <F label="Gender" value={pi.gender} onChange={v => setP('gender', v)} />
              <F label="Phone" value={pi.phone} onChange={v => setP('phone', v)} />
              <F label="Alternate Phone" value={pi.alternatePhone} onChange={v => setP('alternatePhone', v)} />
              <F label="Email" value={pi.email} onChange={v => setP('email', v)} />
              <F label="Height" value={pi.height} onChange={v => setP('height', v)} />
              <F label="Height Unit" value={pi.heightUnit} onChange={v => setP('heightUnit', v)} />
              <F label="Weight (kg)" value={pi.weight} onChange={v => setP('weight', v)} />
              <F label="Ethnicity" value={pi.ethnicity} onChange={v => setP('ethnicity', v)} />
              <F label="Country" value={pi.country} onChange={v => setP('country', v)} />
              <F label="Occupation" value={pi.occupation} onChange={v => setP('occupation', v)} />
              <F label="Referral Source" value={pi.referralSource} onChange={v => setP('referralSource', v)} />
              <F label="Address" value={pi.address} onChange={v => setP('address', v)} multi />
            </Section>

            <Section title="🏥 Health Concerns & History">
              <F label="Main Health Concerns" value={pi.mainHealthConcerns} onChange={v => setP('mainHealthConcerns', v)} multi />
              <F label="Diagnosed Conditions" value={pi.diagnosedConditions} onChange={v => setP('diagnosedConditions', v)} multi />
              <F label="Family History" value={pi.familyHistory} onChange={v => setP('familyHistory', v)} multi />
              <F label="Allergies" value={pi.allergies} onChange={v => setP('allergies', v)} multi />
              <F label="Current Medications" value={pi.currentMedications} onChange={v => setP('currentMedications', v)} multi />
              <F label="Current Supplements" value={pi.currentSupplements} onChange={v => setP('currentSupplements', v)} multi />
              <F label="Antibiotics Taken" value={pi.antibioticsTaken} onChange={v => setP('antibioticsTaken', v)} />
              <F label="Antibiotics Frequency" value={pi.antibioticsFrequency} onChange={v => setP('antibioticsFrequency', v)} />
            </Section>

            {/* Complaints as individual tags */}
            <div style={{ marginBottom: '20px' }}>
              <div style={{ fontSize: '13px', fontWeight: '700', color: th.gray600, borderBottom: `2px solid ${th.gray200}`, paddingBottom: '6px', marginBottom: '10px' }}>
                🤒 Complaints
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                {(pi.complaints || []).map((c, i) => (
                  isEditMode
                    ? <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <input value={c} onChange={e => setComplaint(i, e.target.value)}
                          style={{ padding: '5px 8px', border: `1px solid ${th.gray300}`, borderRadius: '6px', fontSize: '12px', width: '130px' }} />
                        <button onClick={() => removeComplaint(i)} style={{ background: th.errorLight, color: th.error, border: 'none', borderRadius: '4px', padding: '4px 8px', cursor: 'pointer', fontSize: '12px' }}>✕</button>
                      </div>
                    : <span key={i} style={{ padding: '4px 10px', background: th.infoLight, color: th.info, borderRadius: '12px', fontSize: '12px', fontWeight: '500' }}>{c}</span>
                ))}
              </div>
              {isEditMode && (
                <button onClick={addComplaint} style={{ padding: '5px 12px', background: th.infoLight, color: th.info, border: `1px dashed ${th.info}`, borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}>
                  + Add Complaint
                </button>
              )}
            </div>

            <Section title="🏃 Lifestyle">
              <F label="Activity Level" value={pi.activityLevel} onChange={v => setP('activityLevel', v)} />
              <F label="Activity Times" value={pi.activityTimes} onChange={v => setP('activityTimes', v)} />
              <F label="Work Timing" value={pi.workTiming} onChange={v => setP('workTiming', v)} />
              <F label="Work Physically Demanding" value={pi.workPhysicallyDemanding} onChange={v => setP('workPhysicallyDemanding', v)} />
              <F label="Sleep Hours" value={pi.sleepHours} onChange={v => setP('sleepHours', v)} />
              <F label="Exercise" value={pi.exercise} onChange={v => setP('exercise', v)} />
              <F label="Exercise Frequency" value={pi.exerciseFrequency} onChange={v => setP('exerciseFrequency', v)} />
              <F label="Caffeinated Beverages" value={pi.caffeinated} onChange={v => setP('caffeinated', v)} />
              <F label="Artificial Sweeteners" value={pi.artificialSweeteners} onChange={v => setP('artificialSweeteners', v)} />
              <F label="Energy Level Changes" value={pi.energyLevelChanges} onChange={v => setP('energyLevelChanges', v)} />
              <F label="Water Intake" value={pi.waterIntake} onChange={v => setP('waterIntake', v)} />
              <F label="Water Source" value={pi.waterSource} onChange={v => setP('waterSource', v)} />
            </Section>

            <Section title="🍽️ Diet & Habits">
              <F label="Dietary Restrictions" value={pi.dietaryRestrictions} onChange={v => setP('dietaryRestrictions', v)} multi />
              <F label="Food Habits" value={pi.foodHabits} onChange={v => setP('foodHabits', v)} />
              <F label="Food Cravings" value={pi.foodCravings} onChange={v => setP('foodCravings', v)} multi />
              <F label="Foods Not Willing to Give Up" value={pi.foodsNotWillingToGiveUp} onChange={v => setP('foodsNotWillingToGiveUp', v)} multi />
              <F label="Food Addictions" value={pi.foodAddictions} onChange={v => setP('foodAddictions', v)} />
              <F label="Bowel Movements" value={pi.bowelMovements} onChange={v => setP('bowelMovements', v)} />
              <F label="Bowel Movements/Day" value={pi.bowelMovementsPerDay} onChange={v => setP('bowelMovementsPerDay', v)} />
            </Section>

            <Section title="🚬 Habits">
              <F label="Smoking" value={pi.smoking} onChange={v => setP('smoking', v)} />
              <F label="Smoking Cessation Products" value={pi.smokingCessationProducts} onChange={v => setP('smokingCessationProducts', v)} />
              <F label="Alcohol" value={pi.alcohol} onChange={v => setP('alcohol', v)} />
              <F label="Alcohol Frequency" value={pi.alcoholFrequency} onChange={v => setP('alcoholFrequency', v)} />
              <F label="Recreational Drugs" value={pi.recreationalDrugs} onChange={v => setP('recreationalDrugs', v)} />
            </Section>

            {/* Meal Timings */}
            <div style={{ marginBottom: '20px' }}>
              <div style={{ fontSize: '13px', fontWeight: '700', color: th.gray600, borderBottom: `2px solid ${th.gray200}`, paddingBottom: '6px', marginBottom: '10px' }}>⏰ Meal Timings</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '10px' }}>
                {MEAL_SLOTS.map(slot => (
                  <div key={slot} style={{ padding: '10px', background: th.gray50, borderRadius: '8px', border: `1px solid ${th.gray200}` }}>
                    <div style={{ fontSize: '11px', fontWeight: '700', color: th.primary, textTransform: 'uppercase', marginBottom: '8px' }}>
                      {slot.replace(/([A-Z])/g, ' $1').trim()}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <div>
                        <div style={{ fontSize: '10px', color: th.gray500, marginBottom: '2px' }}>TIME</div>
                        <input value={pi.mealTimings?.[slot]?.time ?? ''} onChange={e => setMealTiming(slot, 'time', e.target.value)}
                          style={{ width: '100%', padding: '5px 8px', border: `1px solid ${th.gray300}`, borderRadius: '5px', fontSize: '12px', boxSizing: 'border-box' }} />
                      </div>
                      <div>
                        <div style={{ fontSize: '10px', color: th.gray500, marginBottom: '2px' }}>FOODS</div>
                        <textarea value={pi.mealTimings?.[slot]?.foods ?? ''} onChange={e => setMealTiming(slot, 'foods', e.target.value)}
                          rows={2} style={{ width: '100%', padding: '5px 8px', border: `1px solid ${th.gray300}`, borderRadius: '5px', fontSize: '12px', fontFamily: 'inherit', resize: 'vertical', boxSizing: 'border-box' }} />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <Section title="🧠 Emotional & Stress">
              <F label="Eat More/Less During Stress" value={pi.eatMoreOrLessStress} onChange={v => setP('eatMoreOrLessStress', v)} />
              <F label="Eat When Emotional" value={pi.eatWhenEmotional} onChange={v => setP('eatWhenEmotional', v)} />
              <F label="Stress Level" value={pi.stressLevel} onChange={v => setP('stressLevel', v)} />
              <F label="Eating Disorder" value={pi.eatingDisorder} onChange={v => setP('eatingDisorder', v)} />
            </Section>

            <Section title="🏥 Medical History">
              <F label="Surgeries" value={pi.surgeries} onChange={v => setP('surgeries', v)} multi />
              <F label="Surgeries Detail" value={pi.surgeriesDetail} onChange={v => setP('surgeriesDetail', v)} multi />
              <F label="Has Children" value={pi.hasChildren} onChange={v => setP('hasChildren', v)} />
              <F label="Children Count" value={pi.childrenCount} onChange={v => setP('childrenCount', v)} />
            </Section>

            <Section title="👩 Women's Health">
              <F label="PMS Symptoms" value={pi.pmsSymptoms} onChange={v => setP('pmsSymptoms', v)} />
              <F label="Period Type" value={pi.periodType} onChange={v => setP('periodType', v)} />
              <F label="Period Duration" value={pi.periodDuration} onChange={v => setP('periodDuration', v)} />
              <F label="Period Duration Days" value={pi.periodDurationDays} onChange={v => setP('periodDurationDays', v)} />
              <F label="Cravings Before Period" value={pi.cravingsBeforePeriod} onChange={v => setP('cravingsBeforePeriod', v)} />
              <F label="Acne Before Period" value={pi.acneBeforePeriod} onChange={v => setP('acneBeforePeriod', v)} />
              <F label="Menopausal Symptoms" value={pi.menopausalSymptoms} onChange={v => setP('menopausalSymptoms', v)} />
              <F label="Post Menopause" value={pi.postMenopause} onChange={v => setP('postMenopause', v)} />
              <F label="Menstrual Cycles/Year" value={pi.menstrualCyclesPerYear} onChange={v => setP('menstrualCyclesPerYear', v)} />
              <F label="Cycles/Year Count" value={pi.cyclesPerYearCount} onChange={v => setP('cyclesPerYearCount', v)} />
              <F label="Birth Control" value={pi.birthControl} onChange={v => setP('birthControl', v)} />
              <F label="Birth Control Years" value={pi.birthControlYears} onChange={v => setP('birthControlYears', v)} />
              <F label="Hormone Replacement" value={pi.hormoneReplacement} onChange={v => setP('hormoneReplacement', v)} />
              <F label="Given Birth" value={pi.givenBirth} onChange={v => setP('givenBirth', v)} />
              <F label="Birth Count" value={pi.birthCount} onChange={v => setP('birthCount', v)} />
              <F label="Miscarriage" value={pi.miscarriage} onChange={v => setP('miscarriage', v)} />
              <F label="Miscarriage Count" value={pi.miscarriageCount} onChange={v => setP('miscarriageCount', v)} />
              <F label="Melasma" value={pi.melasma} onChange={v => setP('melasma', v)} />
            </Section>

            <Section title="🎯 Goals & Expectations">
              <F label="Visit Expectations" value={pi.visitExpectations} onChange={v => setP('visitExpectations', v)} multi />
              <F label="Past Programs Success" value={pi.pastProgramsSuccess} onChange={v => setP('pastProgramsSuccess', v)} multi />
              <F label="Specific Goals" value={pi.specificGoals} onChange={v => setP('specificGoals', v)} multi />
              <F label="Additional Comments" value={pi.additionalComments} onChange={v => setP('additionalComments', v)} multi />
            </Section>

            <Section title="📅 Diet Plan Dates">
              <F label="Diet Start Date" value={pi.dietStartDate} onChange={v => setP('dietStartDate', v)} />
              <F label="Diet End Date" value={pi.dietEndDate} onChange={v => setP('dietEndDate', v)} />
            </Section>
          </div>

          {/* ════════════════════════════════════
              DIET PLANS
          ════════════════════════════════════ */}
          {dp.map((fields, di) => (
            <div key={di} style={{ background: 'white', borderRadius: '10px', padding: '18px', marginBottom: '16px', border: `1px solid ${th.gray200}` }}>
              <div style={{ fontSize: '15px', fontWeight: '700', color: th.gray900, marginBottom: '16px', borderBottom: `2px solid ${th.primary}`, paddingBottom: '8px' }}>
                🍽️ Diet Plan {di + 1}: {fields.fileName?.value || `Plan ${di + 1}`}
              </div>

              {/* Client Profile fields from diet plan */}
              <Section title="📋 Plan Details">
                <F label="File Name" value={fields.fileName?.value} onChange={v => setDField(di, 'fileName', v)} />
                <F label="Client Name" value={fields.clientName?.value} onChange={v => setDField(di, 'clientName', v)} />
                <F label="Diet Start Date" value={fields.dietStartDate?.value} onChange={v => setDField(di, 'dietStartDate', v)} />
                <F label="Diet Duration" value={fields.dietDuration?.value} onChange={v => setDField(di, 'dietDuration', v)} />
                <F label="Diet End Date" value={fields.dietEndDate?.value} onChange={v => setDField(di, 'dietEndDate', v)} />
                <F label="Problem / Case" value={fields.problemCase?.value} onChange={v => setDField(di, 'problemCase', v)} />
              </Section>

              {/* Patient profile from diet plan */}
              <Section title="👤 Patient Profile (from Plan)">
                <F label="Age" value={fields.age?.value} onChange={v => setDField(di, 'age', v)} />
                <F label="Sex" value={fields.sex?.value} onChange={v => setDField(di, 'sex', v)} />
                <F label="Occupation" value={fields.occupation?.value} onChange={v => setDField(di, 'occupation', v)} />
                <F label="Food Habits" value={fields.foodHabits?.value} onChange={v => setDField(di, 'foodHabits', v)} />
                <F label="Activity" value={fields.activity?.value} onChange={v => setDField(di, 'activity', v)} />
                <F label="Height" value={fields.height?.value} onChange={v => setDField(di, 'height', v)} />
                <F label="Weight" value={fields.weight?.value} onChange={v => setDField(di, 'weight', v)} />
              </Section>

              {/* Nutritional Requirements */}
              <Section title="🥗 Nutritional Requirements">
                {['idealBodyWeight', 'bmi', 'calorieRequirements', 'proteinRequirements', 'carbohydrateRequirements', 'fatRequirements'].map(key => (
                  <F key={key} label={key.replace(/([A-Z])/g, ' $1').trim()}
                    value={fields.nutritionalRequirements?.value?.[key]}
                    onChange={v => setNutrReq(di, key, v)} />
                ))}
              </Section>

              {/* Meal Plan */}
              <div style={{ marginBottom: '20px' }}>
                <div style={{ fontSize: '13px', fontWeight: '700', color: th.gray600, borderBottom: `2px solid ${th.gray200}`, paddingBottom: '6px', marginBottom: '10px' }}>
                  🗓️ Meal Plan ({fields.mealPlan?.value?.length || 0} days)
                </div>
                {(fields.mealPlan?.value || []).map((day, dayI) => (
                  <div key={dayI} style={{ marginBottom: '10px', border: `1px solid ${th.gray200}`, borderRadius: '8px', overflow: 'hidden' }}>
                    <div style={{ padding: '8px 14px', background: th.primary, color: 'white', fontWeight: '600', fontSize: '13px' }}>
                      Day {day.dayNumber}
                    </div>
                    {(day.meals || []).map((meal, mealI) => (
                      <div key={mealI} style={{ padding: '10px 14px', borderBottom: `1px solid ${th.gray100}` }}>
                        <div style={{ fontSize: '12px', fontWeight: '700', color: th.primary, marginBottom: '8px' }}>{meal.mealType}</div>
                        {/* Column headers */}
                        <div style={{ display: 'grid', gridTemplateColumns: '90px 1fr 1fr 1fr 32px', gap: '5px', marginBottom: '4px' }}>
                          {['Time', 'Menu', 'Ingredient', 'Amount', ''].map(h => (
                            <div key={h} style={{ fontSize: '10px', fontWeight: '700', color: th.gray400, textTransform: 'uppercase', padding: '0 4px' }}>{h}</div>
                          ))}
                        </div>
                        {(meal.items || []).map((item, itemI) => (
                          <div key={itemI} style={{ display: 'grid', gridTemplateColumns: '90px 1fr 1fr 1fr 32px', gap: '5px', marginBottom: '4px' }}>
                            {['time', 'menu', 'ingredient', 'amount'].map(field => (
                              <input key={field} value={item[field] ?? ''} onChange={e => setMealItem(di, dayI, mealI, itemI, field, e.target.value)}
                                style={{ padding: '5px 7px', border: `1px solid ${th.gray300}`, borderRadius: '5px', fontSize: '12px' }} />
                            ))}
                            <button onClick={() => removeMealItem(di, dayI, mealI, itemI)}
                              style={{ padding: '4px', background: th.errorLight, color: th.error, border: 'none', borderRadius: '5px', cursor: 'pointer', fontSize: '13px', lineHeight: 1 }}>✕</button>
                          </div>
                        ))}
                        <button onClick={() => addMealItem(di, dayI, mealI)}
                          style={{ marginTop: '4px', padding: '4px 10px', background: th.successLight, color: th.success, border: `1px dashed ${th.success}`, borderRadius: '5px', fontSize: '11px', cursor: 'pointer' }}>
                          + Add Row
                        </button>
                      </div>
                    ))}
                  </div>
                ))}
              </div>

              {/* Recommendations */}
              <div style={{ marginBottom: '20px' }}>
                <div style={{ fontSize: '13px', fontWeight: '700', color: th.gray600, borderBottom: `2px solid ${th.gray200}`, paddingBottom: '6px', marginBottom: '10px' }}>
                  💡 Recommendations ({fields.recommendations?.value?.length || 0})
                </div>
                {(fields.recommendations?.value || []).map((rec, ri) => (
                  <div key={ri} style={{ display: 'flex', gap: '6px', marginBottom: '6px', alignItems: 'flex-start' }}>
                    <span style={{ color: th.gray400, fontSize: '12px', paddingTop: '8px', minWidth: '18px' }}>{ri + 1}.</span>
                    <textarea value={rec} onChange={e => setRec(di, ri, e.target.value)} rows={2}
                      style={{ flex: 1, padding: '7px 10px', border: `1px solid ${th.gray300}`, borderRadius: '6px', fontSize: '13px', fontFamily: 'inherit', resize: 'vertical' }} />
                    <button onClick={() => removeRec(di, ri)}
                      style={{ padding: '6px 10px', background: th.errorLight, color: th.error, border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', marginTop: '2px' }}>✕</button>
                  </div>
                ))}
                <button onClick={() => addRec(di)}
                  style={{ padding: '5px 14px', background: th.infoLight, color: th.info, border: `1px dashed ${th.info}`, borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}>
                  + Add Recommendation
                </button>
              </div>

              {/* Grocery List */}
              <div>
                <div style={{ fontSize: '13px', fontWeight: '700', color: th.gray600, borderBottom: `2px solid ${th.gray200}`, paddingBottom: '6px', marginBottom: '10px' }}>
                  🛒 Grocery List
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '12px' }}>
                  {GROCERY_CATS.map(cat => {
                    const items = fields.groceryList?.value?.[cat] || [];
                    return (
                      <div key={cat} style={{ padding: '12px', background: th.gray50, borderRadius: '8px', border: `1px solid ${th.gray200}` }}>
                        <div style={{ fontSize: '12px', fontWeight: '700', color: th.primary, marginBottom: '8px', textTransform: 'capitalize' }}>
                          {cat.replace(/([A-Z])/g, ' $1').trim()} ({items.length})
                        </div>
                        {items.map((item, idx) => (
                          <div key={idx} style={{ display: 'flex', gap: '4px', marginBottom: '4px' }}>
                            <input value={item} onChange={e => setGrocery(di, cat, idx, e.target.value)}
                              style={{ flex: 1, padding: '5px 7px', border: `1px solid ${th.gray300}`, borderRadius: '4px', fontSize: '12px' }} />
                            <button onClick={() => removeGrocery(di, cat, idx)}
                              style={{ padding: '4px 8px', background: th.errorLight, color: th.error, border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '12px' }}>✕</button>
                          </div>
                        ))}
                        <button onClick={() => addGrocery(di, cat)}
                          style={{ width: '100%', padding: '4px', background: 'white', color: th.gray500, border: `1px dashed ${th.gray300}`, borderRadius: '4px', fontSize: '11px', cursor: 'pointer', marginTop: '2px' }}>
                          + Add Item
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ))}

          {/* Bottom save bar */}
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', paddingTop: '8px' }}>
            <button onClick={handleDiscard} style={{ padding: '10px 22px', background: th.gray100, color: th.gray700, border: `1px solid ${th.gray300}`, borderRadius: '8px', fontSize: '14px', fontWeight: '600', cursor: 'pointer' }}>
              ✕ Discard
            </button>
            <button onClick={handleSaveDraft} disabled={saving} style={{ padding: '10px 22px', background: saving ? th.gray300 : th.success, color: 'white', border: 'none', borderRadius: '8px', fontSize: '14px', fontWeight: '600', cursor: saving ? 'not-allowed' : 'pointer' }}>
              {saving ? '⏳ Saving...' : '💾 Save Draft to Firebase'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default EditableUserPreview;