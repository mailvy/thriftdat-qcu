import { signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { auth, adminUIDs } from "./firebase.js";
import {
    checkUserIsAdmin,
    saveListing,
    sendInquiry,
    loadSellerInquiries,
    loadBuyerInquiries,
    replyToInquiry,
    updateInquiryStatus,
    deleteListing,
    moderateListing,
    fetchAdminDashboardData,
    updateUserRole,
    subscribeToMarketplaceData
} from "./marketplace-firebase.js";

// -------------------- 1. CATEGORIES & SAMPLE FALLBACK DATA --------------------
const CATEGORIES = [
    { id: "All", label: "All Items", icon: "layout-grid" },
    { id: "Books & Reviewers", label: "Books & Reviewers", icon: "book-open" },
    { id: "Electronics & Peripherals", label: "Electronics & Peripherals", icon: "cpu" },
    { id: "Uniforms & Bags", label: "Uniforms & Bags", icon: "shirt" },
    { id: "Dorm & Supplies", label: "Dorm & Supplies", icon: "lamp-desk" },
    { id: "Free/Donations", label: "Free / Donations", icon: "heart-handshake" }
];

const SAMPLE_CAMPUS_ITEMS = [
    {
        id: "sample-1",
        title: "Java Programming & Data Structures (11th Ed.)",
        category: "Books & Reviewers",
        type: "SELL",
        price: 380,
        condition: "Like New",
        seller: "Marco Santos",
        section: "BSIT 3-B",
        meetup: "Library Lobby",
        description: "Clean pages with zero highlights. Used for Object-Oriented Programming & DSA last semester.",
        gradient: "from-blue-600 to-indigo-700",
        icon: "book-open",
        saved: false,
        claimed: false,
        isSample: true,
        createdAtMs: Date.now() - 25 * 60 * 1000
    },
    {
        id: "sample-2",
        title: "Casio fx-991EX ClassWiz Scientific Calculator",
        category: "Electronics & Peripherals",
        type: "SELL",
        price: 650,
        condition: "Like New",
        seller: "Paolo Reyes",
        section: "BSIE 3-C",
        meetup: "Main Gate",
        description: "Original Casio ClassWiz with slide-on protective hard case. Solar + battery powered.",
        gradient: "from-violet-600 to-purple-800",
        icon: "calculator",
        saved: false,
        claimed: false,
        isSample: true,
        createdAtMs: Date.now() - 2 * 60 * 60 * 1000
    },
    {
        id: "sample-3",
        title: "Official QCU PE Uniform Set (Medium)",
        category: "Uniforms & Bags",
        type: "DONATE",
        price: 0,
        condition: "Good",
        seller: "Camille Bautista",
        section: "BSENT 4-A",
        meetup: "Student Lounge",
        description: "Graduating senior passing this forward! Freshly washed PE shirt and jogging pants (Size Medium).",
        gradient: "from-emerald-500 to-teal-700",
        icon: "shirt",
        saved: false,
        claimed: false,
        isSample: true,
        createdAtMs: Date.now() - 3 * 60 * 60 * 1000
    }
];

let items = [...SAMPLE_CAMPUS_ITEMS];
const savedItemIds = new Set();
const pendingListingTimestamps = new Map();

let state = {
    searchQuery: "",
    selectedCategory: "All",
    typeFilter: "ALL",
    onlySaved: false,
    sortBy: "newest",
    activeItemId: null,
    isAdminUser: false
};

let liveStatsState = {
    listings: [],
    usersCount: 0,
    completedInquiriesCount: 0,
    unsubscribeAll: null
};

let adminState = {
    activeTab: "listings",
    subFilter: "all",
    searchQuery: "",
    listings: [],
    users: [],
    inquiries: []
};

// -------------------- 2. REAL-TIME TIMESTAMPS & CIRCULAR STATS --------------------
function extractTimestampMs(record) {
    if (!record) return Date.now();
    if (pendingListingTimestamps.has(record.id)) {
        return pendingListingTimestamps.get(record.id);
    }
    if (record.createdAt && typeof record.createdAt.toMillis === "function") {
        return record.createdAt.toMillis();
    }
    if (record.createdAt && typeof record.createdAt.seconds === "number") {
        return record.createdAt.seconds * 1000;
    }
    if (typeof record.createdAtMs === "number") {
        return record.createdAtMs;
    }
    return Date.now();
}

function formatTimeAgo(timestampMs) {
    const diffSeconds = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
    if (diffSeconds < 60) return "Just now";
    const diffMinutes = Math.floor(diffSeconds / 60);
    if (diffMinutes < 60) {
        return `${diffMinutes} ${diffMinutes === 1 ? "min" : "mins"} ago`;
    }
    const diffHours = Math.floor(diffMinutes / 60);
    if (diffHours < 24) {
        return `${diffHours} ${diffHours === 1 ? "hr" : "hrs"} ago`;
    }
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 30) {
        return `${diffDays} ${diffDays === 1 ? "day" : "days"} ago`;
    }
    const diffMonths = Math.floor(diffDays / 30);
    return `${diffMonths} ${diffMonths === 1 ? "mo" : "mos"} ago`;
}

function refreshLivePostedTimestamps() {
    document.querySelectorAll("[data-created-ms]").forEach((el) => {
        const ms = Number(el.getAttribute("data-created-ms"));
        if (!Number.isNaN(ms) && ms > 0) {
            el.textContent = formatTimeAgo(ms);
        }
    });

    if (state.activeItemId) {
        const activeItem = items.find((i) => String(i.id) === String(state.activeItemId));
        const detailTimeEl = document.getElementById("detailPostedAgo");
        if (activeItem && detailTimeEl) {
            detailTimeEl.textContent = formatTimeAgo(activeItem.createdAtMs || Date.now());
        }
    }
}

function formatPesoSaved(amount) {
    if (amount >= 1000000) {
        return "₱" + (amount / 1000000).toFixed(1).replace(/\.0$/, "") + "M";
    }
    if (amount >= 1000) {
        return "₱" + (amount / 1000).toFixed(1).replace(/\.0$/, "") + "k";
    }
    return "₱" + Math.round(amount).toLocaleString();
}

function updateRealtimeStatsUI() {
    const visibleListings = liveStatsState.listings.filter((l) => l.isHidden !== true);
    const totalItemsRehomed = visibleListings.length + liveStatsState.completedInquiriesCount;

    let totalSaved = 0;
    visibleListings.forEach((item) => {
        if (item.type === "DONATE") {
            totalSaved += 250;
        } else {
            const price = Number(item.price) || 0;
            totalSaved += Math.round(price * 0.45);
        }
    });
    totalSaved += liveStatsState.completedInquiriesCount * 150;

    const rehomedEl = document.getElementById("statItemsRehomed");
    const savedEl = document.getElementById("statStudentSaved");
    const studentsEl = document.getElementById("statActiveStudents");

    if (rehomedEl) rehomedEl.textContent = totalItemsRehomed.toLocaleString();
    if (savedEl) savedEl.textContent = formatPesoSaved(totalSaved);
    if (studentsEl) studentsEl.textContent = liveStatsState.usersCount.toLocaleString();
}

function applyFirestoreListings(rawListings) {
    const existingMessagesMap = new Map(items.map((i) => [String(i.id), i.messages]));
    items = rawListings.map((docItem) => {
        const createdAtMs = extractTimestampMs(docItem);
        return {
            ...docItem,
            id: String(docItem.id),
            price: Number(docItem.price) || 0,
            type: docItem.type || "SELL",
            category: docItem.category || "Books & Reviewers",
            condition: docItem.condition || "Good",
            seller: docItem.seller || "QCU Student",
            section: docItem.section || "QCU",
            meetup: docItem.meetup || "Main Gate",
            description: docItem.description || "Available for campus meetup.",
            gradient: docItem.gradient || (docItem.type === "DONATE" ? "from-emerald-500 to-teal-700" : "from-blue-600 to-indigo-700"),
            icon: docItem.icon || (docItem.type === "DONATE" ? "gift" : "package"),
            saved: savedItemIds.has(String(docItem.id)),
            claimed: Boolean(docItem.claimed),
            createdAtMs: createdAtMs,
            messages: existingMessagesMap.get(String(docItem.id)) || [
                {
                    sender: docItem.seller || "Seller",
                    text: docItem.type === "DONATE"
                        ? `Hi! I'm donating this item for free. Send an inquiry to coordinate pickup at ${docItem.meetup || "campus"}.`
                        : `Hi! Thanks for checking out my listing. Send an inquiry to arrange a meetup at ${docItem.meetup || "campus"}!`,
                    time: formatTimeAgo(createdAtMs)
                }
            ]
        };
    });
    updateSavedBadge();
    renderMarketplace();
}

