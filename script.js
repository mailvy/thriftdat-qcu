import {
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    updateProfile,
    setPersistence,
    browserLocalPersistence,
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
    doc,
    getDoc,
    setDoc,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

import { auth, db, adminUIDs } from "./firebase.js";

function showAuthToast(message, variant = "default") {
    const container = document.getElementById("toastContainer");
    if (!container) return;

    const toast = document.createElement("div");
    const colorClasses = variant === "error"
        ? "bg-rose-900 text-white border-rose-700"
        : "bg-slate-900 text-white border-slate-700";

    toast.className = `${colorClasses} text-xs font-semibold px-4 py-3 rounded-xl shadow-lg border flex items-center gap-2 animate-slide-up`;
    toast.textContent = message;
    container.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = "0";
        toast.style.transition = "opacity 0.3s ease";
        setTimeout(() => toast.remove(), 300);
    }, 3200);
}

// Keep existing signed-in session active across refreshes and redirect from login/register
onAuthStateChanged(auth, (user) => {
    const currentPath = window.location.pathname.toLowerCase();
    const isLoginPage = currentPath.endsWith("login.html");
    const isRegisterPage = currentPath.endsWith("register.html");
    const homeSessionInfo = document.getElementById("homeSessionInfo");

    if (user) {
        if (isLoginPage || isRegisterPage) {
            window.location.href = "marketplace.html";
            return;
        }
        if (homeSessionInfo) {
            const label = user.displayName || user.email || "Student";
            homeSessionInfo.textContent = "";
            const strong = document.createElement("strong");
            strong.textContent = label;

            const link = document.createElement("a");
            link.href = "marketplace.html";
            link.className = "text-blue-600 font-semibold hover:underline ml-1";
            link.textContent = "Open Marketplace →";

            homeSessionInfo.append("Signed in as ", strong, ". ", link);
        }
    }
});

// Registration Handler
const registerForm = document.getElementById("registerForm");
if (registerForm) {
    registerForm.addEventListener("submit", async function (event) {
        event.preventDefault();

        const fullName = document.getElementById("fullName").value.trim();
        const studentNumber = document.getElementById("studentNumber").value.trim();
        const email = document.getElementById("email").value.trim();
        const password = document.getElementById("password").value;
        const confirmPassword = document.getElementById("confirmPassword").value;

        if (password !== confirmPassword) {
            showAuthToast("Passwords do not match!", "error");
            return;
        }

        const submitBtn = document.getElementById("registerSubmitBtn");
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = "Creating Account...";
        }

        try {
            await setPersistence(auth, browserLocalPersistence);
            const userCredential = await createUserWithEmailAndPassword(auth, email, password);
            const user = userCredential.user;

            await updateProfile(user, { displayName: fullName });

            await setDoc(doc(db, "users", user.uid), {
                fullName: fullName,
                studentNumber: studentNumber,
                email: email,
                role: adminUIDs.includes(user.uid) ? "admin" : "student",
                createdAt: serverTimestamp()
            });

            showAuthToast("Account created successfully! Redirecting to marketplace...");
            registerForm.reset();
            setTimeout(() => {
                window.location.href = "marketplace.html";
            }, 500);
        } catch (error) {
            showAuthToast("Registration failed: " + error.message, "error");
        } finally {
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = "Register";
            }
        }
    });
}

// Login Handler
const loginForm = document.getElementById("loginForm");
if (loginForm) {
    loginForm.addEventListener("submit", async function (event) {
        event.preventDefault();

        const email = document.getElementById("loginEmail").value.trim();
        const password = document.getElementById("loginPassword").value;
        const submitBtn = document.getElementById("loginSubmitBtn");

        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = "Logging in...";
        }

        try {
            await setPersistence(auth, browserLocalPersistence);
            const userCredential = await signInWithEmailAndPassword(auth, email, password);
            await auth.authStateReady();

            try {
                const userRef = doc(db, "users", userCredential.user.uid);
                const snap = await getDoc(userRef);
                if (!snap.exists()) {
                    await setDoc(userRef, {
                        fullName: userCredential.user.displayName || email.split("@")[0],
                        studentNumber: "",
                        email: email,
                        role: adminUIDs.includes(userCredential.user.uid) ? "admin" : "student",
                        createdAt: serverTimestamp()
                    });
                }
            } catch (profileErr) {
                console.warn("User profile sync note:", profileErr.message);
            }

            showAuthToast("Login successful! Welcome to ThriftDat!");
            loginForm.reset();
            setTimeout(() => {
                window.location.href = "marketplace.html";
            }, 400);
        } catch (error) {
            showAuthToast("Login failed: " + error.message, "error");
        } finally {
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = "Log In";
            }
        }
    });
}

// Show and Hide Password Toggles
function bindPasswordToggle(buttonId, inputId) {
    const toggleBtn = document.getElementById(buttonId);
    const passwordInput = document.getElementById(inputId);

    if (toggleBtn && passwordInput) {
        toggleBtn.addEventListener("click", function () {
            if (passwordInput.type === "password") {
                passwordInput.type = "text";
                toggleBtn.innerHTML = '<i data-lucide="eye-off"></i>';
            } else {
                passwordInput.type = "password";
                toggleBtn.innerHTML = '<i data-lucide="eye"></i>';
            }
            if (window.lucide) {
                window.lucide.createIcons();
            }
        });
    }
}

bindPasswordToggle("togglePassword", "password");
bindPasswordToggle("toggleConfirmPassword", "confirmPassword");
bindPasswordToggle("toggleLoginPassword", "loginPassword");
