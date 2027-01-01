
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithPopup,
  sendPasswordResetEmail,
  updateProfile,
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


// Login com conta Google (o provedor precisa estar habilitado no Firebase Auth).
export function loginWithGoogle() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return signInWithPopup(auth, provider);
}

// Recuperação de senha por e-mail.
export function sendPasswordRecovery(email) {
  const normalizedEmail = String(email || "").trim();
  if (!normalizedEmail) {
    throw new Error("Informe seu e-mail para recuperar a senha.");
  }
  return sendPasswordResetEmail(auth, normalizedEmail);
}


export async function updateCurrentUserProfile(user, changes = {}) {
  if (!user) throw new Error("Nenhum usuário autenticado.");
  const displayName = String(changes.displayName || "").trim().slice(0, 60);
  if (displayName) await updateProfile(user, { displayName });
  return user.reload();
}