function showFirestoreBanner(mode) {
    const banner = document.getElementById("firestoreStatusBanner");
    const iconBox = document.getElementById("firestoreBannerIcon");
    const titleEl = document.getElementById("firestoreBannerTitle");
    const descEl = document.getElementById("firestoreBannerDesc");
    const actionsEl = document.getElementById("firestoreBannerActions");
    if (!banner) return;

    if (mode === "hidden") {
        banner.classList.add("hidden");
        return;
    }

    banner.classList.remove("hidden");

    if (mode === "logged-out") {
        banner.className = "mb-6 p-4 rounded-2xl border border-blue-200 bg-blue-50/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs";
        iconBox.className = "w-9 h-9 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0";
        iconBox.innerHTML = `<i data-lucide="log-in" class="w-5 h-5"></i>`;
        titleEl.textContent = "Sign in to sync live campus listings";
        descEl.textContent = "Showing sample items right now. Log in with your QCU account to load live Firestore listings, post items, and send inquiries.";
        actionsEl.innerHTML = `
            <a href="login.html" class="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">
                Log In
            </a>
            <a href="register.html" class="px-3.5 py-2 rounded-xl bg-white border border-blue-200 hover:bg-blue-100/60 text-blue-700 text-xs font-semibold">
                Register
            </a>
        `;
    } else if (mode === "permission-denied") {
        banner.className = "mb-6 p-4 rounded-2xl border border-amber-300 bg-amber-50/95 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs";
        iconBox.className = "w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0";
        iconBox.innerHTML = `<i data-lucide="shield-alert" class="w-5 h-5"></i>`;
        titleEl.textContent = "Firestore permissions blocked reading live listings";
        descEl.textContent = "Update your Firestore Security Rules in Firebase Console or connect your own Firebase project config.";
        actionsEl.innerHTML = `
            <button type="button" onclick="copyFirestoreRules()" class="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer">
                Copy Firestore Rules
            </button>
            <button type="button" onclick="openFirebaseSetupModal()" class="px-3.5 py-2 rounded-xl bg-white border border-amber-300 hover:bg-amber-100/60 text-amber-900 text-xs font-semibold cursor-pointer">
                Setup / Config
            </button>
        `;
    }

    if (window.lucide) {
        window.lucide.createIcons();
    }
}

// -------------------- 3. AUTHENTICATION STATE & LOGOUT --------------------
async function handleMarketplaceAuthClick() {
    if (auth.currentUser) {
        try {
            await signOut(auth);
            showToast("Signed out of ThriftDat.");
            window.location.href = "index.html";
        } catch (error) {
            showToast("Unable to sign out: " + error.message, "error");
        }
    } else {
        window.location.href = "login.html";
    }
}

onAuthStateChanged(auth, async (user) => {
    const adminPanelBtn = document.getElementById("adminPanelBtn");
    const authLabel = document.getElementById("marketplaceAuthLabel");
    const sellerNameInput = document.getElementById("sellerName");
    const syncLabel = document.getElementById("liveStatsSyncLabel");

    if (typeof liveStatsState.unsubscribeAll === "function") {
        liveStatsState.unsubscribeAll();
        liveStatsState.unsubscribeAll = null;
    }

    if (user) {
        if (authLabel) authLabel.textContent = "Log Out";
        if (sellerNameInput && !sellerNameInput.value) {
            sellerNameInput.value = user.displayName || user.email.split("@")[0];
        }

        const isAdmin = await checkUserIsAdmin(user);
        state.isAdminUser = isAdmin;

        if (isAdmin) {
            adminPanelBtn?.classList.remove("hidden");
            adminPanelBtn?.classList.add("inline-flex");
        } else {
            adminPanelBtn?.classList.add("hidden");
            adminPanelBtn?.classList.remove("inline-flex");
        }

        showFirestoreBanner("hidden");

        liveStatsState.unsubscribeAll = subscribeToMarketplaceData({
            user,
            isAdmin,
            onListingsUpdate: (rawListings) => {
                liveStatsState.listings = rawListings;
                applyFirestoreListings(rawListings);
                updateRealtimeStatsUI();
                showFirestoreBanner("hidden");
                if (syncLabel) syncLabel.textContent = "Live Firestore Sync";
            },
            onListingsError: (error) => {
                console.warn("Realtime listings warning:", error.message);
                if (error.code === "permission-denied") {
                    if (items.length === 0) items = [...SAMPLE_CAMPUS_ITEMS];
                    liveStatsState.listings = items;
                    updateRealtimeStatsUI();
                    renderMarketplace();
                    showFirestoreBanner("permission-denied");
                    if (syncLabel) syncLabel.textContent = "Rules Update Needed";
                }
            },
            onUsersUpdate: (count) => {
                liveStatsState.usersCount = count;
                updateRealtimeStatsUI();
            },
            onCompletedCountUpdate: (count) => {
                liveStatsState.completedInquiriesCount = count;
                updateRealtimeStatsUI();
            }
        });
    } else {
        state.isAdminUser = false;
        if (items.length === 0) items = [...SAMPLE_CAMPUS_ITEMS];
        liveStatsState.listings = items;
        liveStatsState.usersCount = Math.max(1, liveStatsState.usersCount);
        updateRealtimeStatsUI();
        renderMarketplace();
        showFirestoreBanner("logged-out");

        if (syncLabel) syncLabel.textContent = "Sign in for Live Sync";
        if (authLabel) authLabel.textContent = "Log In";
        adminPanelBtn?.classList.add("hidden");
        adminPanelBtn?.classList.remove("inline-flex");
    }

    if (window.lucide) {
        window.lucide.createIcons();
    }
});

