
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { getStorage } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-storage.js";

// Configuração do projeto DieGhost Nexus
const firebaseConfig = {
  apiKey: "AIzaSyAhS7MJxuKoTHp0zob3zxYCQBL1qDYe2Bs",
  authDomain: "dieghost-nexus.firebaseapp.com",
  projectId: "dieghost-nexus",
  storageBucket: "dieghost-nexus.firebasestorage.app",
  messagingSenderId: "1002625688015",
  appId: "1:1002625688015:web:8d5133353131aaeb5432ba"
};

export const firebaseConfigReady = Boolean(
  firebaseConfig.apiKey &&
  firebaseConfig.authDomain &&
  firebaseConfig.projectId &&
  firebaseConfig.messagingSenderId &&
  firebaseConfig.appId &&
  !String(firebaseConfig.messagingSenderId).startsWith("COLOQUE_") &&
  !String(firebaseConfig.appId).startsWith("COLOQUE_")
);

// Inicialização do Firebase
const app = initializeApp(firebaseConfig);

// Serviços
export const auth = getAuth(app);
export const db = getFirestore(app);
export const storage = getStorage(app);
export { app };
