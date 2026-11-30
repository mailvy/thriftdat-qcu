import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

export const defaultFirebaseConfig = {
    apiKey: "AIzaSyAD1KmAviB-s4-ObiDi6gJIxXai3ko8HKU",
    authDomain: "thriftdat-865ec.firebaseapp.com",
    projectId: "thriftdat-865ec",
    storageBucket: "thriftdat-865ec.firebasestorage.app",
    messagingSenderId: "31503928483",
    appId: "1:31503928483:web:60ea36592761b901484316"
};

export function resolveFirebaseConfig() {
    try {
        const raw = localStorage.getItem("thriftdat_custom_firebase_config");
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && parsed.apiKey && parsed.projectId) {
                return parsed;
            }
        }
    } catch (error) {
        console.warn("Invalid custom Firebase config in storage, using default.");
    }
    return defaultFirebaseConfig;
}

export const adminUIDs = [
    "3blTNRNEDQY7r1b8qX9clWUZlIJ3",
    "fZoGLi8CqRQ5Y0xml7HKtcA600o1"
];

export const app = initializeApp(resolveFirebaseConfig());
export const auth = getAuth(app);
export const db = getFirestore(app);