// -------------------- 4. CATEGORY PILLS, FILTERS & SORTING --------------------
function renderCategoryPills() {
    const container = document.getElementById("categoryFilterBar");
    if (!container) return;

    container.innerHTML = CATEGORIES.map((cat) => {
        const isActive = state.selectedCategory === cat.id;
        const activeClasses = cat.id === "Free/Donations"
            ? (isActive ? "bg-emerald-600 text-white border-emerald-600 shadow-sm" : "bg-emerald-50/80 text-emerald-700 border-emerald-200 hover:bg-emerald-100")
            : (isActive ? "bg-blue-600 text-white border-blue-600 shadow-sm" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900");

        return `
            <button 
                type="button"
                onclick="selectCategory('${cat.id}')" 
                class="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${activeClasses}"
            >
                <i data-lucide="${cat.icon}" class="w-3.5 h-3.5"></i>
                <span>${cat.label}</span>
            </button>
        `;
    }).join("");

    if (window.lucide) {
        window.lucide.createIcons();
    }
}

function selectCategory(categoryId) {
    state.selectedCategory = categoryId;
    if (categoryId === "Free/Donations") {
        state.typeFilter = "DONATE";
        syncTypeTabs();
    } else if (state.typeFilter === "DONATE" && categoryId !== "All") {
        state.typeFilter = "ALL";
        syncTypeTabs();
    }
    renderCategoryPills();
    renderMarketplace();
}

function setTypeFilter(type) {
    state.typeFilter = type;
    if (type === "DONATE") {
        state.selectedCategory = "Free/Donations";
    } else if (state.selectedCategory === "Free/Donations") {
        state.selectedCategory = "All";
    }
    syncTypeTabs();
    renderCategoryPills();
    renderMarketplace();
}

function syncTypeTabs() {
    document.querySelectorAll(".type-tab").forEach((btn) => {
        btn.classList.remove("bg-white", "text-slate-900", "shadow-sm");
        btn.classList.add("text-slate-300", "hover:text-white");
    });
    const activeTab = document.getElementById(`tab-${state.typeFilter}`);
    if (activeTab) {
        activeTab.classList.remove("text-slate-300", "hover:text-white");
        activeTab.classList.add("bg-white", "text-slate-900", "shadow-sm");
    }
}

function handleSearch(val) {
    state.searchQuery = val.trim().toLowerCase();
    document.getElementById("searchInputDesktop").value = val;
    document.getElementById("searchInputMobile").value = val;

    const hasVal = val.length > 0;
    document.getElementById("clearSearchDesktop").classList.toggle("hidden", !hasVal);
    document.getElementById("clearSearchMobile").classList.toggle("hidden", !hasVal);

    renderMarketplace();
}

function clearSearch() {
    handleSearch("");
}

function toggleSavedFilter() {
    state.onlySaved = !state.onlySaved;
    const btn = document.getElementById("savedFilterBtn");
    if (state.onlySaved) {
        btn.classList.remove("bg-white", "text-slate-600", "border-slate-200");
        btn.classList.add("bg-amber-50", "text-amber-700", "border-amber-300");
    } else {
        btn.classList.add("bg-white", "text-slate-600", "border-slate-200");
        btn.classList.remove("bg-amber-50", "text-amber-700", "border-amber-300");
    }
    renderMarketplace();
}

function handleSort(sortVal) {
    state.sortBy = sortVal;
    renderMarketplace();
}

function resetAllFilters() {
    state.searchQuery = "";
    state.selectedCategory = "All";
    state.typeFilter = "ALL";
    state.onlySaved = false;
    state.sortBy = "newest";

    document.getElementById("searchInputDesktop").value = "";
    document.getElementById("searchInputMobile").value = "";
    document.getElementById("clearSearchDesktop").classList.add("hidden");
    document.getElementById("clearSearchMobile").classList.add("hidden");
    document.getElementById("sortSelect").value = "newest";

    const savedBtn = document.getElementById("savedFilterBtn");
    savedBtn.classList.add("bg-white", "text-slate-600", "border-slate-200");
    savedBtn.classList.remove("bg-amber-50", "text-amber-700", "border-amber-300");

    syncTypeTabs();
    renderCategoryPills();
    renderMarketplace();
}

// -------------------- 5. RENDER MARKETPLACE CARDS --------------------
function renderMarketplace() {
    const grid = document.getElementById("itemsGrid");
    const emptyState = document.getElementById("emptyState");
    const heading = document.getElementById("gridHeading");
    const countText = document.getElementById("resultsCountText");
    if (!grid) return;

    let filtered = items.filter((item) => {
        if (item.isHidden === true) return false;
        if (state.onlySaved && !item.saved) return false;

        if (state.typeFilter === "SELL" && item.type !== "SELL") return false;
        if (state.typeFilter === "DONATE" && item.type !== "DONATE") return false;

        if (state.selectedCategory === "Free/Donations") {
            if (item.type !== "DONATE") return false;
        } else if (state.selectedCategory !== "All") {
            if (item.category !== state.selectedCategory) return false;
        }

        if (state.searchQuery) {
            const haystack = `${item.title} ${item.category} ${item.description} ${item.seller} ${item.section} ${item.meetup}`.toLowerCase();
            if (!haystack.includes(state.searchQuery)) return false;
        }

        return true;
    });

    if (state.sortBy === "price-low") {
        filtered.sort((a, b) => Number(a.price) - Number(b.price));
    } else if (state.sortBy === "price-high") {
        filtered.sort((a, b) => Number(b.price) - Number(a.price));
    } else if (state.sortBy === "free-first") {
        filtered.sort((a, b) => (a.type === "DONATE" ? -1 : 1) - (b.type === "DONATE" ? -1 : 1));
    } else {
        filtered.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
    }

    if (state.onlySaved) {
        heading.textContent = "Your Saved Campus Items";
    } else if (state.typeFilter === "DONATE") {
        heading.textContent = "Free & Donated Student Gear";
    } else if (state.selectedCategory !== "All") {
        heading.textContent = state.selectedCategory;
    } else {
        heading.textContent = "Campus Marketplace Feed";
    }
    countText.textContent = `Showing ${filtered.length} ${filtered.length === 1 ? "listing" : "listings"} available on campus`;

    if (filtered.length === 0) {
        grid.innerHTML = "";
        emptyState.classList.remove("hidden");
        if (window.lucide) window.lucide.createIcons();
        return;
    } else {
        emptyState.classList.add("hidden");
    }

    grid.innerHTML = filtered.map((item) => {
        const isDonate = item.type === "DONATE";
        const postedLabel = formatTimeAgo(item.createdAtMs || Date.now());
        const priceBadge = isDonate
            ? `<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500 text-white text-xs font-extrabold shadow-sm">
                 <i data-lucide="gift" class="w-3.5 h-3.5"></i> FREE / DONATE
               </span>`
            : `<span class="inline-flex items-center px-2.5 py-1 rounded-lg bg-white text-slate-900 text-xs font-extrabold shadow-sm">
                 ₱${Number(item.price).toLocaleString()}
               </span>`;

        const conditionColors = {
            "Like New": "bg-blue-100 text-blue-800 border-blue-200",
            "Good": "bg-amber-100 text-amber-800 border-amber-200",
            "Used": "bg-slate-100 text-slate-700 border-slate-200"
        };
        const condClass = conditionColors[item.condition] || "bg-slate-100 text-slate-700";

        const actionLabel = item.claimed
            ? (isDonate ? "Claim Requested" : "Inquiry Sent")
            : (isDonate ? "Claim Free Item" : "Message Seller");

        const actionBtnStyle = item.claimed
            ? "bg-slate-100 text-slate-600 border border-slate-200"
            : (isDonate
                ? "bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm shadow-emerald-600/20"
                : "bg-blue-600 hover:bg-blue-700 text-white shadow-sm shadow-blue-600/20");

        return `
            <article onclick="openDetailModal('${escapeInquiryText(item.id)}')" class="group bg-white rounded-2xl border border-slate-200/90 hover:border-blue-300 shadow-sm hover:shadow-xl hover:-translate-y-0.5 transition-all duration-200 flex flex-col overflow-hidden cursor-pointer">
                
                <div class="relative h-40 bg-gradient-to-br ${item.gradient} p-4 flex flex-col justify-between overflow-hidden">
                    <div class="absolute -right-6 -bottom-6 w-28 h-28 rounded-full bg-white/10 pointer-events-none"></div>

                    <div class="flex items-center justify-between gap-2 z-10">
                        ${priceBadge}
                        <span data-created-ms="${item.createdAtMs || Date.now()}" class="text-[11px] font-semibold text-white bg-black/30 backdrop-blur-sm px-2.5 py-0.5 rounded-md">
                            ${postedLabel}
                        </span>
                    </div>

                    <div class="my-auto flex items-center justify-center z-10">
                        <div class="w-14 h-14 rounded-2xl bg-white/20 backdrop-blur-md border border-white/25 flex items-center justify-center text-white group-hover:scale-110 transition-transform duration-200 shadow-md">
                            <i data-lucide="${item.icon}" class="w-7 h-7"></i>
                        </div>
                    </div>

                    <div class="z-10 flex items-center justify-between">
                        <span class="text-[11px] font-semibold text-white/95 tracking-wide truncate">
                            ${escapeInquiryText(item.category)}
                        </span>
                    </div>
                </div>

                <div class="p-4 flex-1 flex flex-col justify-between">
                    <div>
                        <div class="flex items-center justify-between gap-2 mb-2">
                            <span class="px-2 py-0.5 rounded-md border text-[11px] font-bold ${condClass}">
                                ${escapeInquiryText(item.condition)}
                            </span>
                            <span class="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 truncate">
                                <i data-lucide="map-pin" class="w-3 h-3 text-rose-500 shrink-0"></i>
                                <span class="truncate">${escapeInquiryText(item.meetup)}</span>
                            </span>
                        </div>

                        <h3 class="font-bold text-slate-900 text-base leading-snug line-clamp-2 group-hover:text-blue-600 transition-colors">
                            ${escapeInquiryText(item.title)}
                        </h3>

                        <p class="text-xs text-slate-500 mt-1.5 line-clamp-2 leading-relaxed">
                            ${escapeInquiryText(item.description)}
                        </p>
                    </div>

                    <div class="mt-4 pt-3 border-t border-slate-100">
                        <div class="flex items-center justify-between gap-2 mb-3">
                            <div class="flex items-center gap-2 min-w-0">
                                <div class="w-6 h-6 rounded-full bg-slate-200 text-slate-700 font-bold text-[10px] flex items-center justify-center shrink-0">
                                    ${getInitials(item.seller)}
                                </div>
                                <span class="text-xs font-semibold text-slate-700 truncate">${escapeInquiryText(item.seller)}</span>
                            </div>
                            <span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-bold shrink-0">
                                ${escapeInquiryText(item.section)}
                            </span>
                        </div>

                        <div class="flex items-center gap-2">
                            <button 
                                type="button"
                                onclick="event.stopPropagation(); openDetailModal('${escapeInquiryText(item.id)}')"
                                class="flex-1 py-2 px-3 rounded-xl text-xs font-semibold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${actionBtnStyle}"
                            >
                                <i data-lucide="${item.claimed ? 'check' : (isDonate ? 'hand-heart' : 'message-circle')}" class="w-3.5 h-3.5"></i>
                                <span>${actionLabel}</span>
                            </button>

                            <button 
                                type="button"
                                onclick="event.stopPropagation(); toggleSaveItem('${escapeInquiryText(item.id)}')"
                                title="${item.saved ? 'Remove from Saved' : 'Save Item'}"
                                class="p-2 rounded-xl border transition-colors cursor-pointer ${item.saved ? 'bg-amber-50 border-amber-300 text-amber-600' : 'bg-white border-slate-200 text-slate-400 hover:text-slate-700 hover:bg-slate-50'}"
                            >
                                <i data-lucide="bookmark" class="w-4 h-4 ${item.saved ? 'fill-amber-500' : ''}"></i>
                            </button>
                        </div>
                    </div>
                </div>
            </article>
        `;
    }).join("");

    if (window.lucide) {
        window.lucide.createIcons();
    }
}

// -------------------- 6. SAVE / BOOKMARK & POST LISTING --------------------
function toggleSaveItem(id) {
    const item = items.find((i) => String(i.id) === String(id));
    if (!item) return;

    item.saved = !item.saved;
    if (item.saved) {
        savedItemIds.add(String(id));
    } else {
        savedItemIds.delete(String(id));
    }

    updateSavedBadge();
    renderMarketplace();
    if (String(state.activeItemId) === String(id)) {
        updateDetailSaveButton(item);
    }
    showToast(item.saved ? `Saved "${item.title}" to bookmarks` : "Removed from saved items");
}

function toggleSaveFromDetail() {
    if (state.activeItemId) {
        toggleSaveItem(state.activeItemId);
    }
}

function updateSavedBadge() {
    const count = items.filter((i) => i.saved).length;
    const badge = document.getElementById("savedCountBadge");
    if (badge) badge.textContent = count;
}

function openPostModal() {
    const modal = document.getElementById("postItemModal");
    const sellerNameInput = document.getElementById("sellerName");
    if (sellerNameInput && !sellerNameInput.value && auth.currentUser) {
        sellerNameInput.value = auth.currentUser.displayName || auth.currentUser.email.split("@")[0];
    }
    modal.classList.remove("hidden");
    modal.classList.add("flex");
    togglePriceInput();
    if (window.lucide) window.lucide.createIcons();
}

function closePostModal() {
    const modal = document.getElementById("postItemModal");
    modal.classList.add("hidden");
    modal.classList.remove("flex");
}

function togglePriceInput() {
    const checkedRadio = document.querySelector('input[name="listingType"]:checked');
    const selectedType = checkedRadio ? checkedRadio.value : "SELL";
    const priceInput = document.getElementById("itemPrice");
    if (selectedType === "DONATE") {
        priceInput.value = "";
        priceInput.placeholder = "Free (₱0)";
        priceInput.disabled = true;
        priceInput.required = false;
    } else {
        priceInput.disabled = false;
        priceInput.required = true;
        priceInput.placeholder = "250";
    }
}

async function handlePostSubmit(event) {
    event.preventDefault();

    const listingType = document.querySelector('input[name="listingType"]:checked').value;
    const title = document.getElementById("itemTitle").value.trim();
    const category = document.getElementById("itemCategory").value;
    const priceVal = listingType === "DONATE" ? 0 : parseInt(document.getElementById("itemPrice").value, 10) || 0;
    const condition = document.getElementById("itemCondition").value;
    const meetup = document.getElementById("itemMeetup").value;
    const seller = document.getElementById("sellerName").value.trim() || "Student Seller";
    const section = document.getElementById("sellerSection").value.trim() || "QCU Student";
    const description = document.getElementById("itemDescription").value.trim();

    const categoryStyles = {
        "Books & Reviewers": { gradient: "from-blue-600 to-indigo-700", icon: "book-open" },
        "Electronics & Peripherals": { gradient: "from-violet-600 to-indigo-800", icon: "cpu" },
        "Uniforms & Bags": { gradient: "from-emerald-500 to-teal-700", icon: "shirt" },
        "Dorm & Supplies": { gradient: "from-amber-500 to-orange-600", icon: "lamp-desk" }
    };
    const style = listingType === "DONATE"
        ? { gradient: "from-emerald-500 to-teal-700", icon: categoryStyles[category]?.icon || "gift" }
        : (categoryStyles[category] || { gradient: "from-blue-600 to-indigo-700", icon: "package" });

    const submitBtn = document.getElementById("postItemSubmitBtn");
    submitBtn.disabled = true;

    try {
        const docRef = await saveListing({
            title,
            category,
            type: listingType,
            price: priceVal,
            condition,
            seller,
            section,
            meetup,
            description,
            gradient: style.gradient,
            icon: style.icon
        });
        pendingListingTimestamps.set(docRef.id, Date.now());

        document.getElementById("postItemForm").reset();
        togglePriceInput();
        closePostModal();

        state.selectedCategory = "All";
        state.typeFilter = "ALL";
        state.onlySaved = false;
        syncTypeTabs();
        renderCategoryPills();

        showToast(
            listingType === "DONATE"
                ? `Your free donation "${title}" is now live!`
                : `Listed "${title}" for ₱${priceVal.toLocaleString()}!`
        );
    } catch (error) {
        console.error("Error saving listing:", error);
        showToast(error.message || "Unable to post listing. Please log in first.", "error");
    } finally {
        submitBtn.disabled = false;
    }
}

// -------------------- 7. SELLER & BUYER INQUIRIES MODALS --------------------
async function openSellerInquiriesModal() {
    const modal = document.getElementById("sellerInquiriesModal");
    const list = document.getElementById("sellerInquiriesList");

    modal.classList.remove("hidden");
    modal.classList.add("flex");

    list.innerHTML = `<div class="text-center py-8"><p class="text-sm text-slate-500">Loading inquiries...</p></div>`;
    if (window.lucide) window.lucide.createIcons();

    try {
        const inquiries = await loadSellerInquiries();
        inquiries.sort((a, b) => extractTimestampMs(b) - extractTimestampMs(a));

        if (inquiries.length === 0) {
            list.innerHTML = `
                <div class="text-center py-8">
                    <i data-lucide="inbox" class="w-10 h-10 mx-auto text-slate-300"></i>
                    <p class="text-sm text-slate-500 mt-3">You don't have any inquiries yet.</p>
                </div>
            `;
            if (window.lucide) window.lucide.createIcons();
            return;
        }

        list.innerHTML = inquiries.map((inquiry) => `
            <div class="border border-slate-200 rounded-2xl p-4 space-y-3">
                <div class="flex items-start justify-between gap-3">
                    <div>
                        <h4 class="font-bold text-slate-900">${escapeInquiryText(inquiry.listingTitle)}</h4>
                        <p class="text-xs text-slate-500 mt-0.5">
                            ${escapeInquiryText(inquiry.listingType)} • From <strong>${escapeInquiryText(inquiry.buyerName || "QCU Student")}</strong> • ${formatTimeAgo(extractTimestampMs(inquiry))}
                        </p>
                    </div>

                    <select
                        id="status-${escapeInquiryText(inquiry.id)}"
                        onchange="changeInquiryStatus('${escapeInquiryText(inquiry.id)}', this.value)"
                        class="text-xs font-semibold px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                    >
                        <option value="Pending" ${inquiry.status === "Pending" ? "selected" : ""}>Pending</option>
                        <option value="Accepted" ${inquiry.status === "Accepted" ? "selected" : ""}>Accepted</option>
                        <option value="Declined" ${inquiry.status === "Declined" ? "selected" : ""}>Declined</option>
                        <option value="Completed" ${inquiry.status === "Completed" ? "selected" : ""}>Completed</option>
                    </select>
                </div>

                <div class="bg-slate-50 rounded-xl p-3">
                    <p class="text-xs text-slate-500 mb-1">Buyer's Message</p>
                    <p class="text-sm text-slate-700 whitespace-pre-wrap">${escapeInquiryText(inquiry.message)}</p>
                </div>

                ${inquiry.reply ? `
                    <div class="bg-blue-50 rounded-xl p-3">
                        <p class="text-xs text-blue-600 font-semibold mb-1">Your Reply</p>
                        <p class="text-sm text-slate-700 whitespace-pre-wrap">${escapeInquiryText(inquiry.reply)}</p>
                    </div>
                ` : ""}

                <div class="space-y-2">
                    <textarea
                        id="replyInput-${escapeInquiryText(inquiry.id)}"
                        rows="2"
                        maxlength="1000"
                        placeholder="Write a reply to the buyer..."
                        class="w-full border border-slate-200 rounded-xl p-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y"
                    ></textarea>

                    <button
                        type="button"
                        onclick="sendSellerReply('${escapeInquiryText(inquiry.id)}')"
                        class="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm py-2.5 rounded-xl transition-colors cursor-pointer"
                    >
                        <i data-lucide="send" class="w-4 h-4 inline-block mr-1"></i>
                        Send Reply
                    </button>
                </div>
            </div>
        `).join("");

        if (window.lucide) window.lucide.createIcons();
    } catch (error) {
        console.error("Error loading seller inquiries:", error);
        list.innerHTML = `<div class="text-center py-8"><p class="text-sm text-red-500">${escapeInquiryText(error.message || "Unable to load inquiries.")}</p></div>`;
    }
}

function closeSellerInquiriesModal() {
    const modal = document.getElementById("sellerInquiriesModal");
    modal.classList.add("hidden");
    modal.classList.remove("flex");
}

async function openBuyerInquiriesModal() {
    const modal = document.getElementById("buyerInquiriesModal");
    const list = document.getElementById("buyerInquiriesList");

    modal.classList.remove("hidden");
    modal.classList.add("flex");

    list.innerHTML = `<div class="text-center py-8"><p class="text-sm text-slate-500">Loading your inquiries...</p></div>`;
    if (window.lucide) window.lucide.createIcons();

    try {
        const inquiries = await loadBuyerInquiries();
        inquiries.sort((a, b) => extractTimestampMs(b) - extractTimestampMs(a));

        if (inquiries.length === 0) {
            list.innerHTML = `
                <div class="text-center py-8">
                    <i data-lucide="inbox" class="w-10 h-10 mx-auto text-slate-300"></i>
                    <p class="text-sm text-slate-500 mt-3">You haven't sent any inquiries yet.</p>
                </div>
            `;
            if (window.lucide) window.lucide.createIcons();
            return;
        }

        list.innerHTML = inquiries.map((inquiry) => `
            <div class="border border-slate-200 rounded-2xl p-4 space-y-3">
                <div class="flex items-start justify-between gap-2">
                    <div>
                        <h4 class="font-bold text-slate-900">${escapeInquiryText(inquiry.listingTitle)}</h4>
                        <p class="text-xs text-slate-500 mt-0.5">
                            ${escapeInquiryText(inquiry.listingType)} • Seller: ${escapeInquiryText(inquiry.sellerName || "QCU Student")} • ${formatTimeAgo(extractTimestampMs(inquiry))}
                        </p>
                    </div>
                    <span class="inline-block px-3 py-1 rounded-full text-xs font-semibold shrink-0
                        ${inquiry.status === "Accepted" ? "bg-green-100 text-green-700" :
                          inquiry.status === "Declined" ? "bg-red-100 text-red-700" :
                          inquiry.status === "Completed" ? "bg-blue-100 text-blue-700" :
                          "bg-yellow-100 text-yellow-700"}">
                        ${escapeInquiryText(inquiry.status)}
                    </span>
                </div>

                <div class="bg-slate-50 rounded-xl p-3">
                    <p class="text-xs text-slate-500 mb-1">Your Message</p>
                    <p class="text-sm text-slate-700 whitespace-pre-wrap">${escapeInquiryText(inquiry.message)}</p>
                </div>

                ${inquiry.reply ? `
                    <div class="bg-blue-50 rounded-xl p-3">
                        <p class="text-xs text-blue-600 font-semibold mb-1">Seller's Reply</p>
                        <p class="text-sm text-slate-700 whitespace-pre-wrap">${escapeInquiryText(inquiry.reply)}</p>
                    </div>
                ` : `
                    <div class="bg-slate-50 rounded-xl p-3">
                        <p class="text-sm text-slate-500 italic">Awaiting seller reply...</p>
                    </div>
                `}
            </div>
        `).join("");

        if (window.lucide) window.lucide.createIcons();
    } catch (error) {
        console.error("Error loading buyer inquiries:", error);
        list.innerHTML = `<div class="text-center py-8"><p class="text-sm text-red-500">${escapeInquiryText(error.message || "Unable to load your inquiries.")}</p></div>`;
    }
}

function closeBuyerInquiriesModal() {
    const modal = document.getElementById("buyerInquiriesModal");
    modal.classList.add("hidden");
    modal.classList.remove("flex");
}

async function sendSellerReply(inquiryId) {
    const textarea = document.getElementById(`replyInput-${inquiryId}`);
    const replyText = textarea ? textarea.value.trim() : "";

    if (!replyText) {
        showToast("Please write a reply first.", "error");
        return;
    }

    try {
        await replyToInquiry(inquiryId, replyText);
        showToast("Reply sent successfully!");
        await openSellerInquiriesModal();
    } catch (error) {
        console.error("Error sending reply:", error);
        showToast("Unable to send reply. Please try again.", "error");
    }
}

async function changeInquiryStatus(inquiryId, newStatus) {
    try {
        await updateInquiryStatus(inquiryId, newStatus);
        showToast(`Inquiry marked as ${newStatus}!`);
        await openSellerInquiriesModal();
    } catch (error) {
        console.error("Error updating inquiry status:", error);
        showToast("Unable to update inquiry status. Please try again.", "error");
    }
}

// -------------------- 8. ADMIN COMMAND CENTER --------------------
async function openAdminPanel() {
    const modal = document.getElementById("adminPanelModal");
    modal.classList.remove("hidden");
    modal.classList.add("flex");
    renderAdminSubFilters();
    await refreshAdminPanelData();
    if (window.lucide) window.lucide.createIcons();
}

function closeAdminPanel() {
    const modal = document.getElementById("adminPanelModal");
    modal.classList.add("hidden");
    modal.classList.remove("flex");
}

async function refreshAdminPanelData() {
    const container = document.getElementById("adminPanelContent");
    if (container) {
        container.innerHTML = `<div class="text-center py-10 text-sm text-slate-500">Loading live Firestore records...</div>`;
    }

    try {
        const data = await fetchAdminDashboardData();
        adminState.listings = data.listings;
        adminState.users = data.users;
        adminState.inquiries = data.inquiries.sort((a, b) => extractTimestampMs(b) - extractTimestampMs(a));

        updateAdminKpis();
        renderAdminTabContent();
    } catch (error) {
        console.error("Error loading admin panel data:", error);
        if (container) {
            container.innerHTML = `
                <div class="text-center py-10">
                    <p class="text-sm text-red-600 font-semibold">Unable to load admin records: ${escapeInquiryText(error.message)}</p>
                    <button type="button" onclick="openFirebaseSetupModal()" class="mt-3 px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold cursor-pointer">
                        Check Firestore Rules
                    </button>
                </div>
            `;
        }
    }
}

function updateAdminKpis() {
    const totalListings = adminState.listings.length;
    const hiddenListings = adminState.listings.filter((l) => l.isHidden === true).length;
    const activeListings = totalListings - hiddenListings;
    const totalUsers = adminState.users.length;
    const totalInquiries = adminState.inquiries.length;
    const completedDeals = adminState.inquiries.filter((inq) => inq.status === "Completed").length;

    const kpiTotal = document.getElementById("adminKpiTotalListings");
    const kpiBreakdown = document.getElementById("adminKpiListingBreakdown");
    const kpiHidden = document.getElementById("adminKpiHiddenListings");
    const kpiUsers = document.getElementById("adminKpiUsers");
    const kpiInquiries = document.getElementById("adminKpiInquiries");
    const kpiDeals = document.getElementById("adminKpiDeals");

    if (kpiTotal) kpiTotal.textContent = totalListings.toLocaleString();
    if (kpiBreakdown) kpiBreakdown.textContent = `${activeListings} active • ${hiddenListings} hidden`;
    if (kpiHidden) kpiHidden.textContent = hiddenListings.toLocaleString();
    if (kpiUsers) kpiUsers.textContent = totalUsers.toLocaleString();
    if (kpiInquiries) kpiInquiries.textContent = totalInquiries.toLocaleString();
    if (kpiDeals) kpiDeals.textContent = `${completedDeals} completed ${completedDeals === 1 ? "deal" : "deals"}`;
}

function switchAdminTab(tabName) {
    adminState.activeTab = tabName;
    adminState.subFilter = "all";

    document.querySelectorAll(".admin-tab").forEach((btn) => {
        btn.classList.remove("bg-white", "text-slate-900", "shadow-2xs");
        btn.classList.add("text-slate-600");
    });
    const activeBtn = document.getElementById(`adminTab-${tabName}`);
    if (activeBtn) {
        activeBtn.classList.remove("text-slate-600");
        activeBtn.classList.add("bg-white", "text-slate-900", "shadow-2xs");
    }

    renderAdminSubFilters();
    renderAdminTabContent();
}

function renderAdminSubFilters() {
    const container = document.getElementById("adminSubFilters");
    if (!container) return;

    const filterMap = {
        listings: [
            { id: "all", label: "All" },
            { id: "active", label: "Active" },
            { id: "hidden", label: "Hidden" },
            { id: "SELL", label: "For Sale" },
            { id: "DONATE", label: "Free / Donate" }
        ],
        users: [
            { id: "all", label: "All Students" },
            { id: "admin", label: "Admins" },
            { id: "student", label: "Regular Students" }
        ],
        inquiries: [
            { id: "all", label: "All" },
            { id: "Pending", label: "Pending" },
            { id: "Accepted", label: "Accepted" },
            { id: "Completed", label: "Completed" },
            { id: "Declined", label: "Declined" }
        ]
    };

    const filters = filterMap[adminState.activeTab] || [];
    container.innerHTML = filters.map((f) => {
        const isActive = adminState.subFilter === f.id;
        return `
            <button
                type="button"
                onclick="setAdminSubFilter('${f.id}')"
                class="px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                    isActive
                        ? "bg-purple-600 text-white border-purple-600"
                        : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                }"
            >
                ${f.label}
            </button>
        `;
    }).join("");
}

function setAdminSubFilter(filterId) {
    adminState.subFilter = filterId;
    renderAdminSubFilters();
    renderAdminTabContent();
}

function handleAdminSearch(val) {
    adminState.searchQuery = val.trim().toLowerCase();
    renderAdminTabContent();
}

function renderAdminTabContent() {
    const container = document.getElementById("adminPanelContent");
    if (!container) return;

    const q = adminState.searchQuery;

    if (adminState.activeTab === "listings") {
        const filtered = adminState.listings.filter((item) => {
            if (adminState.subFilter === "active" && item.isHidden === true) return false;
            if (adminState.subFilter === "hidden" && item.isHidden !== true) return false;
            if (adminState.subFilter === "SELL" && item.type !== "SELL") return false;
            if (adminState.subFilter === "DONATE" && item.type !== "DONATE") return false;
            if (q) {
                const hay = `${item.title} ${item.seller} ${item.section} ${item.category} ${item.description}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });

        if (filtered.length === 0) {
            container.innerHTML = `<div class="text-center py-10 text-sm text-slate-500">No listings match the current filter.</div>`;
            return;
        }

        container.innerHTML = filtered.map((item) => {
            const isHidden = item.isHidden === true;
            const priceText = item.type === "DONATE" ? "FREE / DONATE" : `₱${Number(item.price || 0).toLocaleString()}`;
            return `
                <div class="bg-white border ${isHidden ? "border-amber-300 bg-amber-50/30" : "border-slate-200"} rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-2xs">
                    <div class="space-y-1.5 min-w-0 flex-1">
                        <div class="flex flex-wrap items-center gap-2">
                            <span class="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${isHidden ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}">
                                ${isHidden ? "Hidden from Feed" : "Active"}
                            </span>
                            <span class="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 text-[11px] font-bold">
                                ${priceText}
                            </span>
                            <span class="text-xs text-slate-500">${escapeInquiryText(item.category || "General")} • ${formatTimeAgo(extractTimestampMs(item))}</span>
                        </div>

                        <h4 class="font-bold text-slate-900 text-base truncate">${escapeInquiryText(item.title || "Untitled Listing")}</h4>
                        <p class="text-xs text-slate-600 line-clamp-2">${escapeInquiryText(item.description || "No description provided.")}</p>

                        <div class="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 pt-1">
                            <span>Posted by: <strong class="text-slate-700">${escapeInquiryText(item.seller || "Student")}</strong> (${escapeInquiryText(item.section || "QCU")})</span>
                            <span>Condition: <strong class="text-slate-700">${escapeInquiryText(item.condition || "Good")}</strong></span>
                            <span>Meetup: <strong class="text-slate-700">${escapeInquiryText(item.meetup || "Campus")}</strong></span>
                        </div>

                        ${isHidden && item.moderationNote ? `
                            <div class="mt-1.5 px-3 py-1.5 rounded-xl bg-amber-100/70 text-amber-900 text-xs">
                                <strong>Moderation Note:</strong> ${escapeInquiryText(item.moderationNote)}
                            </div>
                        ` : ""}
                    </div>

                    <div class="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-2 shrink-0">
                        ${!isHidden ? `
                            <input
                                type="text"
                                id="modNote-${escapeInquiryText(item.id)}"
                                placeholder="Optional hide reason..."
                                class="px-3 py-1.5 rounded-xl border border-slate-200 text-xs outline-none focus:border-amber-500 w-full sm:w-48"
                            >
                        ` : ""}

                        <div class="flex items-center gap-2">
                            <button
                                type="button"
                                onclick="inspectAdminListing('${escapeInquiryText(item.id)}')"
                                class="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                            >
                                Inspect
                            </button>
                            <button
                                type="button"
                                onclick="toggleAdminListingVisibility('${escapeInquiryText(item.id)}', ${!isHidden})"
                                class="px-3.5 py-2 rounded-xl text-white text-xs font-semibold transition-colors cursor-pointer ${
                                    isHidden ? "bg-emerald-600 hover:bg-emerald-700" : "bg-amber-500 hover:bg-amber-600"
                                }"
                            >
                                ${isHidden ? "Restore Listing" : "Hide Listing"}
                            </button>
                            <button
                                type="button"
                                onclick="removeAdminListing('${escapeInquiryText(item.id)}')"
                                class="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition-colors cursor-pointer"
                            >
                                Delete
                            </button>
                        </div>
                    </div>
                </div>
            `;
        }).join("");
    } else if (adminState.activeTab === "users") {
        const filtered = adminState.users.filter((u) => {
            const isUserAdmin = u.role === "admin" || adminUIDs.includes(u.id);
            if (adminState.subFilter === "admin" && !isUserAdmin) return false;
            if (adminState.subFilter === "student" && isUserAdmin) return false;
            if (q) {
                const hay = `${u.fullName} ${u.email} ${u.studentNumber} ${u.id}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });

        if (filtered.length === 0) {
            container.innerHTML = `<div class="text-center py-10 text-sm text-slate-500">No student accounts match the current filter.</div>`;
            return;
        }

        container.innerHTML = filtered.map((u) => {
            const isUserAdmin = u.role === "admin" || adminUIDs.includes(u.id);
            return `
                <div class="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
                    <div class="flex items-center gap-3 min-w-0">
                        <div class="w-10 h-10 rounded-full bg-indigo-100 text-indigo-700 font-bold text-sm flex items-center justify-center shrink-0">
                            ${getInitials(u.fullName || u.email || "S")}
                        </div>
                        <div class="min-w-0">
                            <div class="flex items-center gap-2">
                                <h4 class="font-bold text-slate-900 text-sm truncate">${escapeInquiryText(u.fullName || "QCU Student")}</h4>
                                <span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${isUserAdmin ? "bg-purple-100 text-purple-800" : "bg-slate-100 text-slate-600"}">
                                    ${isUserAdmin ? "Admin" : "Student"}
                                </span>
                            </div>
                            <p class="text-xs text-slate-500 truncate">
                                ${escapeInquiryText(u.email || "No email")} ${u.studentNumber ? `• Student #: ${escapeInquiryText(u.studentNumber)}` : ""}
                            </p>
                            <p class="text-[11px] text-slate-400 mt-0.5">Joined ${formatTimeAgo(extractTimestampMs(u))}</p>
                        </div>
                    </div>

                    <div class="flex items-center gap-2 shrink-0">
                        <button
                            type="button"
                            onclick="toggleUserAdminRole('${escapeInquiryText(u.id)}', ${!isUserAdmin})"
                            class="px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                                isUserAdmin
                                    ? "border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700"
                                    : "border-purple-200 bg-purple-50 hover:bg-purple-100 text-purple-700"
                            }"
                        >
                            ${isUserAdmin ? "Set as Student" : "Promote to Admin"}
                        </button>
                    </div>
                </div>
            `;
        }).join("");
    } else if (adminState.activeTab === "inquiries") {
        const filtered = adminState.inquiries.filter((inq) => {
            if (adminState.subFilter !== "all" && inq.status !== adminState.subFilter) return false;
            if (q) {
                const hay = `${inq.listingTitle} ${inq.buyerName} ${inq.sellerName} ${inq.message} ${inq.reply}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });

        if (filtered.length === 0) {
            container.innerHTML = `<div class="text-center py-10 text-sm text-slate-500">No inquiries match the current filter.</div>`;
            return;
        }

        container.innerHTML = filtered.map((inq) => `
            <div class="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5 shadow-2xs">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <h4 class="font-bold text-slate-900 text-sm">${escapeInquiryText(inq.listingTitle || "Listing Inquiry")}</h4>
                        <p class="text-xs text-slate-500">
                            Buyer: <strong>${escapeInquiryText(inq.buyerName || "Student")}</strong> → Seller: <strong>${escapeInquiryText(inq.sellerName || "Seller")}</strong> • ${formatTimeAgo(extractTimestampMs(inq))}
                        </p>
                    </div>
                    <span class="px-2.5 py-1 rounded-full text-xs font-bold ${
                        inq.status === "Completed" ? "bg-emerald-100 text-emerald-800" :
                        inq.status === "Accepted" ? "bg-blue-100 text-blue-800" :
                        inq.status === "Declined" ? "bg-rose-100 text-rose-800" :
                        "bg-amber-100 text-amber-800"
                    }">
                        ${escapeInquiryText(inq.status || "Pending")}
                    </span>
                </div>
                <p class="text-xs text-slate-700 bg-slate-50 p-3 rounded-xl">${escapeInquiryText(inq.message || "")}</p>
                ${inq.reply ? `<p class="text-xs text-blue-800 bg-blue-50 p-3 rounded-xl"><strong>Seller Reply:</strong> ${escapeInquiryText(inq.reply)}</p>` : ""}
            </div>
        `).join("");
    }

    if (window.lucide) {
        window.lucide.createIcons();
    }
}

