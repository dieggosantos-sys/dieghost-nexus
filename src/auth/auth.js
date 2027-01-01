
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  GoogleAuthProvider,
  signInWithPopup
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";

import { auth, firebaseConfigReady } from "../firebase/config.js";

function requireFirebaseConfiguration() {
  if (!firebaseConfigReady) {
    throw new Error(
      "O Firebase ainda não está configurado. Preencha messagingSenderId e appId em src/firebase/config.js."
    );
  }
}

// Cadastro de novos jogadores
export function registerUser(email, password) {
  requireFirebaseConfiguration();
  return createUserWithEmailAndPassword(
    auth,
    email,
    password
  );
}

// Login
export function loginUser(email, password) {
  requireFirebaseConfiguration();
  return signInWithEmailAndPassword(
    auth,
    email,
    password
  );
}

 
// Login com Google. O provedor também precisa estar habilitado no Firebase Console.
export function loginWithGoogle() {
  requireFirebaseConfiguration();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return signInWithPopup(auth, provider);
}

// Logout
export function logoutUser() {
  requireFirebaseConfiguration();
  return signOut(auth);
}

// Observar alterações na autenticação
export function observeAuthState(callback) {
  if (!firebaseConfigReady) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, callback);
}
