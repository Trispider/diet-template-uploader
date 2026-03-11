// src/services/recipesService.js
import { db } from './firebase';
import {
  collection,
  doc,
  setDoc,
  getDocs,
  deleteDoc,
  serverTimestamp
} from 'firebase/firestore';

const recipesRef = collection(db, 'recipes');

export async function addRecipe(recipeData) {
  const docRef = recipeData.id
    ? doc(db, 'recipes', recipeData.id)
    : doc(recipesRef);

  const payload = {
    id: recipeData.id || docRef.id,
    name: recipeData.name,
    summary: recipeData.summary,
    createdAt: recipeData.createdAt || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  await setDoc(docRef, payload);
  return payload;
}

export async function getAllRecipes() {
  const snapshot = await getDocs(recipesRef);
  return snapshot.docs.map(d => ({
    ...d.data(),
    id: d.id,
  }));
}

export async function deleteRecipe(recipeId) {
  await deleteDoc(doc(db, 'recipes', recipeId));
}