async function toggleAdminListingVisibility(listingId, nextHiddenState) {
    const noteInput = document.getElementById(`modNote-${listingId}`);
    const note = noteInput ? noteInput.value : "";

    const confirmed = await showCustomConfirm(
        nextHiddenState ? "Hide Listing" : "Restore Listing",
        nextHiddenState
            ? "Hide this listing from the public campus marketplace feed?"
            : "Restore this listing back to the public campus marketplace feed?"
    );
    if (!confirmed) return;

    try {
        await moderateListing(listingId, nextHiddenState, note);
        showToast(nextHiddenState ? "Listing hidden from public marketplace." : "Listing restored to marketplace.");
        await refreshAdminPanelData();
    } catch (error) {
        console.error("Error moderating listing:", error);
        showToast("Unable to update listing: " + error.message, "error");
    }
}

function inspectAdminListing(listingId) {
    const foundInFeed = items.find((i) => String(i.id) === String(listingId));
    if (!foundInFeed) {
        const raw = adminState.listings.find((l) => String(l.id) === String(listingId));
        if (raw) {
            items.unshift({
                ...raw,
                id: String(raw.id),
                createdAtMs: extractTimestampMs(raw),
                messages: []
            });
        }
    }
    closeAdminPanel();
    openDetailModal(listingId);
}

