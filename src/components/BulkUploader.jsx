/**
 * Diet Plan Bulk Uploader v5
 * 
 * KEY FIXES:
 * 1. Uses HTML table extraction for accurate column alignment
 * 2. Properly separates Menu, Ingredients, and Amount columns
 * 3. Shows meal data in correct table structure
 * 4. ADDED: Live recipe matching below grocery list
 */

import React, { useState, useRef, useCallback, useMemo, useEffect } from 'react';
import { validateBulkUpload } from '../utils/validation';
import { parseUserFiles, matchRecipesToMenu } from '../utils/dietPlanParser';
import RecipeManager from './RecipeManager';
import { getAllRecipes } from '../services/recipesService';
import { uploadPatientAndDietPlans, bulkUploadUsers } from '../services/bulkUploadService';
import notifications from '../utils/notifications';
import * as XLSX from 'xlsx';

// ===== THEME =====
const theme = {
  primary: '#6366f1',
  primaryDark: '#4f46e5',
  success: '#10b981',
  successLight: '#d1fae5',
  warning: '#f59e0b',
  warningLight: '#fef3c7',
  error: '#ef4444',
  errorLight: '#fee2e2',
  info: '#3b82f6',
  infoLight: '#dbeafe',
  gray50: '#f9fafb',
  gray100: '#f3f4f6',
  gray200: '#e5e7eb',
  gray300: '#d1d5db',
  gray500: '#6b7280',
  gray600: '#4b5563',
  gray700: '#374151',
  gray900: '#111827',
};

// ===== LOG ENTRY =====
const LogEntry = ({ log }) => {
  const colors = { info: '#38bdf8', success: '#4ade80', warning: '#fbbf24', error: '#f87171' };
  return (
    <div style={{ display: 'flex', gap: '12px', marginBottom: '2px' }}>
      <span style={{ color: '#64748b', minWidth: '80px', fontSize: '11px' }}>{log.timestamp}</span>
      <span style={{ flex: 1, color: colors[log.type] || colors.info }}>{log.message}</span>
    </div>
  );
};

// ===== FIELD DISPLAY =====
const FieldDisplay = ({ label, value, confidence }) => {
  const hasValue = value !== null && value !== undefined && value !== '' &&
    (Array.isArray(value) ? value.length > 0 :
      typeof value === 'object' ? Object.keys(value).length > 0 : true);

  const displayValue = useMemo(() => {
    // If no value, return "No"
    if (!hasValue) return 'No';

    // Handle arrays
    if (Array.isArray(value)) {
      return value.length > 0
        ? value.slice(0, 5).join(', ') + (value.length > 5 ? ` (+${value.length - 5})` : '')
        : 'No';
    }

    // Handle objects (but not null)
    if (typeof value === 'object' && value !== null) {
      return Object.keys(value).length > 0 ? JSON.stringify(value) : 'No';
    }

    // Handle strings, numbers, etc.
    return String(value);
  }, [value, hasValue]);

  return (
    <div style={{
      padding: '12px 16px',
      background: hasValue ? 'white' : theme.gray50,
      borderRadius: '8px',
      border: `1px solid ${hasValue ? theme.gray200 : theme.errorLight}`,
    }}>
      <div style={{
        fontSize: '11px',
        fontWeight: '600',
        color: theme.gray500,
        textTransform: 'uppercase',
        marginBottom: '4px',
        display: 'flex',
        justifyContent: 'space-between'
      }}>
        <span>{label}</span>
        {hasValue && confidence && (
          <span style={{
            padding: '2px 6px',
            borderRadius: '4px',
            background: confidence >= 80 ? theme.successLight : theme.warningLight,
            color: confidence >= 80 ? theme.success : theme.warning,
            fontSize: '10px'
          }}>
            {confidence}%
          </span>
        )}
      </div>
      <div style={{
        fontSize: '14px',
        color: hasValue ? theme.gray900 : theme.gray500,
        fontStyle: hasValue ? 'normal' : 'italic',
        fontWeight: hasValue ? 'normal' : '500',
        wordBreak: 'break-word'
      }}>
        {displayValue}
      </div>
    </div>
  );
};



// ADD THIS outside UserPreview, right above it:
const EF = ({ label, value, onChange, multi = false, editMode }) =>
  editMode
    ? <div>
      <div style={{ fontSize: '11px', fontWeight: '600', color: '#6b7280', textTransform: 'uppercase', marginBottom: '3px' }}>{label}</div>
      {multi
        ? <textarea rows={2} value={value ?? ''} onChange={e => onChange(e.target.value)}
          style={{ width: '100%', padding: '6px 9px', border: '1px solid #d1d5db', borderRadius: '6px', fontSize: '13px', fontFamily: 'inherit', resize: 'vertical', boxSizing: 'border-box' }} />
        : <input value={value ?? ''} onChange={e => onChange(e.target.value)}
          style={{ width: '100%', padding: '6px 9px', border: '1px solid #d1d5db', borderRadius: '6px', fontSize: '13px', boxSizing: 'border-box' }} />
      }
    </div>
    : <FieldDisplay label={label} value={value} />;



