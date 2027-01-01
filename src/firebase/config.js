import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

// DieGhost Nexus — configuração compatível com o plano gratuito Spark.
// Cloud Storage e Cloud Functions permanecem desativados para evitar
// chamadas que exigem o plano Blaze e uma conta de faturamento.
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
  firebaseConfig.appId
);

export const FIREBASE_PLAN = "spark";
export const CLOUD_STORAGE_ENABLED = false;
export const CLOUD_FUNCTIONS_ENABLED = false;

// Exportação nula preserva compatibilidade de importação com módulos antigos.
// Não use este valor para operações de Storage no plano Spark.
export const storage = null;

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export { app };