async function removeAdminListing(listingId) {
    const confirmed = await showCustomConfirm(
        "Delete Listing Permanently",
        "Are you sure you want to permanently delete this listing? This action cannot be undone."
    );
    if (!confirmed) return;

    try {
        await deleteListing(listingId);
        showToast("Listing permanently removed.");
        await refreshAdminPanelData();
    } catch (error) {
        console.error("Error removing listing:", error);
        showToast("Unable to remove listing: " + error.message, "error");
    }
}

async function toggleUserAdminRole(userId, makeAdmin) {
    const confirmed = await showCustomConfirm(
        makeAdmin ? "Promote to Admin" : "Change Role to Student",
        makeAdmin
            ? "Grant Admin Panel moderation access to this student account?"
            : "Revoke Admin Panel moderation access for this account?"
    );
    if (!confirmed) return;

    try {
        await updateUserRole(userId, makeAdmin ? "admin" : "student");
        showToast(makeAdmin ? "Account promoted to Admin." : "Account role set to Student.");
        await refreshAdminPanelData();
    } catch (error) {
        console.error("Error updating user role:", error);
        showToast("Unable to update role: " + error.message, "error");
    }
}

// -------------------- 9. ITEM DETAIL & INQUIRY MODAL --------------------
function openDetailModal(id) {
    const item = items.find((i) => String(i.id) === String(id));
    if (!item) return;

    state.activeItemId = String(id);
    const isDonate = item.type === "DONATE";

    const banner = document.getElementById("detailBanner");
    banner.className = `relative h-44 sm:h-52 flex items-center justify-center p-6 bg-gradient-to-br ${item.gradient}`;

    document.getElementById("detailIconContainer").innerHTML = `<i data-lucide="${item.icon}" class="w-10 h-10"></i>`;

    const priceBadge = isDonate
        ? `<span class="px-3 py-1 rounded-xl bg-emerald-500 text-white text-xs font-extrabold shadow">FREE / DONATE</span>`
        : `<span class="px-3 py-1 rounded-xl bg-white text-slate-900 text-xs font-extrabold shadow">₱${Number(item.price).toLocaleString()}</span>`;

    document.getElementById("detailBadgesOverlay").innerHTML = `
        ${priceBadge}
        <span class="px-3 py-1 rounded-xl bg-black/30 backdrop-blur-md text-white text-xs font-semibold border border-white/15">
            Condition: ${escapeInquiryText(item.condition)}
        </span>
    `;

    document.getElementById("detailCategory").textContent = item.category;
    document.getElementById("detailPostedAgo").textContent = formatTimeAgo(item.createdAtMs || Date.now());
    document.getElementById("detailTitle").textContent = item.title;
    document.getElementById("detailSellerAvatar").textContent = getInitials(item.seller);
    document.getElementById("detailSellerName").textContent = item.seller;
    document.getElementById("detailSellerSection").textContent = item.section;
    document.getElementById("detailMeetup").textContent = item.meetup;
    document.getElementById("detailDescription").textContent = item.description;

    updateDetailSaveButton(item);

    document.getElementById("chatSectionTitle").textContent = isDonate
        ? "Claim Donation & Arrange Campus Pickup"
        : "Send Inquiry & Arrange Campus Meetup";

    const submitBtn = document.getElementById("chatSubmitBtn");
    submitBtn.className = isDonate
        ? "px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm shadow-sm transition-all flex items-center gap-1.5 shrink-0 cursor-pointer"
        : "px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all flex items-center gap-1.5 shrink-0 cursor-pointer";

    const quickReplies = isDonate
        ? [
            `Hi ${item.seller.split(" ")[0]}! Can I claim this?`,
            `Free to pick up at ${item.meetup} today?`,
            `Thank you for sharing this!`
          ]
        : [
            `Is this still available?`,
            `Can we meet at ${item.meetup} today?`,
            `Can you do ₱${Math.max(50, Number(item.price) - 30)} student price?`
          ];

    document.getElementById("quickRepliesContainer").innerHTML = quickReplies.map((text) => `
        <button 
            type="button" 
            onclick="sendQuickReply('${text.replace(/'/g, "\\'")}')"
            class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 hover:text-blue-700 border border-slate-200 text-[11px] font-medium text-slate-600 transition-colors cursor-pointer"
        >
            ${escapeInquiryText(text)}
        </button>
    `).join("");

    renderChatMessages(item);

    const modal = document.getElementById("detailModal");
    modal.classList.remove("hidden");
    modal.classList.add("flex");
    if (window.lucide) window.lucide.createIcons();
}

