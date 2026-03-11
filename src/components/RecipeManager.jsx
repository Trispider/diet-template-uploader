/**
 * Recipe Manager Component
 * 
 * Recipes are added/edited/deleted directly in Firebase.
 * Only requires Recipe Name and Summary.
 */

import React, { useState, useCallback } from 'react';
import { addRecipe, deleteRecipe } from '../services/recipesService';

const theme = {
  primary: '#6366f1',
  primaryDark: '#4f46e5',
  success: '#10b981',
  successLight: '#d1fae5',
  warning: '#f59e0b',
  warningLight: '#fef3c7',
  error: '#ef4444',
  errorLight: '#fee2e2',
  gray50: '#f9fafb',
  gray100: '#f3f4f6',
  gray200: '#e5e7eb',
  gray300: '#d1d5db',
  gray500: '#6b7280',
  gray700: '#374151',
  gray900: '#111827',
};

// ===== RECIPE FORM COMPONENT =====
const RecipeForm = ({ recipe, onSave, onCancel }) => {
  const [name, setName] = useState(recipe?.name || '');
  const [summary, setSummary] = useState(recipe?.summary || '');
  const [errors, setErrors] = useState({});

  const validate = () => {
    const newErrors = {};
    if (!name.trim()) newErrors.name = 'Recipe name is required';
    if (!summary.trim()) newErrors.summary = 'Summary is required';
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!validate()) return;
    onSave({
      id: recipe?.id || undefined,
      name: name.trim(),
      summary: summary.trim(),
    });
  };

  return (
    <form onSubmit={handleSubmit} style={{
      background: 'white',
      borderRadius: '12px',
      border: `1px solid ${theme.gray200}`,
      padding: '24px',
      marginBottom: '20px'
    }}>
      <h3 style={{ margin: '0 0 20px 0', fontSize: '18px', color: theme.gray900 }}>
        {recipe ? '✏️ Edit Recipe' : '➕ Add New Recipe'}
      </h3>

      <div style={{ marginBottom: '20px' }}>
        <label style={{ display: 'block', marginBottom: '8px', fontWeight: '600', fontSize: '14px', color: theme.gray700 }}>
          Recipe Name *
        </label>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g., Chickpea salad, Sassy water, Tomato soup"
          style={{
            width: '100%',
            padding: '12px 16px',
            border: `1px solid ${errors.name ? theme.error : theme.gray300}`,
            borderRadius: '8px',
            fontSize: '14px',
            boxSizing: 'border-box'
          }}
        />
        {errors.name && (
          <span style={{ color: theme.error, fontSize: '12px', marginTop: '4px', display: 'block' }}>
            {errors.name}
          </span>
        )}
      </div>

      <div style={{ marginBottom: '24px' }}>
        <label style={{ display: 'block', marginBottom: '8px', fontWeight: '600', fontSize: '14px', color: theme.gray700 }}>
          Summary *
        </label>
        <textarea
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          placeholder="Brief description of the recipe..."
          rows={4}
          style={{
            width: '100%',
            padding: '12px 16px',
            border: `1px solid ${errors.summary ? theme.error : theme.gray300}`,
            borderRadius: '8px',
            fontSize: '14px',
            fontFamily: 'inherit',
            resize: 'vertical',
            boxSizing: 'border-box'
          }}
        />
        {errors.summary && (
          <span style={{ color: theme.error, fontSize: '12px', marginTop: '4px', display: 'block' }}>
            {errors.summary}
          </span>
        )}
      </div>

      <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
        <button
          type="button"
          onClick={onCancel}
          style={{ padding: '10px 20px', background: theme.gray100, color: theme.gray700, border: `1px solid ${theme.gray300}`, borderRadius: '8px', cursor: 'pointer', fontSize: '14px', fontWeight: '500' }}
        >
          Cancel
        </button>
        <button
          type="submit"
          style={{ padding: '10px 24px', background: theme.primary, color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', fontSize: '14px', fontWeight: '600' }}
        >
          {recipe ? 'Update Recipe' : 'Save to Firebase'}
        </button>
      </div>
    </form>
  );
};

// ===== RECIPE CARD COMPONENT =====
const RecipeCard = ({ recipe, onEdit, onDelete }) => {
  return (
    <div style={{
      background: 'white',
      borderRadius: '12px',
      border: `1px solid ${theme.gray200}`,
      overflow: 'hidden',
      marginBottom: '12px',
      padding: '16px 20px',
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
    }}>
      <div style={{ flex: 1, marginRight: '16px' }}>
        <div style={{ fontWeight: '600', fontSize: '16px', color: theme.gray900, marginBottom: '6px' }}>
          🍳 {recipe.name}
        </div>
        {recipe.summary && (
          <div style={{ fontSize: '14px', color: theme.gray500, whiteSpace: 'pre-wrap' }}>
            {recipe.summary}
          </div>
        )}
      </div>
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexShrink: 0 }}>
        <button
          onClick={() => onEdit(recipe)}
          style={{ padding: '6px 12px', background: theme.gray100, color: theme.gray700, border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '12px' }}
        >
          ✏️ Edit
        </button>
        <button
          onClick={() => onDelete(recipe.id)}
          style={{ padding: '6px 12px', background: theme.errorLight, color: theme.error, border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '12px' }}
        >
          🗑️
        </button>
      </div>
    </div>
  );
};

