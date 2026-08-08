// firebase-config.js
//
// Get these values from: Firebase Console → Project settings (gear icon)
// → General tab → "Your apps" → Web app → SDK setup and configuration.
//
// This file is safe to be public/client-side — Firebase web config is not
// a secret. Access control is enforced by your Firestore security rules
// (see SETUP.md), not by hiding this file.

export const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID"
};