function closeDetailModal() {
    const modal = document.getElementById("detailModal");
    modal.classList.add("hidden");
    modal.classList.remove("flex");
    state.activeItemId = null;
}

function updateDetailSaveButton(item) {
    const btn = document.getElementById("detailSaveBtn");
    const txt = document.getElementById("detailSaveText");
    if (item.saved) {
        btn.className = "self-start inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-300 bg-amber-50 text-xs font-semibold text-amber-700 transition-colors cursor-pointer";
        txt.textContent = "Saved";
    } else {
        btn.className = "self-start inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors cursor-pointer";
        txt.textContent = "Save Item";
    }
}

function renderChatMessages(item) {
    const box = document.getElementById("chatMessagesBox");
    item.messages = Array.isArray(item.messages) ? item.messages : [];
    box.innerHTML = item.messages.map((msg) => {
        const isMe = msg.sender === "You";
        return `
            <div class="flex flex-col ${isMe ? "items-end" : "items-start"}">
                <div class="flex items-center gap-1.5 mb-0.5">
                    <span class="text-[10px] font-bold text-slate-500">${escapeInquiryText(msg.sender)}</span>
                    <span class="text-[10px] text-slate-400">${escapeInquiryText(msg.time)}</span>
                </div>
                <div class="px-3.5 py-2 rounded-2xl text-xs leading-relaxed max-w-[85%] ${isMe ? "bg-blue-600 text-white rounded-br-sm" : "bg-white border border-slate-200 text-slate-700 rounded-bl-sm shadow-2xs"}">
                    ${escapeInquiryText(msg.text)}
                </div>
            </div>
        `;
    }).join("");
    box.scrollTop = box.scrollHeight;
}

