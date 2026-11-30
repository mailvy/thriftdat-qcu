/* Custom scrollbar hiding for horizontal category pills on mobile */
.no-scrollbar::-webkit-scrollbar {
    display: none;
}
.no-scrollbar {
    -ms-overflow-style: none;
    scrollbar-width: none;
}

@keyframes slideUp {
    from {
        opacity: 0;
        transform: translateY(12px);
    }
    to {
        opacity: 1;
        transform: translateY(0);
    }
}

.animate-slide-up {
    animation: slideUp 0.25s ease-out forwards;
}

/* Classic Auth & Home Card Layout */
.classic-auth-shell {
    min-height: 100vh;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 24px 16px;
    background: linear-gradient(135deg, #eff6ff 0%, #f8fafc 55%, #eef2ff 100%);
}

.classic-card {
    width: 100%;
    max-width: 460px;
    background: #ffffff;
    border: 1px solid #e2e8f0;
    border-radius: 24px;
    padding: 32px 28px;
    box-shadow: 0 20px 40px -24px rgba(15, 23, 42, 0.22);
    text-align: center;
}

.classic-nav {
    display: inline-flex;
    gap: 8px;
    background: #f1f5f9;
    padding: 5px;
    border-radius: 14px;
    margin-bottom: 20px;
}

.classic-nav a {
    padding: 7px 18px;
    border-radius: 10px;
    font-size: 13px;
    font-weight: 600;
    color: #475569;
    text-decoration: none;
    transition: all 0.15s ease;
}

.classic-nav a.active,
.classic-nav a:hover {
    background: #2563eb;
    color: #ffffff;
}

.classic-form-row {
    display: flex;
    flex-direction: column;
    text-align: left;
    margin-bottom: 14px;
}

@media (min-width: 480px) {
    .classic-form-row {
        flex-direction: row;
        align-items: center;
        justify-content: center;
    }
    .classic-form-row label {
        width: 135px;
        text-align: right;
        margin-right: 10px;
        margin-bottom: 0;
    }
}

.classic-form-row label {
    font-size: 13px;
    font-weight: 600;
    color: #334155;
    margin-bottom: 4px;
}

.classic-form-row input {
    width: 100%;
    max-width: 220px;
    padding: 9px 12px;
    border: 1px solid #cbd5e1;
    border-radius: 10px;
    font-size: 13px;
    outline: none;
    box-sizing: border-box;
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.classic-form-row input:focus {
    border-color: #2563eb;
    box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.14);
}

.password-container {
    display: inline-flex;
    align-items: center;
    position: relative;
    width: 100%;
    max-width: 220px;
}

.password-container input {
    width: 100%;
    padding-right: 36px;
    box-sizing: border-box;
}

#toggleLoginPassword,
#togglePassword,
#toggleConfirmPassword {
    position: absolute;
    right: 6px;
    top: 50%;
    transform: translateY(-50%);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    padding: 0;
    border: none;
    background: transparent;
    color: #64748b;
    cursor: pointer;
    z-index: 2;
}

#toggleLoginPassword:hover,
#togglePassword:hover,
#toggleConfirmPassword:hover {
    color: #0f172a;
}

#toggleLoginPassword svg,
#togglePassword svg,
#toggleConfirmPassword svg {
    width: 16px;
    height: 16px;
    stroke-width: 2;
}