import { initializeApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { getAuth } from 'firebase/auth';

const firebaseConfig = {
  apiKey: "AIzaSyDh24GT6FnUMpEGsBlYVWYHrxTy5hSmMOQ",
  authDomain: "nutrients-diet-app.firebaseapp.com",
  projectId: "nutrients-diet-app",
  storageBucket: "nutrients-diet-app.firebasestorage.app",
  messagingSenderId: "204687090463",
  appId: "1:204687090463:web:06d2de6df35e62c2d3462a",
  measurementId: "G-N248SSX0KW"
};

const app = initializeApp(firebaseConfig);

// Firestore
export const db = getFirestore(app);

// Auth ✅ THIS WAS MISSING
export const auth = getAuth(app);

export default app;