function sendQuickReply(text) {
    document.getElementById("chatInput").value = text;
    handleSendMessage(new Event("submit"));
}

async function handleSendMessage(event) {
    event.preventDefault();

    const input = document.getElementById("chatInput");
    const text = input.value.trim();
    if (!text || !state.activeItemId) return;

    const item = items.find((i) => String(i.id) === String(state.activeItemId));
    if (!item) return;

    if (item.isSample || !item.ownerUid) {
        showToast("Log in and select a live student listing to send an inquiry.", "error");
        return;
    }

    try {
        await sendInquiry({
            listingId: item.id,
            sellerUid: item.ownerUid,
            listingTitle: item.title,
            listingType: item.type,
            sellerName: item.seller,
            message: text
        });

        item.messages = Array.isArray(item.messages) ? item.messages : [];
        item.messages.push({
            sender: "You",
            text: text,
            time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
        });
        item.claimed = true;
        renderChatMessages(item);
        renderMarketplace();

        input.value = "";
        showToast("Your inquiry has been sent to the seller!");
    } catch (error) {
        console.error("Error sending inquiry:", error);
        showToast("Unable to send your inquiry. Please log in and try again.", "error");
    }
}

// -------------------- 10. FIRESTORE RULES & CONFIG SETUP MODAL --------------------
function openFirebaseSetupModal() {
    const modal = document.getElementById("firebaseSetupModal");
    const input = document.getElementById("customFirebaseConfigInput");
    if (input) {
        try {
            input.value = localStorage.getItem("thriftdat_custom_firebase_config") || "";
        } catch (e) {
            input.value = "";
        }
    }
    modal.classList.remove("hidden");
    modal.classList.add("flex");
    if (window.lucide) window.lucide.createIcons();
}