// ===== MAIN RECIPE MANAGER =====
function RecipeManager({ recipes = [], onRecipesChange }) {
  const [showForm, setShowForm] = useState(false);
  const [editingRecipe, setEditingRecipe] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [saveError, setSaveError] = useState('');

  const handleSave = useCallback(async (recipeData) => {
    setSaveError('');
    try {
      const savedRecipe = await addRecipe(recipeData);
      const updatedRecipes = recipeData.id
        ? recipes.map(r => r.id === savedRecipe.id ? savedRecipe : r)
        : [...recipes, savedRecipe];
      onRecipesChange(updatedRecipes);
      setShowForm(false);
      setEditingRecipe(null);
      alert('✅ Recipe saved successfully');
    } catch (err) {
      console.error(err);
      setSaveError('❌ Failed to save recipe. Please try again.');
    }
  }, [recipes, onRecipesChange]);

  const handleDelete = useCallback(async (recipeId) => {
    if (!window.confirm('Are you sure you want to delete this recipe?')) return;
    try {
      await deleteRecipe(recipeId);
      onRecipesChange(recipes.filter(r => r.id !== recipeId));
    } catch (err) {
      console.error(err);
      alert('❌ Failed to delete recipe. Please try again.');
    }
  }, [recipes, onRecipesChange]);

  const handleEdit = useCallback((recipe) => {
    setEditingRecipe(recipe);
    setShowForm(true);
  }, []);

  const handleCancel = useCallback(() => {
    setShowForm(false);
    setEditingRecipe(null);
    setSaveError('');
  }, []);

  const filteredRecipes = recipes.filter(r =>
    r.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div style={{ background: theme.gray50, borderRadius: '16px', padding: '24px' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '24px', color: theme.gray900 }}>🍳 Recipe Manager</h2>
          <p style={{ margin: '8px 0 0 0', color: theme.gray500, fontSize: '14px' }}>
            Recipes are saved directly to Firebase and matched with diet plans
          </p>
        </div>
        {!showForm && (
          <button
            onClick={() => setShowForm(true)}
            style={{ padding: '12px 24px', background: theme.primary, color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', fontSize: '14px', fontWeight: '600' }}
          >
            ➕ Add Recipe
          </button>
        )}
      </div>

      {/* Save error banner */}
      {saveError && (
        <div style={{ padding: '12px 16px', background: theme.errorLight, color: theme.error, borderRadius: '8px', marginBottom: '16px', fontSize: '14px' }}>
          {saveError}
        </div>
      )}

      {/* Form */}
      {showForm && (
        <RecipeForm
          recipe={editingRecipe}
          onSave={handleSave}
          onCancel={handleCancel}
        />
      )}

      {/* Search + List */}
      {!showForm && (
        <>
          {recipes.length > 0 && (
            <div style={{ marginBottom: '20px' }}>
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="🔍 Search recipes..."
                style={{ width: '100%', padding: '12px 16px', border: `1px solid ${theme.gray300}`, borderRadius: '8px', fontSize: '14px', boxSizing: 'border-box' }}
              />
            </div>
          )}

          <div>
            {filteredRecipes.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '60px 20px', color: theme.gray500 }}>
                {recipes.length === 0 ? (
                  <>
                    <div style={{ fontSize: '48px', marginBottom: '16px' }}>🍳</div>
                    <div style={{ fontSize: '16px', marginBottom: '8px' }}>No recipes yet</div>
                    <div style={{ fontSize: '14px' }}>Add your first recipe — it will be saved directly to Firebase</div>
                  </>
                ) : (
                  <div style={{ fontSize: '16px' }}>No recipes match "{searchTerm}"</div>
                )}
              </div>
            ) : (
              filteredRecipes.map(recipe => (
                <RecipeCard
                  key={recipe.id}
                  recipe={recipe}
                  onEdit={handleEdit}
                  onDelete={handleDelete}
                />
              ))
            )}
          </div>

          {recipes.length > 0 && (
            <div style={{ marginTop: '24px', padding: '16px', background: 'white', borderRadius: '8px', border: `1px solid ${theme.gray200}` }}>
              <span style={{ fontSize: '24px', fontWeight: '700', color: theme.primary }}>{recipes.length}</span>
              <span style={{ marginLeft: '8px', color: theme.gray500, fontSize: '14px' }}>Total Recipes</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default RecipeManager;