// ===== MEAL TABLE COMPONENT - FIXED DISPLAY =====
const MealTable = ({ day, storedRecipes }) => {
  // Create recipe lookup for highlighting
  const recipeMap = useMemo(() => {
    const map = new Map();
    for (const recipe of (storedRecipes || [])) {
      map.set(recipe.name.toLowerCase(), recipe);
    }
    return map;
  }, [storedRecipes]);

  const isMenuMatched = (menuItem) => {
    if (!menuItem) return false;
    const menuLower = menuItem.toLowerCase().trim();
    for (const [name] of recipeMap) {
      if (menuLower.includes(name) || name.includes(menuLower)) return true;
    }
    return false;
  };

  const totalRows = day.meals?.reduce((s, m) => s + (m.items?.length || 0), 0) || 0;

  return (
    <div style={{
      marginBottom: '16px',
      border: `1px solid ${theme.gray200}`,
      borderRadius: '8px',
      overflow: 'hidden'
    }}>
      <div style={{
        padding: '12px 16px',
        background: theme.primary,
        color: 'white',
        fontWeight: '600'
      }}>
        Day {day.dayNumber} - {day.meals?.length || 0} Meals, {totalRows} Rows
      </div>

      <div style={{ overflowX: 'auto' }}>
        <table style={{
          width: '100%',
          borderCollapse: 'collapse',
          fontSize: '13px',
          minWidth: '700px',
          tableLayout: 'fixed'
        }}>
          <thead>
            <tr style={{ background: theme.gray100 }}>
              <th style={{
                padding: '10px',
                textAlign: 'left',
                borderBottom: `2px solid ${theme.gray300}`,
                width: '120px',
                fontWeight: '600'
              }}>Meal</th>
              <th style={{
                padding: '10px',
                textAlign: 'left',
                borderBottom: `2px solid ${theme.gray300}`,
                width: '70px',
                fontWeight: '600'
              }}>Time</th>
              <th style={{
                padding: '10px',
                textAlign: 'left',
                borderBottom: `2px solid ${theme.gray300}`,
                width: '25%',
                fontWeight: '600'
              }}>Menu</th>
              <th style={{
                padding: '10px',
                textAlign: 'left',
                borderBottom: `2px solid ${theme.gray300}`,
                width: '25%',
                fontWeight: '600'
              }}>Ingredients</th>
              <th style={{
                padding: '10px',
                textAlign: 'left',
                borderBottom: `2px solid ${theme.gray300}`,
                width: '20%',
                fontWeight: '600'
              }}>Amount</th>
            </tr>
          </thead>
          <tbody>
            {(day.meals || []).map((meal, mealIdx) => {
              const items = meal.items || [];
              const rowCount = Math.max(1, items.length);

              return items.length > 0 ? (
                items.map((item, itemIdx) => (
                  <tr
                    key={`${mealIdx}-${itemIdx}`}
                    style={{
                      background: mealIdx % 2 === 0 ? 'white' : theme.gray50,
                      borderBottom: itemIdx === items.length - 1 ? `2px solid ${theme.gray200}` : `1px solid ${theme.gray100}`
                    }}
                  >
                    {/* Meal type - only on first row, spans all rows */}
                    {itemIdx === 0 && (
                      <td
                        rowSpan={rowCount}
                        style={{
                          padding: '10px',
                          fontWeight: '600',
                          color: theme.primary,
                          verticalAlign: 'top',
                          borderRight: `2px solid ${theme.gray200}`,
                          background: mealIdx % 2 === 0 ? '#f0f0ff' : '#e8e8ff'
                        }}
                      >
                        {meal.mealType}
                      </td>
                    )}

                    {/* Time */}
                    <td style={{
                      padding: '8px 10px',
                      color: item.time ? theme.gray900 : theme.gray400,
                      fontWeight: item.time ? '500' : 'normal'
                    }}>
                      {item.time || '-'}
                    </td>

                    {/* Menu - with recipe match highlighting */}
                    <td style={{
                      padding: '8px 10px',
                      background: isMenuMatched(item.menu) ? '#dcfce7' : 'inherit',
                      fontWeight: item.menu ? (isMenuMatched(item.menu) ? '600' : '500') : 'normal',
                      color: item.menu ? theme.gray900 : theme.gray400
                    }}>
                      {item.menu || '-'}
                      {isMenuMatched(item.menu) && <span style={{ marginLeft: '6px' }}>🍳</span>}
                    </td>

                    {/* Ingredients */}
                    <td style={{
                      padding: '8px 10px',
                      color: item.ingredient ? theme.gray700 : theme.gray400
                    }}>
                      {item.ingredient || '-'}
                    </td>

                    {/* Amount */}
                    <td style={{
                      padding: '8px 10px',
                      color: item.amount ? theme.gray700 : theme.gray400,
                      fontStyle: item.amount ? 'normal' : 'italic'
                    }}>
                      {item.amount || '-'}
                    </td>
                  </tr>
                ))
              ) : (
                <tr key={mealIdx} style={{ background: mealIdx % 2 === 0 ? 'white' : theme.gray50 }}>
                  <td style={{
                    padding: '10px',
                    fontWeight: '600',
                    color: theme.primary,
                    borderRight: `2px solid ${theme.gray200}`,
                    background: mealIdx % 2 === 0 ? '#f0f0ff' : '#e8e8ff'
                  }}>{meal.mealType}</td>
                  <td style={{ padding: '10px', color: theme.gray400 }}>-</td>
                  <td style={{ padding: '10px', color: theme.gray400 }}>-</td>
                  <td style={{ padding: '10px', color: theme.gray400 }}>-</td>
                  <td style={{ padding: '10px', color: theme.gray400 }}>-</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// ===== DIET PLAN PREVIEW =====
const DietPlanPreview = ({ dietResult, index, storedRecipes }) => {
  const completeness = typeof dietResult.getCompleteness === 'function' ? dietResult.getCompleteness() : 100;
  const [expanded, setExpanded] = useState(index === 0);
  const [expandedDays, setExpandedDays] = useState(new Set([1]));
  const fields = dietResult.fields;

  const mealPlan = fields.mealPlan?.value || [];
  const recommendations = fields.recommendations?.value || [];
  const groceryList = fields.groceryList?.value || {};
  const nutritionalReqs = fields.nutritionalRequirements?.value || {};

  // DEBUG: Log recipe data
  console.log('DietPlanPreview - storedRecipes:', storedRecipes);
  console.log('DietPlanPreview - mealPlan:', mealPlan);

  // Live recipe matching - always reflects current Firebase recipes
  const liveRecipeMatches = useMemo(() => {
    console.log('Computing liveRecipeMatches with:', { storedRecipes, mealPlan });
    const matches = matchRecipesToMenu(mealPlan, storedRecipes);
    console.log('Computed matches:', matches);
    return matches;
  }, [mealPlan, storedRecipes]);

  const totalMeals = mealPlan.reduce((sum, day) => sum + (day.meals?.length || 0), 0);
  const totalItems = mealPlan.reduce((sum, day) =>
    sum + (day.meals || []).reduce((s, m) => s + (m.items?.length || 0), 0), 0);
  const totalGrocery = Object.values(groceryList).flat().length;

  const toggleDay = (dayNum) => {
    setExpandedDays(prev => {
      const newSet = new Set(prev);
      newSet.has(dayNum) ? newSet.delete(dayNum) : newSet.add(dayNum);
      return newSet;
    });
  };

  return (
    <div style={{
      border: `1px solid ${theme.gray200}`,
      borderRadius: '8px',
      marginBottom: '12px',
      overflow: 'hidden'
    }}>
      {/* Header */}
      <div
        style={{
          padding: '12px 16px',
          background: theme.gray50,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          cursor: 'pointer'
        }}
        onClick={() => setExpanded(!expanded)}
      >
        <div>
          <div style={{ fontWeight: '600', color: theme.gray900 }}>
            📄 {fields.fileName?.value || `Diet Plan ${index + 1}`}
          </div>
          <div style={{ fontSize: '13px', color: theme.gray500, marginTop: '4px' }}>
            📅 {fields.dietStartDate?.value || '-'} → {fields.dietEndDate?.value || '-'} •
            🍽️ {mealPlan.length} days, {totalMeals} meals, {totalItems} rows •
            🛒 {totalGrocery} grocery
            {liveRecipeMatches.length > 0 && <span style={{ color: theme.success }}> • 🍳 {liveRecipeMatches.length} recipes</span>}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          {/* <span style={{
            padding: '4px 12px',
            borderRadius: '12px',
            fontSize: '12px',
            fontWeight: '600',
            // REPLACE the completeness badge (2 places) with:
            background: (typeof dietResult.getCompleteness === 'function' ? dietResult.getCompleteness() : 100) >= 70 ? theme.successLight : theme.warningLight,
            color: (typeof dietResult.getCompleteness === 'function' ? dietResult.getCompleteness() : 100) >= 70 ? theme.success : theme.warning
          }}>
            {typeof dietResult.getCompleteness === 'function' ? dietResult.getCompleteness() : 100}%
          </span> */}
          <span style={{ fontSize: '20px', color: theme.gray500 }}>
            {expanded ? '▼' : '▶'}
          </span>
        </div>
      </div>

      {/* Expanded Content */}
      {expanded && (
        <div style={{ padding: '16px', borderTop: `1px solid ${theme.gray200}` }}>
          {/* Client Info */}
          {/* Client Info */}
          <div style={{ marginBottom: '20px' }}>
            <h4 style={{ margin: '0 0 12px 0', fontSize: '14px', color: theme.gray700 }}>👤 Client Information</h4>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '12px' }}>
              <FieldDisplay label="Client Name" value={fields.clientName?.value} />
              <FieldDisplay label="Problem/Case" value={fields.problemCase?.value} />
              <FieldDisplay label="Diet Start Date" value={fields.dietStartDate?.value} />
              <FieldDisplay label="Diet Duration" value={fields.dietDuration?.value} />  {/* REMOVE THIS LINE */}
              <FieldDisplay label="Diet End Date" value={fields.dietEndDate?.value} />
            </div>
          </div>

          {/* Patient Profile */}
          <div style={{ marginBottom: '20px' }}>
            <h4 style={{ margin: '0 0 12px 0', fontSize: '14px', color: theme.gray700 }}>📋 Patient Profile</h4>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '12px' }}>
              <FieldDisplay label="Age" value={fields.age?.value} />
              <FieldDisplay label="Sex" value={fields.sex?.value} />
              <FieldDisplay label="Height" value={fields.height?.value} />
              <FieldDisplay label="Weight" value={fields.weight?.value} />
              <FieldDisplay label="Activity" value={fields.activity?.value} />
              <FieldDisplay label="Food Habits" value={fields.foodHabits?.value} />
              <FieldDisplay label="Occupation" value={fields.occupation?.value} />
            </div>
          </div>

          {/* Nutritional Requirements */}
          {Object.keys(nutritionalReqs).length > 0 && (
            <div style={{ marginBottom: '20px' }}>
              <h4 style={{ margin: '0 0 12px 0', fontSize: '14px', color: theme.gray700 }}>🥗 Nutritional Requirements</h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '12px' }}>
                {Object.entries(nutritionalReqs).map(([key, val]) => (
                  <FieldDisplay key={key} label={key.replace(/([A-Z])/g, ' $1').trim()} value={val} />
                ))}
              </div>
            </div>
          )}

          {/* Meal Plan Tables */}
          <div style={{ marginBottom: '20px' }}>
            <h4 style={{ margin: '0 0 12px 0', fontSize: '14px', color: theme.gray700 }}>
              🗓️ Meal Plan ({mealPlan.length} days, {totalMeals} meals, {totalItems} rows)
            </h4>

            {/* Day navigation */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
              {mealPlan.map((day) => (
                <button
                  key={day.dayNumber}
                  onClick={() => toggleDay(day.dayNumber)}
                  style={{
                    padding: '8px 16px',
                    background: expandedDays.has(day.dayNumber) ? theme.primary : theme.gray100,
                    color: expandedDays.has(day.dayNumber) ? 'white' : theme.gray700,
                    border: 'none',
                    borderRadius: '6px',
                    fontSize: '13px',
                    fontWeight: '500',
                    cursor: 'pointer'
                  }}
                >
                  Day {day.dayNumber} ({day.meals?.reduce((s, m) => s + (m.items?.length || 0), 0) || 0} rows)
                </button>
              ))}

              {/* Expand/Collapse all */}
              <button
                onClick={() => setExpandedDays(new Set(mealPlan.map(d => d.dayNumber)))}
                style={{
                  padding: '8px 12px',
                  background: theme.gray200,
                  color: theme.gray700,
                  border: 'none',
                  borderRadius: '6px',
                  fontSize: '12px',
                  cursor: 'pointer'
                }}
              >
                Expand All
              </button>
              <button
                onClick={() => setExpandedDays(new Set())}
                style={{
                  padding: '8px 12px',
                  background: theme.gray200,
                  color: theme.gray700,
                  border: 'none',
                  borderRadius: '6px',
                  fontSize: '12px',
                  cursor: 'pointer'
                }}
              >
                Collapse All
              </button>
            </div>

            {/* Day tables - using MealTable component */}
            {mealPlan.filter(day => expandedDays.has(day.dayNumber)).map((day) => (
              <MealTable key={day.dayNumber} day={day} storedRecipes={storedRecipes} />
            ))}
          </div>

          {/* Recommendations */}
          {/* Recommendations - DISPLAY ALL */}
          {recommendations.length > 0 && (
            <div style={{ marginBottom: '20px' }}>
              <h4 style={{ margin: '0 0 12px 0', fontSize: '14px', color: theme.gray700 }}>
                💡 Recommendations ({recommendations.length})
              </h4>
              <ul style={{
                margin: 0,
                paddingLeft: '20px',
                fontSize: '13px',
                color: theme.gray700
              }}>
                {/* REMOVE THE SLICE - SHOW ALL */}
                {recommendations.map((rec, i) => (
                  <li key={i} style={{ marginBottom: '8px', lineHeight: '1.5' }}>
                    {rec}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Grocery List */}
          {/* Grocery List - COMPLETE DISPLAY */}
          {totalGrocery > 0 && (
            <div style={{ marginBottom: '20px' }}>
              <h4 style={{
                margin: '0 0 12px 0',
                fontSize: '14px',
                color: theme.gray700,
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}>
                🛒 Grocery List ({totalGrocery} items)
              </h4>

              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
                gap: '12px'
              }}>
                {Object.entries(groceryList)
                  .filter(([_, items]) => items.length > 0)
                  .map(([category, items]) => (
                    <div
                      key={category}
                      style={{
                        padding: '14px',
                        background: 'white',
                        borderRadius: '8px',
                        border: `1px solid ${theme.gray200}`,
                        boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
                      }}
                    >
                      {/* Category Header */}
                      <div style={{
                        fontWeight: '600',
                        fontSize: '13px',
                        color: theme.primary,
                        marginBottom: '10px',
                        paddingBottom: '8px',
                        borderBottom: `2px solid ${theme.gray200}`,
                        textTransform: 'capitalize',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center'
                      }}>
                        <span>{category.replace(/([A-Z])/g, ' $1').trim()}</span>
                        <span style={{
                          fontSize: '11px',
                          fontWeight: '600',
                          background: theme.gray100,
                          color: theme.gray600,
                          padding: '2px 8px',
                          borderRadius: '10px'
                        }}>
                          {items.length}
                        </span>
                      </div>

                      {/* Items List */}
                      <div style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px'
                      }}>
                        {items.map((item, i) => {
                          // Check if item has amount (contains " - ")
                          const hasAmount = item.includes(' - ');
                          const [ingredient, amount] = hasAmount
                            ? item.split(' - ').map(s => s.trim())
                            : [item, null];

                          return (
                            <div
                              key={i}
                              style={{
                                fontSize: '12px',
                                padding: '6px 8px',
                                background: theme.gray50,
                                borderRadius: '4px',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: '8px'
                              }}
                            >
                              <span style={{
                                color: theme.gray700,
                                fontWeight: '500',
                                flex: 1
                              }}>
                                {ingredient}
                              </span>
                              {amount && (
                                <span style={{
                                  color: theme.gray500,
                                  fontSize: '11px',
                                  fontWeight: '600',
                                  whiteSpace: 'nowrap'
                                }}>
                                  {amount}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {/* Matched Recipes - NEW SECTION BELOW GROCERY LIST */}
        {liveRecipeMatches && liveRecipeMatches.length > 0 && (
  <div style={{ marginTop: '20px' }}>
    <h4 style={{ margin: '0 0 12px 0', fontSize: '14px', color: theme.gray700 }}>
      🍳 Matched Recipes from Menu ({liveRecipeMatches.length})
    </h4>

    {/* Quick Match Pills */}
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
      {liveRecipeMatches.map((match, i) => (
        <div key={i} style={{
          padding: '8px 12px', background: theme.successLight,
          borderRadius: '6px', fontSize: '12px', color: theme.success,
          border: `1px solid ${theme.success}`, display: 'flex', alignItems: 'center', gap: '6px'
        }}>
          <span><strong>Day {match.dayNumber}</strong></span>
          <span style={{ color: theme.gray500 }}>•</span>
          <span><strong>{match.mealType}:</strong></span>
          <span>{match.menuItem}</span>
          <span style={{ color: theme.gray500 }}>→</span>
          <span style={{ fontWeight: '600', color: theme.primary }}>{match.recipe.name}</span>
        </div>
      ))}
    </div>

    {/* Full Recipe Details Grid */}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '12px' }}>
      {Array.from(new Map(liveRecipeMatches.map(m => [m.recipe.id, m.recipe])).values()).map((recipe, idx) => (
        <div key={recipe.id || idx} style={{
          padding: '16px', background: 'white', borderRadius: '8px',
          border: `2px solid ${theme.successLight}`, boxShadow: '0 2px 8px rgba(0,0,0,0.05)'
        }}>
          <div style={{
            fontSize: '16px', fontWeight: '700', color: theme.primary,
            marginBottom: '12px', paddingBottom: '8px',
            borderBottom: `2px solid ${theme.successLight}`,
            display: 'flex', alignItems: 'center', gap: '8px'
          }}>
            <span>🍳</span><span>{recipe.name}</span>
          </div>

          {recipe.summary && (
            <div style={{ fontSize: '13px', color: theme.gray600, marginBottom: '12px', lineHeight: '1.5', whiteSpace: 'pre-wrap' }}>
              {recipe.summary}
            </div>
          )}

          <div style={{
            marginTop: '12px', paddingTop: '12px',
            borderTop: `1px solid ${theme.gray200}`,
            fontSize: '11px', color: theme.gray600
          }}>
            <strong style={{ color: theme.gray700 }}>Used in:</strong>
            <div style={{ marginTop: '4px', display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
              {liveRecipeMatches
                .filter(m => m.recipe.id === recipe.id)
                .map((match, i) => (
                  <span key={i} style={{
                    padding: '2px 8px', background: theme.infoLight,
                    borderRadius: '4px', fontSize: '10px'
                  }}>
                    Day {match.dayNumber} {match.mealType}
                  </span>
                ))}
            </div>
          </div>
        </div>
      ))}
    </div>
  </div>
)}
           
        </div>
      )}
    </div>
  );
};

// ===== USER PREVIEW - WITH INLINE EDIT + DRAFT SAVE =====
const UserPreview = ({ userId, parseResult, isExpanded, onToggle, storedRecipes, sessionId, onDataChange, parseResults }) => {
  const { patientInfo: originalPatientInfo, dietPlanResults: originalDietPlanResults, cifResult, summary } = parseResult;

  const [isEditMode, setIsEditMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState(null);
  const [saveErr, setSaveErr] = useState('');

  // Local editable copies
const [pi, setPi] = useState(() => {
  const data = JSON.parse(JSON.stringify(originalPatientInfo || {}));
  if (!data.familyType) data.familyType = 'Single';
  if (!data.isPrimaryMember) data.isPrimaryMember = true;
  if (!data.linkedToUserId) data.linkedToUserId = '';
  if (!data.familyRelation) data.familyRelation = '';
  return data;
});
  const [dp, setDp] = useState(() => JSON.parse(JSON.stringify(originalDietPlanResults.map(d => d.fields))));

  const dietPlanResults = originalDietPlanResults; // keep for recipe matching etc.
  const patientInfo = pi; // use editable copy for display

  const totalDays = originalDietPlanResults.reduce((sum, d) => sum + (d.fields.mealPlan?.value?.length || 0), 0);
  const totalRows = originalDietPlanResults.reduce((sum, d) => {
    const mealPlan = d.fields.mealPlan?.value || [];
    return sum + mealPlan.reduce((s, day) => s + (day.meals || []).reduce((ss, m) => ss + (m.items?.length || 0), 0), 0);
  }, 0);

  const allMatches = useMemo(() => {
    let total = 0;
    for (const diet of originalDietPlanResults) {
      const mealPlan = diet.fields.mealPlan?.value || [];
      const matches = matchRecipesToMenu(mealPlan, storedRecipes);
      total += matches.length;
    }
    return total;
  }, [originalDietPlanResults, storedRecipes]);

  const hasErrors = summary.errors.length > 0;
  const hasCIF = summary.hasCIF;

  // ── helpers ──
  const setP = useCallback((key, val) => setPi(prev => ({ ...prev, [key]: val })), []);
  const setMealTiming = useCallback((slot, subkey, val) =>
    setPi(prev => ({
      ...prev,
      mealTimings: { ...prev.mealTimings, [slot]: { ...(prev.mealTimings?.[slot] || {}), [subkey]: val } }
    })), []);
  const setNutrReq = useCallback((key, val) =>
    setPi(prev => ({
      ...prev,
      nutritionalRequirements: { ...(prev.nutritionalRequirements || {}), [key]: val }
    })), []);
  const setComplaint = useCallback((idx, val) =>
    setPi(prev => { const c = [...(prev.complaints || [])]; c[idx] = val; return { ...prev, complaints: c }; }), []);
  const addComplaint = useCallback(() =>
    setPi(prev => ({ ...prev, complaints: [...(prev.complaints || []), ''] })), []);
  const removeComplaint = useCallback(idx =>
    setPi(prev => { const c = [...(prev.complaints || [])]; c.splice(idx, 1); return { ...prev, complaints: c }; }), []);

  const setDField = useCallback((di, key, val) =>
    setDp(prev => { const n = JSON.parse(JSON.stringify(prev)); if (!n[di][key]) n[di][key] = {}; n[di][key].value = val; return n; }), []);
  const setNutrReqDiet = useCallback((di, key, val) =>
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
    setDp(prev => {
      const n = JSON.parse(JSON.stringify(prev));
      if (!n[di].recommendations) n[di].recommendations = { value: [] };
      n[di].recommendations.value.push('');
      return n;
    }), []);
  const removeRec = useCallback((di, ri) =>
    setDp(prev => { const n = JSON.parse(JSON.stringify(prev)); n[di].recommendations.value.splice(ri, 1); return n; }), []);
  const setGrocery = useCallback((di, cat, idx, val) =>
    setDp(prev => { const n = JSON.parse(JSON.stringify(prev)); n[di].groceryList.value[cat][idx] = val; return n; }), []);
  const addGrocery = useCallback((di, cat) =>
    setDp(prev => { const n = JSON.parse(JSON.stringify(prev)); n[di].groceryList.value[cat].push(''); return n; }), []);
  const removeGrocery = useCallback((di, cat, idx) =>
    setDp(prev => { const n = JSON.parse(JSON.stringify(prev)); n[di].groceryList.value[cat].splice(idx, 1); return n; }), []);

  // ── save draft ──
  // ── save draft ──
  const handleSaveDraft = useCallback(async () => {
    setSaving(true); setSaveErr('');
    try {

      // Deep sanitize — removes undefined, functions, class instances
      const sanitize = (obj) => {
        if (obj === null || obj === undefined) return null;
        if (typeof obj === 'function') return null;
        if (typeof obj !== 'object') return obj;
        if (Array.isArray(obj)) return obj.map(sanitize).filter(v => v !== null);
        const result = {};
        for (const [k, v] of Object.entries(obj)) {
          if (typeof v === 'function') continue;
          if (v === undefined) continue;
          const sanitized = sanitize(v);
          if (sanitized !== null) result[k] = sanitized;
        }
        return result;
      };

      const draftData = sanitize({
        patientInfo: pi,
        dietPlanResults: originalDietPlanResults.map((dr, i) => ({
          fields: { ...dr.fields, ...dp[i] },
          summary: dr.summary || null,
        })),
        summary: {
          errors: summary.errors || [],
          warnings: summary.warnings || [],
          hasCIF: summary.hasCIF || false,
          totalFiles: summary.totalFiles || 0,
        },
        cifResult: cifResult ? {
          fields: cifResult.fields || {},
          warnings: cifResult.warnings || [],
          errors: cifResult.errors || [],
        } : null,
      });

      const { doc, setDoc, collection } = await import('firebase/firestore');
      const { db } = await import('../services/firebase');
      const draftRef = doc(collection(db, 'bulkUploadDrafts'), `${sessionId}__${userId}`);
      await setDoc(draftRef, { sessionId, userId, data: draftData, savedAt: new Date().toISOString(), status: 'draft' });
      setSavedAt(new Date().toLocaleTimeString());
      onDataChange?.(userId, draftData);
      setIsEditMode(false);
    } catch (e) { setSaveErr(e.message); }
    finally { setSaving(false); }
  }, [pi, dp, originalDietPlanResults, summary, cifResult, sessionId, userId, onDataChange]);

  const handleDiscard = useCallback(() => {
    setPi(JSON.parse(JSON.stringify(originalPatientInfo || {})));
    setDp(JSON.parse(JSON.stringify(originalDietPlanResults.map(d => d.fields))));
    setIsEditMode(false);
  }, [originalPatientInfo, originalDietPlanResults]);



  const MEAL_SLOTS = ['breakfast', 'amSnack', 'lunch', 'afternoonSnack', 'dinner', 'nightSnack'];
  const GROCERY_CATS = ['cereals', 'pulses', 'fruits', 'vegetables', 'nutsAndOilSeeds', 'dairyProducts', 'miscellaneous'];

  return (
    <div style={{
      border: `1px solid ${isEditMode ? theme.warning : theme.gray200}`,
      borderRadius: '12px',
      marginBottom: '16px',
      overflow: 'hidden',
      boxShadow: isExpanded ? '0 4px 20px rgba(0,0,0,0.1)' : 'none'
    }}>
      {/* HEADER */}
      <div style={{
        padding: '16px 20px',
        background: hasErrors ? theme.errorLight : theme.successLight,
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        cursor: 'pointer'
      }} onClick={onToggle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div style={{
            width: '48px', height: '48px', borderRadius: '50%',
            background: hasErrors ? theme.error : theme.success,
            color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontWeight: '700', fontSize: '20px'
          }}>
            {hasErrors ? '!' : '✓'}
          </div>
          <div>
            <div style={{ fontWeight: '700', fontSize: '18px', color: theme.gray900 }}>
              {userId}
              {hasCIF && <span style={{ marginLeft: '8px', fontSize: '12px', background: theme.infoLight, color: theme.info, padding: '2px 8px', borderRadius: '4px' }}>📋 CIF</span>}
              {patientInfo?.ethnicity && (
                <span style={{ marginLeft: '8px', fontSize: '12px', background: '#fef3c7', color: '#f59e0b', padding: '2px 8px', borderRadius: '4px' }}>
                  🌍 {patientInfo.ethnicity}
                </span>
              )}
              {pi.familyType && pi.familyType !== 'Single' && (
  <span style={{ marginLeft: '8px', fontSize: '12px', background: pi.linkedToUserId ? '#dbeafe' : '#d1fae5', color: pi.linkedToUserId ? '#1e40af' : '#065f46', padding: '2px 8px', borderRadius: '4px' }}>
    {pi.familyType === 'Family' ? '👨‍👩‍👧‍👦' : '👫'} {pi.familyType}
    {pi.linkedToUserId ? ` → ${(() => {
      const linked = parseResults?.get(pi.linkedToUserId);
      return linked?.patientInfo?.fullName || linked?.patientInfo?.clientName || pi.linkedToUserId;
    })()}` : ' (Primary)'}
  </span>
)}
              {isEditMode && <span style={{ marginLeft: '8px', fontSize: '12px', background: theme.warningLight, color: theme.warning, padding: '2px 8px', borderRadius: '4px' }}>✏️ Editing</span>}
              {savedAt && !isEditMode && <span style={{ marginLeft: '8px', fontSize: '12px', background: theme.successLight, color: theme.success, padding: '2px 8px', borderRadius: '4px' }}>💾 Saved {savedAt}</span>}
            </div>
            <div style={{ fontSize: '14px', color: theme.gray700, marginTop: '4px' }}>
              {patientInfo?.fullName || patientInfo?.clientName || 'Unknown'} • {originalDietPlanResults.length} diet plans • {totalDays} days • {totalRows} rows
              {allMatches > 0 && <span style={{ color: theme.success }}> • 🍳 {allMatches} recipes</span>}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }} onClick={e => e.stopPropagation()}>
          {patientInfo && !isEditMode && (
            <div style={{ padding: '8px 16px', background: 'white', borderRadius: '8px', fontSize: '12px' }}>
              {patientInfo.dateOfBirth && <span>DOB: {patientInfo.dateOfBirth} • </span>}
              {patientInfo.gender || patientInfo.sex} • {patientInfo.height}{patientInfo.heightUnit || ''} • {patientInfo.weight}kg
            </div>
          )}
          {/* Edit / Save / Discard buttons */}
          {!isEditMode
            ? <button onClick={() => { setIsEditMode(true); if (!isExpanded) onToggle(); }}
              style={{ padding: '8px 18px', background: theme.warning, color: 'white', border: 'none', borderRadius: '8px', fontSize: '13px', fontWeight: '600', cursor: 'pointer' }}>
              ✏️ Edit
            </button>
            : <>
              <button onClick={handleSaveDraft} disabled={saving}
                style={{ padding: '8px 18px', background: saving ? theme.gray300 : theme.success, color: saving ? theme.gray500 : 'white', border: 'none', borderRadius: '8px', fontSize: '13px', fontWeight: '600', cursor: saving ? 'not-allowed' : 'pointer' }}>
                {saving ? '⏳ Saving...' : '💾 Save Draft'}
              </button>
              <button onClick={handleDiscard}
                style={{ padding: '8px 14px', background: theme.gray100, color: theme.gray700, border: `1px solid ${theme.gray300}`, borderRadius: '8px', fontSize: '13px', fontWeight: '600', cursor: 'pointer' }}>
                ✕ Discard
              </button>
            </>
          }
          <span style={{ fontSize: '24px', color: theme.gray500 }} onClick={onToggle}>{isExpanded ? '▼' : '▶'}</span>
        </div>
      </div>

      {saveErr && <div style={{ padding: '8px 20px', background: theme.errorLight, color: theme.error, fontSize: '13px' }}>❌ {saveErr}</div>}

      {/* EXPANDED CONTENT */}
      {isExpanded && (
        <div style={{ background: theme.gray50 }}>

          {/* WARNING: Missing CIF */}
          {!hasCIF && (
            <div style={{ padding: '16px 20px', background: theme.warningLight, borderBottom: `1px solid ${theme.gray200}` }}>
              <div style={{ fontWeight: '600', color: theme.warning, marginBottom: '4px' }}>⚠️ No CIF File Found</div>
              <div style={{ fontSize: '13px', color: theme.gray700 }}>
                Personal info extracted from diet plans (limited fields). Add a CIF.docx file for complete patient information.
              </div>
            </div>
          )}

          {/* ERRORS */}
          {summary.errors.length > 0 && (
            <div style={{ padding: '16px 20px', background: 'white', borderBottom: `1px solid ${theme.gray200}` }}>
              <div style={{ background: theme.errorLight, padding: '12px 16px', borderRadius: '8px' }}>
                <div style={{ fontWeight: '600', color: theme.error, marginBottom: '8px' }}>❌ Errors</div>
                <ul style={{ margin: 0, paddingLeft: '20px', fontSize: '13px', color: theme.error }}>
                  {summary.errors.map((err, i) => <li key={i}>{err}</li>)}
                </ul>
              </div>
            </div>
          )}

          {/* PATIENT INFORMATION */}
          {patientInfo && (
            <div style={{ padding: '16px 20px', background: 'white', borderBottom: `1px solid ${theme.gray200}` }}>
              <h4 style={{ margin: '0 0 16px 0', fontSize: '16px', color: theme.gray700, borderBottom: `2px solid ${theme.primary}`, paddingBottom: '8px' }}>
                👤 Patient Information {hasCIF ? '(from CIF)' : '(from Diet Plans)'}
              </h4>

              {/* BASIC INFO */}
              <div style={{ marginBottom: '20px' }}>
                <h5 style={{ margin: '0 0 12px 0', fontSize: '13px', color: theme.gray600, fontWeight: '600' }}>📋 Basic Information</h5>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: '12px' }}>
                  <EF label="Full Name" value={pi.fullName || pi.clientName} onChange={v => setP('fullName', v)} editMode={isEditMode} />
                  <EF label="Date of Birth" value={pi.dateOfBirth} onChange={v => setP('dateOfBirth', v)} editMode={isEditMode} />
                  <EF label="Gender" value={pi.gender || pi.sex} onChange={v => { setP('gender', v); setP('sex', v); }} editMode={isEditMode} />
                  <EF label="Phone" value={pi.phone} onChange={v => setP('phone', v)} editMode={isEditMode} />
                  <EF label="Alternate Phone" value={pi.alternatePhone} onChange={v => setP('alternatePhone', v)} editMode={isEditMode} />
                  <EF label="Email" value={pi.email} onChange={v => setP('email', v)} editMode={isEditMode} />
                  <EF label="Height" value={pi.height ? `${pi.height} ${pi.heightUnit || 'ft'}` : ''} onChange={v => setP('height', v)} editMode={isEditMode} />
                  <EF label="Weight" value={pi.weight ? `${pi.weight} kg` : ''} onChange={v => setP('weight', v)} editMode={isEditMode} />
                  <EF label="Address" value={pi.address} onChange={v => setP('address', v)} multi editMode={isEditMode} />
                  <EF label="Ethnicity" value={pi.ethnicity} onChange={v => setP('ethnicity', v)} editMode={isEditMode} />
                  <EF label="Country" value={pi.country} onChange={v => setP('country', v)} editMode={isEditMode} />
                  <EF label="Referral Source" value={pi.referralSource} onChange={v => setP('referralSource', v)} editMode={isEditMode} />
                    {/* Family Registration */}
<div style={{ gridColumn: '1 / -1', marginTop: '8px', paddingTop: '12px', borderTop: `2px dashed ${theme.gray200}` }}>
  <div style={{ fontSize: '11px', fontWeight: '600', color: theme.gray500, textTransform: 'uppercase', marginBottom: '8px' }}>👨‍👩‍👧 Family Registration</div>
  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '10px' }}>
    
    {/* Family Type */}
    {isEditMode ? (
      <div>
        <div style={{ fontSize: '11px', fontWeight: '600', color: '#6b7280', textTransform: 'uppercase', marginBottom: '3px' }}>Family Type</div>
        <div style={{ display: 'flex', gap: '6px' }}>
          {['Single', 'Family', 'Couple'].map(type => (
            <button
              key={type}
              onClick={() => {
                setP('familyType', type);
                if (type === 'Single') {
                  setP('linkedPatientId', '');
                  setP('familyRelation', '');
                  setP('isPrimaryMember', true);
                  setP('linkedToUserId', '');
                }
              }}
              style={{
                flex: 1,
                padding: '6px 10px',
                background: (pi.familyType || 'Single') === type
                  ? `linear-gradient(135deg, ${theme.primary}, #764ba2)`
                  : theme.gray100,
                color: (pi.familyType || 'Single') === type ? 'white' : theme.gray700,
                border: `1px solid ${(pi.familyType || 'Single') === type ? theme.primary : theme.gray300}`,
                borderRadius: '6px',
                fontSize: '12px',
                fontWeight: '600',
                cursor: 'pointer'
              }}
            >
              {type === 'Single' ? '👤' : type === 'Family' ? '👨‍👩‍👧‍👦' : '👫'} {type}
            </button>
          ))}
        </div>
      </div>
    ) : (
      <FieldDisplay label="Family Type" value={pi.familyType || 'Single'} />
    )}

    {/* Link to Primary — only for Family/Couple */}
    {(pi.familyType === 'Family' || pi.familyType === 'Couple') && (
      <>
        {isEditMode ? (
          <div>
            <div style={{ fontSize: '11px', fontWeight: '600', color: '#6b7280', textTransform: 'uppercase', marginBottom: '3px' }}>
              Link to Primary Member
            </div>
            <select
              value={pi.linkedToUserId || ''}
              onChange={e => {
                const selectedId = e.target.value;
                setP('linkedToUserId', selectedId);
                setP('isPrimaryMember', !selectedId);
                if (!selectedId) setP('familyRelation', '');
              }}
              style={{
                width: '100%',
                padding: '6px 9px',
                border: `1px solid ${theme.gray300}`,
                borderRadius: '6px',
                fontSize: '13px',
                boxSizing: 'border-box'
              }}
            >
              <option value="">-- This person IS the primary --</option>
              {Array.from(parseResults.entries())
                .filter(([uid]) => uid !== userId)
                .map(([uid, res]) => {
                  const name = res.patientInfo?.fullName || res.patientInfo?.clientName || uid;
                  return (
                    <option key={uid} value={uid}>{name} ({uid})</option>
                  );
                })}
            </select>
            {pi.linkedToUserId && (
              <div style={{
                marginTop: '6px',
                padding: '4px 10px',
                background: theme.successLight,
                border: `1px solid ${theme.success}`,
                borderRadius: '12px',
                fontSize: '11px',
                fontWeight: '600',
                color: '#065f46',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px'
              }}>
                ✅ Linking to: {(() => {
                  const linked = parseResults.get(pi.linkedToUserId);
                  return linked?.patientInfo?.fullName || linked?.patientInfo?.clientName || pi.linkedToUserId;
                })()}
              </div>
            )}
          </div>
        ) : (
          <FieldDisplay
            label="Linked To"
            value={pi.linkedToUserId ? (() => {
              const linked = parseResults.get(pi.linkedToUserId);
              return linked?.patientInfo?.fullName || linked?.patientInfo?.clientName || pi.linkedToUserId;
            })() : 'Primary Member'}
          />
        )}

        {/* Relation */}
        {isEditMode ? (
          <div>
            <div style={{ fontSize: '11px', fontWeight: '600', color: '#6b7280', textTransform: 'uppercase', marginBottom: '3px' }}>
              Relation to Primary {pi.linkedToUserId && <span style={{ color: '#ef4444' }}>*</span>}
            </div>
            <select
              value={pi.familyRelation || ''}
              onChange={e => setP('familyRelation', e.target.value)}
              disabled={!pi.linkedToUserId}
              style={{
                width: '100%',
                padding: '6px 9px',
                border: `1px solid ${theme.gray300}`,
                borderRadius: '6px',
                fontSize: '13px',
                boxSizing: 'border-box',
                opacity: !pi.linkedToUserId ? 0.5 : 1
              }}
            >
              <option value="">-- Select Relation --</option>
              {(pi.familyType === 'Couple'
                ? ['Husband', 'Wife']
                : ['Husband', 'Wife', 'Father', 'Mother', 'Son', 'Daughter', 'Brother', 'Sister', 'Grandfather', 'Grandmother', 'Uncle', 'Aunt', 'Nephew', 'Niece', 'Other']
              ).map(r => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>
        ) : (
          pi.familyRelation && <FieldDisplay label="Relation" value={pi.familyRelation} />
        )}
      </>
    )}
  </div>
</div>
                </div>
              </div>

              {/* HEALTH INFORMATION */}
              {(hasCIF || isEditMode) && (
                <div style={{ marginBottom: '20px' }}>
                  <h5 style={{ margin: '0 0 12px 0', fontSize: '13px', color: theme.gray600, fontWeight: '600' }}>🏥 Health Information</h5>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '12px' }}>
                    <EF label="Main Health Concerns" value={pi.mainHealthConcerns} onChange={v => setP('mainHealthConcerns', v)} multi editMode={isEditMode} />
                    <EF label="Diagnosed Conditions" value={pi.diagnosedConditions} onChange={v => setP('diagnosedConditions', v)} multi editMode={isEditMode} />
                    <EF label="Family History" value={pi.familyHistory} onChange={v => setP('familyHistory', v)} multi editMode={isEditMode} />
                    <EF label="Allergies" value={pi.allergies} onChange={v => setP('allergies', v)} multi editMode={isEditMode} />
                    <EF label="Current Medications" value={pi.currentMedications} onChange={v => setP('currentMedications', v)} multi editMode={isEditMode} />
                    <EF label="Current Supplements" value={pi.currentSupplements} onChange={v => setP('currentSupplements', v)} multi editMode={isEditMode} />
                    <EF label="Antibiotics Taken" value={pi.antibioticsTaken} onChange={v => setP('antibioticsTaken', v)} editMode={isEditMode} />
                  </div>
                  {/* Complaints */}
                  <div style={{ marginTop: '12px' }}>
                    <div style={{ fontSize: '11px', fontWeight: '600', color: theme.gray500, textTransform: 'uppercase', marginBottom: '6px' }}>Complaints</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: isEditMode ? '6px' : '0' }}>
                      {(pi.complaints || []).map((c, i) =>
                        isEditMode
                          ? <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <input value={c} onChange={e => setComplaint(i, e.target.value)}
                              style={{ padding: '4px 8px', border: `1px solid ${theme.gray300}`, borderRadius: '6px', fontSize: '12px', width: '120px' }} />
                            <button onClick={() => removeComplaint(i)} style={{ background: theme.errorLight, color: theme.error, border: 'none', borderRadius: '4px', padding: '3px 7px', cursor: 'pointer', fontSize: '12px' }}>✕</button>
                          </div>
                          : <span key={i} style={{ padding: '3px 10px', background: theme.infoLight, color: theme.info, borderRadius: '12px', fontSize: '12px' }}>{c}</span>
                      )}
                    </div>
                    {isEditMode && (
                      <button onClick={addComplaint} style={{ padding: '4px 12px', background: theme.infoLight, color: theme.info, border: `1px dashed ${theme.info}`, borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}>
                        + Add Complaint
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* LIFESTYLE */}
              {(hasCIF || isEditMode) && (
                <div style={{ marginBottom: '20px' }}>
                  <h5 style={{ margin: '0 0 12px 0', fontSize: '13px', color: theme.gray600, fontWeight: '600' }}>🏃 Lifestyle</h5>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: '12px' }}>
                    <EF label="Activity Level" value={pi.activityLevel} onChange={v => setP('activityLevel', v)} editMode={isEditMode} />
                    <EF label="Activity Times" value={pi.activityTimes} onChange={v => setP('activityTimes', v)} editMode={isEditMode} />
                    <EF label="Work Timing" value={pi.workTiming} onChange={v => setP('workTiming', v)} editMode={isEditMode} />
                    <EF label="Exercise" value={pi.exercise} onChange={v => setP('exercise', v)} editMode={isEditMode} />
                    <EF label="Exercise Frequency" value={pi.exerciseFrequency} onChange={v => setP('exerciseFrequency', v)} editMode={isEditMode} />
                    <EF label="Work Demanding" value={pi.workPhysicallyDemanding} onChange={v => setP('workPhysicallyDemanding', v)} editMode={isEditMode} />
                    <EF label="Sleep Hours" value={pi.sleepHours} onChange={v => setP('sleepHours', v)} editMode={isEditMode} />
                    <EF label="Water Intake" value={pi.waterIntake} onChange={v => setP('waterIntake', v)} editMode={isEditMode} />
                    <EF label="Water Source" value={pi.waterSource} onChange={v => setP('waterSource', v)} editMode={isEditMode} />
                  </div>
                </div>
              )}

              {/* DIET & HABITS */}
              {(hasCIF || isEditMode) && (
                <div style={{ marginBottom: '20px' }}>
                  <h5 style={{ margin: '0 0 12px 0', fontSize: '13px', color: theme.gray600, fontWeight: '600' }}>🍽️ Diet & Habits</h5>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '12px' }}>
                    <EF label="Dietary Restrictions" value={pi.dietaryRestrictions} onChange={v => setP('dietaryRestrictions', v)} multi editMode={isEditMode} />
                    <EF label="Food Cravings" value={pi.foodCravings} onChange={v => setP('foodCravings', v)} multi editMode={isEditMode} />
                    <EF label="Foods Not Willing to Give Up" value={pi.foodsNotWillingToGiveUp} onChange={v => setP('foodsNotWillingToGiveUp', v)} multi editMode={isEditMode} />
                    <EF label="Food Addictions" value={pi.foodAddictions} onChange={v => setP('foodAddictions', v)} editMode={isEditMode} />
                    <EF label="Bowel Movements" value={pi.bowelMovements} onChange={v => setP('bowelMovements', v)} editMode={isEditMode} />
                    <EF label="Caffeinated" value={pi.caffeinated} onChange={v => setP('caffeinated', v)} editMode={isEditMode} />
                    <EF label="Artificial Sweeteners" value={pi.artificialSweeteners} onChange={v => setP('artificialSweeteners', v)} editMode={isEditMode} />
                  </div>
                </div>
              )}

              {/* MEAL TIMINGS */}
              {(hasCIF || isEditMode) && pi.mealTimings && (
                <div style={{ marginBottom: '20px' }}>
                  <h5 style={{ margin: '0 0 12px 0', fontSize: '13px', color: theme.gray600, fontWeight: '600' }}>⏰ Meal Timings from CIF</h5>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: '12px' }}>
                    {MEAL_SLOTS.map(slot => {
                      const mealData = pi.mealTimings?.[slot] || {};
                      const mealName = slot.replace(/([A-Z])/g, ' $1').trim();
                      if (!isEditMode && !mealData.time && !mealData.foods) return null;
                      return (
                        <div key={slot} style={{ padding: '12px 16px', background: 'white', borderRadius: '8px', border: `1px solid ${theme.gray200}` }}>
                          <div style={{ fontSize: '11px', fontWeight: '600', color: theme.gray500, textTransform: 'uppercase', marginBottom: '6px' }}>{mealName}</div>
                          {isEditMode
                            ? <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                              <div>
                                <div style={{ fontSize: '10px', color: theme.gray400, marginBottom: '2px' }}>TIME</div>
                                <input value={mealData.time ?? ''} onChange={e => setMealTiming(slot, 'time', e.target.value)}
                                  style={{ width: '100%', padding: '5px 8px', border: `1px solid ${theme.gray300}`, borderRadius: '5px', fontSize: '12px', boxSizing: 'border-box' }} />
                              </div>
                              <div>
                                <div style={{ fontSize: '10px', color: theme.gray400, marginBottom: '2px' }}>FOODS</div>
                                <textarea value={mealData.foods ?? ''} onChange={e => setMealTiming(slot, 'foods', e.target.value)}
                                  rows={2} style={{ width: '100%', padding: '5px 8px', border: `1px solid ${theme.gray300}`, borderRadius: '5px', fontSize: '12px', fontFamily: 'inherit', resize: 'vertical', boxSizing: 'border-box' }} />
                              </div>
                            </div>
                            : <>
                              {mealData.time && <div style={{ fontSize: '13px', color: theme.primary, fontWeight: '600', marginBottom: '4px' }}>🕐 {mealData.time}</div>}
                              {mealData.foods && <div style={{ fontSize: '13px', color: theme.gray700 }}>{mealData.foods}</div>}
                            </>
                          }
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* HABITS */}
              {(hasCIF || isEditMode) && (
                <div style={{ marginBottom: '20px' }}>
                  <h5 style={{ margin: '0 0 12px 0', fontSize: '13px', color: theme.gray600, fontWeight: '600' }}>🚬 Habits</h5>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '12px' }}>
                    <EF label="Smoking" value={pi.smoking} onChange={v => setP('smoking', v)} editMode={isEditMode} />
                    <EF label="Smoking Cessation" value={pi.smokingCessationProducts} onChange={v => setP('smokingCessationProducts', v)} editMode={isEditMode} />
                    <EF label="Alcohol" value={pi.alcohol} onChange={v => setP('alcohol', v)} editMode={isEditMode} />
                    <EF label="Alcohol Frequency" value={pi.alcoholFrequency} onChange={v => setP('alcoholFrequency', v)} editMode={isEditMode} />
                    <EF label="Recreational Drugs" value={pi.recreationalDrugs} onChange={v => setP('recreationalDrugs', v)} editMode={isEditMode} />
                  </div>
                </div>
              )}

              {/* EMOTIONAL & STRESS */}
              {(hasCIF || isEditMode) && (
                <div style={{ marginBottom: '20px' }}>
                  <h5 style={{ margin: '0 0 12px 0', fontSize: '13px', color: theme.gray600, fontWeight: '600' }}>🧠 Emotional & Stress</h5>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '12px' }}>
                    <EF label="Eat More/Less Stress" value={pi.eatMoreOrLessStress} onChange={v => setP('eatMoreOrLessStress', v)} editMode={isEditMode} />
                    <EF label="Eat When Emotional" value={pi.eatWhenEmotional} onChange={v => setP('eatWhenEmotional', v)} editMode={isEditMode} />
                    <EF label="Stress Level" value={pi.stressLevel} onChange={v => setP('stressLevel', v)} editMode={isEditMode} />
                    <EF label="Eating Disorder" value={pi.eatingDisorder} onChange={v => setP('eatingDisorder', v)} editMode={isEditMode} />
                    <EF label="Energy Level Changes" value={pi.energyLevelChanges} onChange={v => setP('energyLevelChanges', v)} editMode={isEditMode} />
                  </div>
                </div>
              )}

              {/* MEDICAL HISTORY */}
              {(hasCIF || isEditMode) && (
                <div style={{ marginBottom: '20px' }}>
                  <h5 style={{ margin: '0 0 12px 0', fontSize: '13px', color: theme.gray600, fontWeight: '600' }}>🏥 Medical History</h5>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '12px' }}>
                    <EF label="Surgeries" value={pi.surgeries} onChange={v => setP('surgeries', v)} multi editMode={isEditMode} />
                    <EF label="Has Children" value={pi.hasChildren} onChange={v => setP('hasChildren', v)} editMode={isEditMode} />
                    <EF label="Children Count" value={pi.childrenCount} onChange={v => setP('childrenCount', v)} editMode={isEditMode} />
                  </div>
                </div>
              )}

              {/* WOMEN'S HEALTH */}
              {(hasCIF || isEditMode) && (
                <div style={{ marginBottom: '20px' }}>
                  <h5 style={{ margin: '0 0 12px 0', fontSize: '13px', color: theme.gray600, fontWeight: '600' }}>👩 Women's Health</h5>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: '12px' }}>
                    <EF label="PMS Symptoms" value={pi.pmsSymptoms} onChange={v => setP('pmsSymptoms', v)} editMode={isEditMode} />
                    <EF label="Period Type" value={pi.periodType} onChange={v => setP('periodType', v)} editMode={isEditMode} />
                    <EF label="Period Duration" value={pi.periodDuration} onChange={v => setP('periodDuration', v)} editMode={isEditMode} />
                    <EF label="Cravings Before Period" value={pi.cravingsBeforePeriod} onChange={v => setP('cravingsBeforePeriod', v)} editMode={isEditMode} />
                    <EF label="Acne Before Period" value={pi.acneBeforePeriod} onChange={v => setP('acneBeforePeriod', v)} editMode={isEditMode} />
                    <EF label="Menopausal Symptoms" value={pi.menopausalSymptoms} onChange={v => setP('menopausalSymptoms', v)} editMode={isEditMode} />
                    <EF label="Post Menopause" value={pi.postMenopause} onChange={v => setP('postMenopause', v)} editMode={isEditMode} />
                    <EF label="Cycles Per Year" value={pi.menstrualCyclesPerYear} onChange={v => setP('menstrualCyclesPerYear', v)} editMode={isEditMode} />
                    <EF label="Birth Control" value={pi.birthControl} onChange={v => setP('birthControl', v)} editMode={isEditMode} />
                    <EF label="Birth Control Years" value={pi.birthControlYears} onChange={v => setP('birthControlYears', v)} editMode={isEditMode} />
                    <EF label="Hormone Replacement" value={pi.hormoneReplacement} onChange={v => setP('hormoneReplacement', v)} editMode={isEditMode} />
                    <EF label="Given Birth" value={pi.givenBirth} onChange={v => setP('givenBirth', v)} editMode={isEditMode} />
                    <EF label="Birth Count" value={pi.birthCount} onChange={v => setP('birthCount', v)} editMode={isEditMode} />
                    <EF label="Miscarriage" value={pi.miscarriage} onChange={v => setP('miscarriage', v)} editMode={isEditMode} />
                    <EF label="Miscarriage Count" value={pi.miscarriageCount} onChange={v => setP('miscarriageCount', v)} editMode={isEditMode} />
                    <EF label="Melasma" value={pi.melasma} onChange={v => setP('melasma', v)} editMode={isEditMode} />
                  </div>
                </div>
              )}

              {/* GOALS & EXPECTATIONS */}
              {(hasCIF || isEditMode || pi.visitExpectations || pi.pastProgramsSuccess || pi.specificGoals || pi.additionalComments) && (
                <div style={{ marginBottom: '20px' }}>
                  <h5 style={{ margin: '0 0 12px 0', fontSize: '13px', color: theme.gray600, fontWeight: '600' }}>🎯 Goals & Expectations</h5>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: '12px' }}>
                    <EF label="Visit Expectations" value={pi.visitExpectations} onChange={v => setP('visitExpectations', v)} multi editMode={isEditMode} />
                    <EF label="Past Programs Success" value={pi.pastProgramsSuccess} onChange={v => setP('pastProgramsSuccess', v)} multi editMode={isEditMode} />
                    <EF label="Specific Goals" value={pi.specificGoals} onChange={v => setP('specificGoals', v)} multi editMode={isEditMode} />
                    <EF label="Additional Comments" value={pi.additionalComments} onChange={v => setP('additionalComments', v)} multi editMode={isEditMode} />
                  </div>
                </div>
              )}

              {/* DIET PLAN DATES */}
              <div style={{ marginBottom: '20px' }}>
                <h5 style={{ margin: '0 0 12px 0', fontSize: '13px', color: theme.gray600, fontWeight: '600' }}>📅 Diet Plan Dates</h5>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: '12px' }}>
                  <EF label="Diet Start Date" value={pi.dietStartDate} onChange={v => setP('dietStartDate', v)} editMode={isEditMode} />
                  <EF label="Diet End Date" value={pi.dietEndDate} onChange={v => setP('dietEndDate', v)} editMode={isEditMode} />
                </div>
              </div>

              {/* NUTRITIONAL REQUIREMENTS */}
              {(pi.nutritionalRequirements && Object.keys(pi.nutritionalRequirements).length > 0) || isEditMode ? (
                <div>
                  <h5 style={{ margin: '0 0 12px 0', fontSize: '13px', color: theme.gray600, fontWeight: '600' }}>🥗 Nutritional Requirements</h5>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '12px' }}>
                    {Object.entries(pi.nutritionalRequirements || {}).map(([key, val]) => (
                      <EF key={key} label={key.replace(/([A-Z])/g, ' $1').trim()} value={val} onChange={v => setNutrReq(key, v)} />
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )}

          {/* DIET PLANS SECTION */}
          <div style={{ padding: '16px 20px' }}>
            <h4 style={{ margin: '0 0 16px 0', fontSize: '14px', color: theme.gray700 }}>🍽️ Diet Plans ({originalDietPlanResults.length})</h4>
            {originalDietPlanResults.map((diet, di) => (
              <div key={di} style={{ marginBottom: '16px' }}>
                {/* When NOT in edit mode, show the existing DietPlanPreview exactly as before */}
                {!isEditMode
                  ? <DietPlanPreview dietResult={diet} index={di} storedRecipes={storedRecipes} />
                  : (
                    /* In edit mode: show editable version of same diet plan */
                    <div style={{ border: `1px solid ${theme.gray200}`, borderRadius: '8px', overflow: 'hidden' }}>
                      <div style={{ padding: '12px 16px', background: theme.primary, color: 'white', fontWeight: '600' }}>
                        📄 {dp[di]?.fileName?.value || `Diet Plan ${di + 1}`}
                      </div>
                      <div style={{ padding: '16px' }}>

                        {/* Plan Details */}
                        <div style={{ marginBottom: '16px' }}>
                          <h5 style={{ margin: '0 0 10px 0', fontSize: '13px', color: theme.gray600, fontWeight: '600' }}>📋 Plan Details</h5>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: '10px' }}>
                            {[
                              ['Client Name', 'clientName'], ['Diet Start Date', 'dietStartDate'],
                              ['Diet Duration', 'dietDuration'], ['Diet End Date', 'dietEndDate'], ['Problem / Case', 'problemCase']
                            ].map(([label, key]) => (
                              <div key={key}>
                                <div style={{ fontSize: '10px', fontWeight: '700', color: theme.gray500, textTransform: 'uppercase', marginBottom: '3px' }}>{label}</div>
                                <input value={dp[di]?.[key]?.value ?? ''} onChange={e => setDField(di, key, e.target.value)}
                                  style={{ width: '100%', padding: '6px 9px', border: `1px solid ${theme.gray300}`, borderRadius: '6px', fontSize: '13px', boxSizing: 'border-box' }} />
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* Patient Profile from diet plan */}
                        <div style={{ marginBottom: '16px' }}>
                          <h5 style={{ margin: '0 0 10px 0', fontSize: '13px', color: theme.gray600, fontWeight: '600' }}>👤 Patient Profile (from Plan)</h5>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '10px' }}>
                            {[
                              ['Age', 'age'], ['Sex', 'sex'], ['Occupation', 'occupation'],
                              ['Food Habits', 'foodHabits'], ['Activity', 'activity'], ['Height', 'height'], ['Weight', 'weight']
                            ].map(([label, key]) => (
                              <div key={key}>
                                <div style={{ fontSize: '10px', fontWeight: '700', color: theme.gray500, textTransform: 'uppercase', marginBottom: '3px' }}>{label}</div>
                                <input value={dp[di]?.[key]?.value ?? ''} onChange={e => setDField(di, key, e.target.value)}
                                  style={{ width: '100%', padding: '6px 9px', border: `1px solid ${theme.gray300}`, borderRadius: '6px', fontSize: '13px', boxSizing: 'border-box' }} />
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* Nutritional Requirements */}
                        <div style={{ marginBottom: '16px' }}>
                          <h5 style={{ margin: '0 0 10px 0', fontSize: '13px', color: theme.gray600, fontWeight: '600' }}>🥗 Nutritional Requirements</h5>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '10px' }}>
                            {['idealBodyWeight', 'bmi', 'calorieRequirements', 'proteinRequirements', 'carbohydrateRequirements', 'fatRequirements'].map(key => (
                              <div key={key}>
                                <div style={{ fontSize: '10px', fontWeight: '700', color: theme.gray500, textTransform: 'uppercase', marginBottom: '3px' }}>{key.replace(/([A-Z])/g, ' $1').trim()}</div>
                                <input value={dp[di]?.nutritionalRequirements?.value?.[key] ?? ''} onChange={e => setNutrReqDiet(di, key, e.target.value)}
                                  style={{ width: '100%', padding: '6px 9px', border: `1px solid ${theme.gray300}`, borderRadius: '6px', fontSize: '13px', boxSizing: 'border-box' }} />
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* Meal Plan */}
                        <div style={{ marginBottom: '16px' }}>
                          <h5 style={{ margin: '0 0 10px 0', fontSize: '13px', color: theme.gray600, fontWeight: '600' }}>
                            🗓️ Meal Plan ({dp[di]?.mealPlan?.value?.length || 0} days)
                          </h5>
                          {(dp[di]?.mealPlan?.value || []).map((day, dayI) => (
                            <div key={dayI} style={{ marginBottom: '10px', border: `1px solid ${theme.gray200}`, borderRadius: '8px', overflow: 'hidden' }}>
                              <div style={{ padding: '8px 14px', background: theme.gray100, fontWeight: '600', fontSize: '13px', color: theme.gray700 }}>Day {day.dayNumber}</div>
                              {(day.meals || []).map((meal, mealI) => (
                                <div key={mealI} style={{ padding: '10px 14px', borderBottom: `1px solid ${theme.gray100}` }}>
                                  <div style={{ fontSize: '12px', fontWeight: '700', color: theme.primary, marginBottom: '6px' }}>{meal.mealType}</div>
                                  <div style={{ display: 'grid', gridTemplateColumns: '90px 1fr 1fr 1fr 32px', gap: '5px', marginBottom: '4px' }}>
                                    {['Time', 'Menu', 'Ingredient', 'Amount', ''].map(h => (
                                      <div key={h} style={{ fontSize: '10px', fontWeight: '700', color: theme.gray400, textTransform: 'uppercase' }}>{h}</div>
                                    ))}
                                  </div>
                                  {(meal.items || []).map((item, itemI) => (
                                    <div key={itemI} style={{ display: 'grid', gridTemplateColumns: '90px 1fr 1fr 1fr 32px', gap: '5px', marginBottom: '4px' }}>
                                      {['time', 'menu', 'ingredient', 'amount'].map(field => (
                                        <input key={field} value={item[field] ?? ''} onChange={e => setMealItem(di, dayI, mealI, itemI, field, e.target.value)}
                                          style={{ padding: '5px 7px', border: `1px solid ${theme.gray300}`, borderRadius: '5px', fontSize: '12px' }} />
                                      ))}
                                      <button onClick={() => removeMealItem(di, dayI, mealI, itemI)}
                                        style={{ padding: '4px', background: theme.errorLight, color: theme.error, border: 'none', borderRadius: '5px', cursor: 'pointer', fontSize: '12px' }}>✕</button>
                                    </div>
                                  ))}
                                  <button onClick={() => addMealItem(di, dayI, mealI)}
                                    style={{ marginTop: '4px', padding: '4px 10px', background: theme.successLight, color: theme.success, border: `1px dashed ${theme.success}`, borderRadius: '5px', fontSize: '11px', cursor: 'pointer' }}>
                                    + Add Row
                                  </button>
                                </div>
                              ))}
                            </div>
                          ))}
                        </div>

                        {/* Recommendations */}
                        <div style={{ marginBottom: '16px' }}>
                          <h5 style={{ margin: '0 0 10px 0', fontSize: '13px', color: theme.gray600, fontWeight: '600' }}>
                            💡 Recommendations ({dp[di]?.recommendations?.value?.length || 0})
                          </h5>
                          {(dp[di]?.recommendations?.value || []).map((rec, ri) => (
                            <div key={ri} style={{ display: 'flex', gap: '6px', marginBottom: '6px', alignItems: 'flex-start' }}>
                              <span style={{ color: theme.gray400, fontSize: '12px', paddingTop: '8px', minWidth: '18px' }}>{ri + 1}.</span>
                              <textarea value={rec} onChange={e => setRec(di, ri, e.target.value)} rows={2}
                                style={{ flex: 1, padding: '7px 10px', border: `1px solid ${theme.gray300}`, borderRadius: '6px', fontSize: '13px', fontFamily: 'inherit', resize: 'vertical' }} />
                              <button onClick={() => removeRec(di, ri)}
                                style={{ padding: '6px 10px', background: theme.errorLight, color: theme.error, border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', marginTop: '2px' }}>✕</button>
                            </div>
                          ))}
                          <button onClick={() => addRec(di)}
                            style={{ padding: '5px 14px', background: theme.infoLight, color: theme.info, border: `1px dashed ${theme.info}`, borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}>
                            + Add Recommendation
                          </button>
                        </div>

                        {/* Grocery List */}
                        <div>
                          <h5 style={{ margin: '0 0 10px 0', fontSize: '13px', color: theme.gray600, fontWeight: '600' }}>🛒 Grocery List</h5>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '12px' }}>
                            {GROCERY_CATS.map(cat => {
                              const items = dp[di]?.groceryList?.value?.[cat] || [];
                              return (
                                <div key={cat} style={{ padding: '12px', background: theme.gray50, borderRadius: '8px', border: `1px solid ${theme.gray200}` }}>
                                  <div style={{ fontSize: '12px', fontWeight: '700', color: theme.primary, marginBottom: '8px', textTransform: 'capitalize' }}>
                                    {cat.replace(/([A-Z])/g, ' $1').trim()} ({items.length})
                                  </div>
                                  {items.map((item, idx) => (
                                    <div key={idx} style={{ display: 'flex', gap: '4px', marginBottom: '4px' }}>
                                      <input value={item} onChange={e => setGrocery(di, cat, idx, e.target.value)}
                                        style={{ flex: 1, padding: '5px 7px', border: `1px solid ${theme.gray300}`, borderRadius: '4px', fontSize: '12px' }} />
                                      <button onClick={() => removeGrocery(di, cat, idx)}
                                        style={{ padding: '4px 8px', background: theme.errorLight, color: theme.error, border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '12px' }}>✕</button>
                                    </div>
                                  ))}
                                  <button onClick={() => addGrocery(di, cat)}
                                    style={{ width: '100%', padding: '4px', background: 'white', color: theme.gray500, border: `1px dashed ${theme.gray300}`, borderRadius: '4px', fontSize: '11px', cursor: 'pointer', marginTop: '2px' }}>
                                    + Add Item
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </div>

                      </div>
                    </div>
                  )
                }
              </div>
            ))}
          </div>

          {/* BOTTOM SAVE BAR — only in edit mode */}
          {isEditMode && (
            <div style={{ padding: '16px 20px', background: theme.warningLight, borderTop: `1px solid ${theme.warning}`, display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              {saveErr && <span style={{ color: theme.error, fontSize: '13px', alignSelf: 'center', flex: 1 }}>❌ {saveErr}</span>}
              <button onClick={handleDiscard} style={{ padding: '10px 22px', background: theme.gray100, color: theme.gray700, border: `1px solid ${theme.gray300}`, borderRadius: '8px', fontSize: '14px', fontWeight: '600', cursor: 'pointer' }}>
                ✕ Discard Changes
              </button>
              <button onClick={handleSaveDraft} disabled={saving} style={{ padding: '10px 22px', background: saving ? theme.gray300 : theme.success, color: 'white', border: 'none', borderRadius: '8px', fontSize: '14px', fontWeight: '600', cursor: saving ? 'not-allowed' : 'pointer' }}>
                {saving ? '⏳ Saving...' : '💾 Save Draft to Firebase'}
              </button>
            </div>
          )}

        </div>
      )}
    </div>
  );
};




// ===== CORRECTED EXCEL EXPORT FUNCTION =====

const exportValidationToExcel = (validationResult) => {
  const workbook = XLSX.utils.book_new();

  // Helper function - returns "No" for empty values
  const formatValue = (value) => {
    if (value === null || value === undefined || value === '') return 'No';
    if (Array.isArray(value)) return value.length > 0 ? value.join('; ') : 'No';
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    if (typeof value === 'number') return value;
    return String(value);
  };

  // ===== SHEET 1: USER VALIDATION DETAILS =====
  const validationData = [];
  validationData.push([
    'User Folder',
    'Ethnicity',
    'Status',
    'Total Files',
    'DOCX Files',
    'Other Files',
    'Has CIF',
    'CIF File Name',
    'Diet Plans Count',
    'Diet Plan Files',
    'Other Named Files'
  ]);

  validationResult.users.forEach((userData, userId) => {
    const v = userData.validation;
    const d = v.validationDetails;

    // COUNT OTHER FILES CORRECTLY
    const otherFilesCount = (v.otherFiles && v.otherFiles.length > 0) ? v.otherFiles.length : 0;

    validationData.push([
      formatValue(userId),
      formatValue(userData.ethnicity),
      v.valid ? 'Valid' : 'Invalid',
      d.totalFiles,
      d.docxFiles,
      otherFilesCount,  // FIX: Use actual count from otherFiles array
      d.cifFound ? 'Yes' : 'No',
      formatValue(d.cifFileName),
      d.dietPlanCount,
      formatValue(d.dietPlanFiles),
      formatValue(d.otherNamedFiles)
    ]);
  });

  const validationSheet = XLSX.utils.aoa_to_sheet(validationData);
  validationSheet['!cols'] = [
    { wch: 20 }, // User Folder
    { wch: 15 }, // Ethnicity
    { wch: 10 }, // Status
    { wch: 12 }, // Total Files
    { wch: 12 }, // DOCX Files
    { wch: 12 }, // Other Files
    { wch: 10 }, // Has CIF
    { wch: 25 }, // CIF File Name
    { wch: 15 }, // Diet Plans Count
    { wch: 80 }, // Diet Plan Files
    { wch: 80 }  // Other Named Files
  ];
  XLSX.utils.book_append_sheet(workbook, validationSheet, 'User Validation');

  // ===== SHEET 2: FILE LIST =====
  const fileListData = [];
  fileListData.push([
    'User Folder',
    'Ethnicity',
    'File Name',
    'File Type',
    'Status'
  ]);

  validationResult.users.forEach((userData, userId) => {
    const ethnicity = formatValue(userData.ethnicity);
    const v = userData.validation;
    const d = v.validationDetails;

    // Add CIF file
    if (v.cifFile) {
      fileListData.push([userId, ethnicity, v.cifFile.name, 'CIF', 'Valid']);
    }

    // Add diet plan files
    v.dietPlans.forEach(file => {
      fileListData.push([userId, ethnicity, file.name, 'Diet Plan', 'Valid']);
    });

    // Add other files - FIX: Mark as "Invalid" not "Other"
    if (v.otherFiles && v.otherFiles.length > 0) {
      v.otherFiles.forEach(file => {
        fileListData.push([userId, ethnicity, file.name, 'Other', 'Invalid']);  // CHANGED: "Invalid" instead of "Other"
      });
    }

    // Add invalid files
    d.invalidFiles.forEach(fileName => {
      fileListData.push([userId, ethnicity, fileName, 'Other', 'Invalid']);
    });
  });

  const fileListSheet = XLSX.utils.aoa_to_sheet(fileListData);
  fileListSheet['!cols'] = [
    { wch: 20 }, // User Folder
    { wch: 15 }, // Ethnicity
    { wch: 50 }, // File Name
    { wch: 15 }, // File Type
    { wch: 10 }  // Status
  ];
  XLSX.utils.book_append_sheet(workbook, fileListSheet, 'File List');

  // Generate filename with timestamp
  const timestamp = new Date().toISOString().slice(0, 19).replace(/:/g, '-');
  const filename = `diet_plan_validation_${timestamp}.xlsx`;

  // Write file
  XLSX.writeFile(workbook, filename);
};


// ===== MAIN COMPONENT =====
function DietPlanBulkUploader() {
  const [activeTab, setActiveTab] = useState('upload');
  const [files, setFiles] = useState([]);
  const [validationResult, setValidationResult] = useState(null);
  const [parseResults, setParseResults] = useState(new Map());
  const [status, setStatus] = useState('idle');
  const [logs, setLogs] = useState([]);
  const [expandedUsers, setExpandedUsers] = useState(new Set());
  const [storedRecipes, setStoredRecipes] = useState([]);
  const [loadingRecipes, setLoadingRecipes] = useState(true);

  const inputRef = useRef(null);
  const logsEndRef = useRef(null);

  // LOAD RECIPES FROM FIREBASE ON MOUNT
  useEffect(() => {
    const loadRecipes = async () => {
      try {
        console.log('Loading recipes from Firebase...');
        const recipes = await getAllRecipes();
        console.log('Loaded recipes:', recipes);
        setStoredRecipes(recipes);
        setLoadingRecipes(false);
      } catch (error) {
        console.error('Failed to load recipes:', error);
        setStoredRecipes([]);
        setLoadingRecipes(false);
      }
    };

    loadRecipes();
  }, []);

  const addLog = useCallback((message, type = 'info') => {
    const timestamp = new Date().toLocaleTimeString('en-US', { hour12: false });
    setLogs(prev => [...prev, { timestamp, message, type }]);
    setTimeout(() => logsEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
  }, []);


  const [sessionId] = useState(() => `session_${Date.now()}`);
  const [editedParseResults, setEditedParseResults] = useState(new Map());
  // ADD THESE:
  const [savedSessions, setSavedSessions] = useState([]);
  const [showResume, setShowResume] = useState(false);
  const [resuming, setResuming] = useState(false);

  const handleUserDataChange = useCallback((userId, updatedData) => {
    setEditedParseResults(prev => { const n = new Map(prev); n.set(userId, updatedData); return n; });
    addLog(`💾 Draft saved for ${userId}`, 'success');
  }, [addLog]);


const handleFolderSelect = useCallback((e) => {
    const selected = Array.from(e.target.files);
    setFiles(selected);
    setValidationResult(null);
    setParseResults(new Map());
    setEditedParseResults(new Map());
    setStatus('idle');
    setLogs([]);
    setExpandedUsers(new Set());

    if (selected.length > 0) {
      const rootFolder = selected[0]?.webkitRelativePath?.split('/')[0] || 'Unknown';
      addLog(`📂 FOLDER SELECTED: ${rootFolder}`, 'info');
      addLog(`📁 Total files: ${selected.length}`, 'info');
    }
  }, [addLog]);

// ===== UPDATED handleValidate FUNCTION - Just replace this section =====

const handleValidate = useCallback(() => {
  if (files.length === 0) return;
  setStatus('validating');
  addLog('🔍 VALIDATING...', 'info');

  const result = validateBulkUpload(files);
  setValidationResult(result);

  result.users.forEach((data, userId) => {
    if (data.validation.valid) {
      // Show diet plans count
      let logMessage = `✅ ${userId}: ${data.dietPlans.length} diet plans`;
      
      // Add other files count if any
      if (data.otherFiles && data.otherFiles.length > 0) {
        const otherFileNames = data.otherFiles.map(f => f.name).join(', ');
        logMessage += ` | ⚠️ ${data.otherFiles.length} other file(s): ${otherFileNames}`;
      }
      
      addLog(logMessage, 'success');
    } else {
      addLog(`❌ ${userId}: ${data.validation.errors.join(', ')}`, 'error');
    }
  });

  setStatus(result.validUsers > 0 ? 'validated' : 'error');
  addLog(`Valid: ${result.validUsers} | Invalid: ${result.invalidUsers}`, result.validUsers > 0 ? 'success' : 'error');
}, [files, addLog]);

  const handleParse = useCallback(async () => {
    if (!validationResult) return;
    setStatus('parsing');
    addLog('📄 PARSING DIET PLANS (HTML Table Extraction)...', 'info');

    const results = new Map();

    for (const [userId, userData] of validationResult.users) {
      if (!userData.validation.valid) continue;
      addLog(`📂 PROCESSING: ${userId}`, 'info');

      try {
        const parseResult = await parseUserFiles(userData, (msg) => addLog(`  ${msg}`, 'info'), storedRecipes);
        results.set(userId, parseResult);
        addLog(`  👤 Patient: ${parseResult.patientInfo?.clientName || 'Unknown'}`, 'success');
        addLog(`  📊 ${parseResult.dietPlanResults.length} diet plans parsed`, 'success');
        if (parseResult.recipeMatches?.length > 0) addLog(`  🍳 ${parseResult.recipeMatches.length} recipe matches`, 'success');
      } catch (error) {
        addLog(`  ❌ Error: ${error.message}`, 'error');
      }
    }

    setParseResults(results);
    addLog(`✅ COMPLETE: ${results.size} users processed`, 'success');
    setStatus(results.size > 0 ? 'parsed' : 'error');
    if (results.size > 0) setExpandedUsers(new Set([Array.from(results.keys())[0]]));

    // ── SAVE ALL PARSED RESULTS TO FIREBASE ──
    if (results.size > 0) {
      try {
        addLog('💾 Saving parsed session to Firebase...', 'info');
        const { doc, setDoc, collection } = await import('firebase/firestore');
        const { db } = await import('../services/firebase');

        const sanitize = (obj) => {
          if (obj === null || obj === undefined) return null;
          if (typeof obj === 'function') return null;
          if (typeof obj !== 'object') return obj;
          if (Array.isArray(obj)) return obj.map(sanitize).filter(v => v !== null);
          const result = {};
          for (const [k, v] of Object.entries(obj)) {
            if (typeof v === 'function') continue;
            if (v === undefined) continue;
            const sanitized = sanitize(v);
            if (sanitized !== null) result[k] = sanitized;
          }
          return result;
        };

        // Save session index (so we can list sessions later)
        const sessionRef = doc(collection(db, 'bulkUploadSessions'), sessionId);
        await setDoc(sessionRef, {
          sessionId,
          userIds: Array.from(results.keys()),
          totalUsers: results.size,
          createdAt: new Date().toISOString(),
          status: 'parsed',
        });

        // Save each user's parsed data individually (avoids Firestore 1MB doc limit)
        for (const [userId, result] of results) {
          const parsedRef = doc(collection(db, 'bulkUploadParsed'), `${sessionId}__${userId}`);
          await setDoc(parsedRef, {
            sessionId,
            userId,
            data: sanitize({
              patientInfo: result.patientInfo,
              dietPlanResults: result.dietPlanResults.map(dr => ({
                fields: dr.fields,
                summary: dr.summary || null,
              })),
              summary: {
                errors: result.summary.errors || [],
                warnings: result.summary.warnings || [],
                hasCIF: result.summary.hasCIF || false,
                totalFiles: result.summary.totalFiles || 0,
              },
              cifResult: result.cifResult ? {
                fields: result.cifResult.fields || {},
                warnings: result.cifResult.warnings || [],
                errors: result.cifResult.errors || [],
              } : null,
            }),
            savedAt: new Date().toISOString(),
          });
        }

        addLog(`✅ Session saved to Firebase — can be resumed later`, 'success');
      } catch (e) {
        addLog(`⚠️ Could not save session: ${e.message}`, 'warning');
      }
    }
  }, [validationResult, addLog, storedRecipes, sessionId]);


  // Load list of saved sessions
  const loadSavedSessions = useCallback(async () => {
    try {
      const { getDocs, collection } = await import('firebase/firestore');
      const { db } = await import('../services/firebase');
      const snap = await getDocs(collection(db, 'bulkUploadSessions'));
      const sessions = [];
      snap.forEach(d => sessions.push(d.data()));
      sessions.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      setSavedSessions(sessions);
      setShowResume(true);
    } catch (e) {
      addLog(`❌ Could not load sessions: ${e.message}`, 'error');
    }
  }, [addLog]);

  // Resume a saved session — loads parsed + draft data
  const handleResumeSession = useCallback(async (targetSessionId) => {
    setResuming(true);
    setShowResume(false);
    addLog(`🔄 Resuming session ${targetSessionId}...`, 'info');

    try {
      const { getDocs, collection, query, where } = await import('firebase/firestore');
      const { db } = await import('../services/firebase');

      // Load all parsed docs for this session
      const parsedSnap = await getDocs(collection(db, 'bulkUploadParsed'));
      const results = new Map();
      parsedSnap.forEach(d => {
        const docData = d.data();
        if (docData.sessionId === targetSessionId) {
          // Re-attach getCompleteness so DietPlanPreview works
          const dataWithMethods = {
            ...docData.data,
            dietPlanResults: (docData.data.dietPlanResults || []).map(dr => ({
              ...dr,
              getCompleteness: () => 100,
            })),
          };
          results.set(docData.userId, dataWithMethods);
        }
      });

      // Load all drafts for this session (overrides parsed where edited)
      const draftSnap = await getDocs(collection(db, 'bulkUploadDrafts'));
      const drafts = new Map();
      draftSnap.forEach(d => {
        const docData = d.data();
        if (docData.sessionId === targetSessionId) {
          const dataWithMethods = {
            ...docData.data,
            dietPlanResults: (docData.data.dietPlanResults || []).map(dr => ({
              ...dr,
              getCompleteness: () => 100,
            })),
          };
          drafts.set(docData.userId, dataWithMethods);
        }
      });

      setParseResults(results);
      setEditedParseResults(drafts);
      setStatus('parsed');
      setExpandedUsers(new Set([Array.from(results.keys())[0]]));

      addLog(`✅ Resumed: ${results.size} users loaded, ${drafts.size} with saved edits`, 'success');
    } catch (e) {
      addLog(`❌ Resume failed: ${e.message}`, 'error');
    } finally {
      setResuming(false);
    }
  }, [addLog]);


  const handleUploadToFirebase = useCallback(async () => {
    if (parseResults.size === 0) {
      notifications.error('No parsed data to upload');
      return;
    }

    setStatus('uploading');
    addLog('🚀 UPLOADING TO FIREBASE...', 'info');

    try {
      // REPLACE WITH:
      const mergedResults = new Map(parseResults);
      editedParseResults.forEach((data, uid) => {
        if (mergedResults.has(uid)) mergedResults.set(uid, data);
      });
      const uploadResults = await bulkUploadUsers(
        mergedResults,
        (msg) => addLog(msg, 'info'),
        (userId, success, data) => {
          if (success) {
            addLog(`✅ ${userId} uploaded successfully`, 'success');
          } else {
            addLog(`❌ ${userId} failed: ${data.join(', ')}`, 'error');
          }
        }
      );

      addLog(`\n✅ UPLOAD COMPLETE:`, 'success');
      addLog(`  Successful: ${uploadResults.successfulUsers}`, 'success');
      addLog(`  Failed: ${uploadResults.failedUsers}`, 'success');

      setStatus('uploaded');
      notifications.success('Bulk upload completed!');

    } catch (error) {
      addLog(`❌ Upload failed: ${error.message}`, 'error');
      notifications.error(error.message);
      setStatus('error');
    }
 }, [parseResults, editedParseResults, addLog]);


const handleReset = useCallback(() => {
    setFiles([]);
    setValidationResult(null);
    setParseResults(new Map());
    setEditedParseResults(new Map());
    setStatus('idle');
    setLogs([]);
    setExpandedUsers(new Set());
    if (inputRef.current) inputRef.current.value = '';
  }, []);

  const stats = useMemo(() => {
    let totalDietPlans = 0, totalDays = 0, totalRows = 0, totalGrocery = 0;
    parseResults.forEach(result => {
      totalDietPlans += result.dietPlanResults.length;
      result.dietPlanResults.forEach(diet => {
        const mealPlan = diet.fields.mealPlan?.value || [];
        totalDays += mealPlan.length;
        totalRows += mealPlan.reduce((s, day) => s + (day.meals || []).reduce((ss, m) => ss + (m.items?.length || 0), 0), 0);
        totalGrocery += Object.values(diet.fields.groceryList?.value || {}).flat().length;
      });
    });
    return { users: parseResults.size, totalDietPlans, totalDays, totalRows, totalGrocery };
  }, [parseResults]);

  return (
    <div style={{ maxWidth: 1600, margin: '0 auto', padding: '24px', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif', backgroundColor: theme.gray50, minHeight: '100vh' }}>
      {/* Header */}
      <div style={{ background: `linear-gradient(135deg, ${theme.primary} 0%, ${theme.primaryDark} 100%)`, color: 'white', padding: '32px 40px', borderRadius: '16px', marginBottom: '24px' }}>
        <h1 style={{ margin: 0, fontSize: '28px', fontWeight: '700' }}>🍽️ Diet Plan Bulk Uploader v5</h1>
        <p style={{ margin: '8px 0 0 0', opacity: 0.9 }}>HTML Table Extraction • Accurate Menu/Ingredients/Amount columns • Live Recipe Matching</p>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: '4px', marginBottom: '24px', background: 'white', padding: '4px', borderRadius: '12px', border: `1px solid ${theme.gray200}` }}>
        <button onClick={() => setActiveTab('upload')} style={{
          flex: 1, padding: '14px 24px', background: activeTab === 'upload' ? theme.primary : 'transparent',
          color: activeTab === 'upload' ? 'white' : theme.gray700, border: 'none', borderRadius: '8px', fontSize: '15px', fontWeight: '600', cursor: 'pointer'
        }}>📤 Bulk Upload</button>
        <button onClick={() => setActiveTab('recipes')} style={{
          flex: 1, padding: '14px 24px', background: activeTab === 'recipes' ? theme.primary : 'transparent',
          color: activeTab === 'recipes' ? 'white' : theme.gray700, border: 'none', borderRadius: '8px', fontSize: '15px', fontWeight: '600', cursor: 'pointer'
        }}>🍳 Recipe Manager ({storedRecipes.length})</button>
      </div>

      {/* Recipe Manager Tab */}
      {activeTab === 'recipes' && (
        <RecipeManager recipes={storedRecipes} onRecipesChange={setStoredRecipes} />
      )}

      {/* Upload Tab */}
      {activeTab === 'upload' && (
        <>
          {/* Actions */}
          <div style={{ background: 'white', borderRadius: '12px', border: `1px solid ${theme.gray200}`, padding: '24px', marginBottom: '20px' }}>
            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
              <button onClick={() => inputRef.current?.click()} style={{ padding: '12px 24px', background: theme.primary, color: 'white', border: 'none', borderRadius: '8px', fontSize: '14px', fontWeight: '600', cursor: 'pointer' }}>📂 Select Folder</button>
              <input ref={inputRef} type="file" webkitdirectory="" directory="" multiple onChange={handleFolderSelect} style={{ display: 'none' }} />
              <button onClick={handleValidate} disabled={files.length === 0} style={{ padding: '12px 24px', background: files.length === 0 ? theme.gray200 : theme.info, color: files.length === 0 ? theme.gray500 : 'white', border: 'none', borderRadius: '8px', fontSize: '14px', fontWeight: '600', cursor: files.length === 0 ? 'not-allowed' : 'pointer' }}>🔍 Validate</button>
              {/* NEW: Extract to Excel Button */}
              <button
                onClick={() => {
                  exportValidationToExcel(validationResult);
                  addLog('📊 Validation results exported to Excel', 'success');
                }}
                disabled={status !== 'validated'}
                style={{
                  padding: '12px 24px',
                  background: status !== 'validated' ? theme.gray200 : '#10b981',
                  color: status !== 'validated' ? theme.gray500 : 'white',
                  border: 'none',
                  borderRadius: '8px',
                  fontSize: '14px',
                  fontWeight: '600',
                  cursor: status !== 'validated' ? 'not-allowed' : 'pointer'
                }}>
                📊 Extract to Excel
              </button>
              <button onClick={handleParse} disabled={status !== 'validated'} style={{ padding: '12px 24px', background: status !== 'validated' ? theme.gray200 : theme.warning, color: status !== 'validated' ? theme.gray500 : 'white', border: 'none', borderRadius: '8px', fontSize: '14px', fontWeight: '600', cursor: status !== 'validated' ? 'not-allowed' : 'pointer' }}>📄 Parse & Extract</button>
              <button
                onClick={handleUploadToFirebase}
                disabled={status !== 'parsed'}
                style={{
                  padding: '12px 24px',
                  background: status !== 'parsed' ? theme.gray200 : theme.success,
                  color: status !== 'parsed' ? theme.gray500 : 'white',
                  border: 'none',
                  borderRadius: '8px',
                  fontSize: '14px',
                  fontWeight: '600',
                  cursor: status !== 'parsed' ? 'not-allowed' : 'pointer'
                }}
              >
                🚀 Upload to Firebase
              </button>
              <button onClick={handleReset} style={{ padding: '12px 24px', background: theme.gray100, color: theme.gray700, border: `1px solid ${theme.gray300}`, borderRadius: '8px', fontSize: '14px', fontWeight: '500', cursor: 'pointer' }}>🔄 Reset</button>
              <button
  onClick={loadSavedSessions}
  style={{ padding: '12px 24px', background: theme.primary, color: 'white', border: 'none', borderRadius: '8px', fontSize: '14px', fontWeight: '600', cursor: 'pointer' }}
>
  🔄 Resume Session
</button>
            </div>
            {storedRecipes.length > 0 && (
              <div style={{ marginTop: '12px', padding: '8px 12px', background: theme.successLight, borderRadius: '6px', fontSize: '13px', color: theme.success }}>
                🍳 {storedRecipes.length} recipes loaded - will be matched with menu items
              </div>
            )}
            {loadingRecipes && (
              <div style={{ marginTop: '12px', padding: '8px 12px', background: theme.infoLight, borderRadius: '6px', fontSize: '13px', color: theme.info }}>
                ⏳ Loading recipes from Firebase...
              </div>
            )}
          </div>

          {/* Stats */}
          {parseResults.size > 0 && (
            <div style={{ background: 'white', borderRadius: '12px', border: `1px solid ${theme.gray200}`, padding: '24px', marginBottom: '20px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(100px, 1fr))', gap: '16px' }}>
                {[
                  { label: 'Users', value: stats.users, bg: theme.gray100 },
                  { label: 'Diet Plans', value: stats.totalDietPlans, bg: theme.infoLight },
                  { label: 'Days', value: stats.totalDays, bg: theme.successLight },
                  { label: 'Table Rows', value: stats.totalRows, bg: theme.warningLight },
                  { label: 'Grocery', value: stats.totalGrocery, bg: '#e0e7ff' }
                ].map(stat => (
                  <div key={stat.label} style={{ padding: '16px', background: stat.bg, borderRadius: '12px', textAlign: 'center' }}>
                    <div style={{ fontSize: '28px', fontWeight: '700' }}>{stat.value}</div>
                    <div style={{ fontSize: '11px', fontWeight: '600', marginTop: '4px', textTransform: 'uppercase' }}>{stat.label}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Data Preview */}
          {parseResults.size > 0 && (
            <div style={{ background: 'white', borderRadius: '12px', border: `1px solid ${theme.gray200}`, marginBottom: '20px', overflow: 'hidden' }}>
              <div style={{ padding: '16px 24px', borderBottom: `1px solid ${theme.gray200}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: theme.gray50 }}>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: '600' }}>👁️ Extracted Data Preview</h3>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button onClick={() => setExpandedUsers(new Set(Array.from(parseResults.keys())))} style={{ padding: '6px 12px', background: theme.gray100, border: 'none', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}>Expand All</button>
                  <button onClick={() => setExpandedUsers(new Set())} style={{ padding: '6px 12px', background: theme.gray100, border: 'none', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}>Collapse All</button>
                </div>
              </div>
              <div style={{ padding: '20px' }}>
                {Array.from(parseResults.entries()).map(([userId, result]) => (
               <UserPreview
  key={userId}
  userId={userId}
  parseResult={editedParseResults.has(userId) ? editedParseResults.get(userId) : result}
  isExpanded={expandedUsers.has(userId)}
  onToggle={() => setExpandedUsers(prev => { const n = new Set(prev); n.has(userId) ? n.delete(userId) : n.add(userId); return n; })}
  storedRecipes={storedRecipes}
  sessionId={sessionId}
  onDataChange={handleUserDataChange}
  parseResults={parseResults}
/>
                ))}
              </div>
            </div>
          )}

          {/* Logs */}
          <div style={{ background: 'white', borderRadius: '12px', border: `1px solid ${theme.gray200}`, overflow: 'hidden' }}>
            <div style={{ padding: '12px 24px', borderBottom: `1px solid ${theme.gray200}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: theme.gray50 }}>
              <h3 style={{ margin: 0, fontSize: '14px', fontWeight: '600' }}>📝 Logs ({logs.length})</h3>
              <button onClick={() => setLogs([])} style={{ padding: '4px 12px', background: theme.gray100, border: 'none', borderRadius: '4px', fontSize: '12px', cursor: 'pointer' }}>Clear</button>
            </div>
            <div style={{ background: '#0f172a', padding: '16px', height: '250px', overflowY: 'auto', fontFamily: 'monospace', fontSize: '12px', lineHeight: 1.8 }}>
              {logs.length === 0 ? <div style={{ color: '#64748b', textAlign: 'center', padding: '40px' }}>Logs will appear here...</div> : logs.map((log, i) => <LogEntry key={i} log={log} />)}
              <div ref={logsEndRef} />
            </div>
          </div>
          {/* RESUME SESSION PICKER */}
{showResume && (
  <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
    <div style={{ background: 'white', borderRadius: '16px', padding: '32px', maxWidth: '600px', width: '90%', maxHeight: '70vh', overflowY: 'auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
        <h3 style={{ margin: 0, fontSize: '18px', fontWeight: '700' }}>🔄 Resume a Saved Session</h3>
        <button onClick={() => setShowResume(false)} style={{ background: 'none', border: 'none', fontSize: '20px', cursor: 'pointer' }}>✕</button>
      </div>
      {savedSessions.length === 0
        ? <div style={{ color: theme.gray500, textAlign: 'center', padding: '20px' }}>No saved sessions found.</div>
        : savedSessions.map(session => (
          <div key={session.sessionId} style={{ padding: '16px', border: `1px solid ${theme.gray200}`, borderRadius: '10px', marginBottom: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontWeight: '600', fontSize: '14px', color: theme.gray900 }}>
                {session.totalUsers} patients
              </div>
              <div style={{ fontSize: '12px', color: theme.gray500, marginTop: '4px' }}>
                📅 {new Date(session.createdAt).toLocaleString()}
              </div>
              <div style={{ fontSize: '11px', color: theme.gray400, marginTop: '2px', fontFamily: 'monospace' }}>
                {session.sessionId}
              </div>
            </div>
            <button
              onClick={() => handleResumeSession(session.sessionId)}
              style={{ padding: '10px 20px', background: theme.primary, color: 'white', border: 'none', borderRadius: '8px', fontSize: '13px', fontWeight: '600', cursor: 'pointer' }}
            >
              Resume →
            </button>
          </div>
        ))
      }
    </div>
  </div>
)}

{resuming && (
  <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.4)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
    <div style={{ background: 'white', borderRadius: '12px', padding: '32px', textAlign: 'center' }}>
      <div style={{ fontSize: '32px', marginBottom: '12px' }}>⏳</div>
      <div style={{ fontSize: '16px', fontWeight: '600' }}>Resuming session...</div>
    </div>
  </div>
)}
        </>
      )}
    </div>
  );
}

export default DietPlanBulkUploader;