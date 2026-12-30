
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";

import { auth } from "../firebase/config.js";

// Cadastro de novos jogadores
export function registerUser(email, password) {
  return createUserWithEmailAndPassword(
    auth,
    email,
    password
  );
}

// Login
export function loginUser(email, password) {
  return signInWithEmailAndPassword(
    auth,
    email,
    password
  );
}

// Logout
export function logoutUser() {
  return signOut(auth);
}

// Observar alterações na autenticação
export function observeAuthState(callback) {
  return onAuthStateChanged(auth, callback);
}