function closeFirebaseSetupModal() {
    const modal = document.getElementById("firebaseSetupModal");
    modal.classList.add("hidden");
    modal.classList.remove("flex");
}

function copyFirestoreRules() {
    const rulesEl = document.getElementById("firestoreRulesCode");
    if (!rulesEl) return;
    const helper = document.createElement("textarea");
    helper.value = rulesEl.textContent;
    document.body.appendChild(helper);
    helper.select();
    document.execCommand("copy");
    helper.remove();
    showToast("Firestore security rules copied to clipboard!");
}

function saveCustomFirebaseConfig() {
    const input = document.getElementById("customFirebaseConfigInput");
    const raw = input ? input.value.trim() : "";
    if (!raw) {
        showToast("Please paste a valid Firebase config JSON object.", "error");
        return;
    }
    try {
        const parsed = JSON.parse(raw);
        if (!parsed.apiKey || !parsed.projectId) {
            throw new Error("Missing apiKey or projectId.");
        }
        localStorage.setItem("thriftdat_custom_firebase_config", JSON.stringify(parsed));
        showToast("Firebase config saved! Reloading...");
        setTimeout(() => window.location.reload(), 600);
    } catch (e) {
        showToast("Invalid JSON config: " + e.message, "error");
    }
}

function resetCustomFirebaseConfig() {
    localStorage.removeItem("thriftdat_custom_firebase_config");
    showToast("Restored default Firebase project. Reloading...");
    setTimeout(() => window.location.reload(), 600);
}

// -------------------- 11. UTILITY HELPERS & INITIALIZATION --------------------
function escapeInquiryText(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    }[char]));
}

function getInitials(name) {
    return String(name || "QS")
        .trim()
        .split(/\s+/)
        .map((part) => part[0])
        .join("")
        .toUpperCase()
        .slice(0, 2);
}

function showToast(message, variant = "default") {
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

function showCustomConfirm(title, message) {
    return new Promise((resolve) => {
        const modal = document.getElementById("customConfirmModal");
        document.getElementById("customConfirmTitle").textContent = title;
        document.getElementById("customConfirmMessage").textContent = message;
        modal.classList.remove("hidden");
        modal.classList.add("flex");

        const cancelBtn = document.getElementById("customConfirmCancelBtn");
        const okBtn = document.getElementById("customConfirmOkBtn");

        const cleanup = (result) => {
            modal.classList.add("hidden");
            modal.classList.remove("flex");
            cancelBtn.onclick = null;
            okBtn.onclick = null;
            resolve(result);
        };

        cancelBtn.onclick = () => cleanup(false);
        okBtn.onclick = () => cleanup(true);
    });
}

document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
        closePostModal();
        closeDetailModal();
        closeSellerInquiriesModal();
        closeBuyerInquiriesModal();
        closeAdminPanel();
        closeFirebaseSetupModal();
    }
});

["postItemModal", "detailModal", "sellerInquiriesModal", "buyerInquiriesModal", "adminPanelModal", "firebaseSetupModal"].forEach((modalId) => {
    const el = document.getElementById(modalId);
    if (!el) return;
    el.addEventListener("click", (e) => {
        if (e.target.id === modalId) {
            el.classList.add("hidden");
            el.classList.remove("flex");
            if (modalId === "detailModal") state.activeItemId = null;
        }
    });
});

document.addEventListener("DOMContentLoaded", () => {
    renderCategoryPills();
    updateSavedBadge();
    updateRealtimeStatsUI();
    renderMarketplace();
    setInterval(refreshLivePostedTimestamps, 15000);
    if (window.lucide) {
        window.lucide.createIcons();
    }
});

Object.assign(window, {
    handleMarketplaceAuthClick,
    selectCategory,
    setTypeFilter,
    handleSearch,
    clearSearch,
    toggleSavedFilter,
    handleSort,
    resetAllFilters,
    toggleSaveItem,
    toggleSaveFromDetail,
    openPostModal,
    closePostModal,
    togglePriceInput,
    handlePostSubmit,
    openSellerInquiriesModal,
    closeSellerInquiriesModal,
    openBuyerInquiriesModal,
    closeBuyerInquiriesModal,
    sendSellerReply,
    changeInquiryStatus,
    openAdminPanel,
    closeAdminPanel,
    refreshAdminPanelData,
    switchAdminTab,
    setAdminSubFilter,
    handleAdminSearch,
    toggleAdminListingVisibility,
    inspectAdminListing,
    removeAdminListing,
    toggleUserAdminRole,
    openDetailModal,
    closeDetailModal,
    sendQuickReply,
    handleSendMessage,
    openFirebaseSetupModal,
    closeFirebaseSetupModal,
    copyFirestoreRules,
    saveCustomFirebaseConfig,
    resetCustomFirebaseConfig
});
