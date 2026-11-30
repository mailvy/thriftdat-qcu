import { auth, db, adminUIDs } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
    collection,
    addDoc,
    getDoc,
    getDocs,
    query,
    orderBy,
    where,
    serverTimestamp,
    deleteDoc,
    doc,
    updateDoc,
    onSnapshot
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

export function getCurrentUser() {
    return new Promise((resolve) => {
        const unsubscribe = onAuthStateChanged(auth, (user) => {
            unsubscribe();
            resolve(user);
        });
    });
}

export async function checkUserIsAdmin(user) {
    if (!user) return false;
    if (adminUIDs.includes(user.uid)) return true;

    try {
        const profileSnap = await getDoc(doc(db, "users", user.uid));
        if (profileSnap.exists() && profileSnap.data().role === "admin") {
            return true;
        }
    } catch (error) {
        console.warn("Admin role lookup skipped:", error.message);
    }
    return false;
}

export async function saveListing(listingData) {
    const user = await getCurrentUser();
    if (!user) {
        throw new Error("Please log in before posting a listing.");
    }

    return await addDoc(collection(db, "listings"), {
        ...listingData,
        ownerUid: user.uid,
        isHidden: false,
        createdAt: serverTimestamp()
    });
}

export async function loadListings() {
    const q = query(collection(db, "listings"), orderBy("createdAt", "desc"));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((document) => ({
        ...document.data(),
        id: document.id
    }));
}

export async function loadAdminListings() {
    const q = query(collection(db, "listings"), orderBy("createdAt", "desc"));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((document) => ({
        ...document.data(),
        id: document.id
    }));
}

export async function sendInquiry(inquiryData) {
    const user = await getCurrentUser();
    if (!user) {
        throw new Error("Please log in before sending an inquiry.");
    }

    return await addDoc(collection(db, "inquiries"), {
        ...inquiryData,
        buyerUid: user.uid,
        buyerName: user.displayName || user.email || "QCU Student",
        buyerEmail: user.email || "",
        status: "Pending",
        reply: "",
        createdAt: serverTimestamp()
    });
}

export async function loadSellerInquiries() {
    const user = await getCurrentUser();
    if (!user) {
        throw new Error("Please log in first.");
    }

    const q = query(
        collection(db, "inquiries"),
        where("sellerUid", "==", user.uid)
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map((document) => ({
        ...document.data(),
        id: document.id
    }));
}

export async function loadBuyerInquiries() {
    const user = await getCurrentUser();
    if (!user) {
        throw new Error("Please log in first.");
    }

    const q = query(
        collection(db, "inquiries"),
        where("buyerUid", "==", user.uid)
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map((document) => ({
        ...document.data(),
        id: document.id
    }));
}

export async function replyToInquiry(inquiryId, replyText) {
    const user = await getCurrentUser();
    if (!user) {
        throw new Error("Please log in first.");
    }

    if (!inquiryId || typeof inquiryId !== "string") {
        throw new Error("Invalid inquiry ID.");
    }

    const trimmedReply = replyText.trim();
    if (!trimmedReply) {
        throw new Error("Reply cannot be empty.");
    }

    const inquiryRef = doc(db, "inquiries", inquiryId);
    await updateDoc(inquiryRef, {
        reply: trimmedReply,
        updatedAt: serverTimestamp()
    });
}

export async function updateInquiryStatus(inquiryId, newStatus) {
    const user = await getCurrentUser();
    if (!user) {
        throw new Error("Please log in first.");
    }

    const allowedStatuses = ["Pending", "Accepted", "Declined", "Completed"];
    if (!allowedStatuses.includes(newStatus)) {
        throw new Error("Invalid inquiry status.");
    }

    const inquiryRef = doc(db, "inquiries", inquiryId);
    await updateDoc(inquiryRef, {
        status: newStatus,
        updatedAt: serverTimestamp()
    });
}

export async function deleteListing(listingId) {
    const user = await getCurrentUser();
    if (!user) {
        throw new Error("Please log in first.");
    }

    await deleteDoc(doc(db, "listings", listingId));
}

export async function moderateListing(listingId, isHidden, moderationNote = "") {
    const user = await getCurrentUser();
    if (!user) {
        throw new Error("Please log in first.");
    }

    if (typeof isHidden !== "boolean") {
        throw new Error("Invalid moderation status.");
    }

    await updateDoc(doc(db, "listings", listingId), {
        isHidden: isHidden,
        moderationNote: isHidden ? moderationNote.trim() : "",
        moderatedBy: user.uid,
        moderatedAt: serverTimestamp()
    });
}

export async function fetchAdminDashboardData() {
    const [listings, usersSnap, inquiriesSnap] = await Promise.all([
        loadAdminListings(),
        getDocs(collection(db, "users")).catch(() => ({ docs: [] })),
        getDocs(collection(db, "inquiries")).catch(() => ({ docs: [] }))
    ]);

    return {
        listings,
        users: usersSnap.docs.map((d) => ({ ...d.data(), id: d.id })),
        inquiries: inquiriesSnap.docs.map((d) => ({ ...d.data(), id: d.id }))
    };
}

export async function updateUserRole(userId, role) {
    const user = await getCurrentUser();
    if (!user) {
        throw new Error("Please log in first.");
    }

    await updateDoc(doc(db, "users", userId), {
        role: role
    });
}

export function subscribeToMarketplaceData({
    user,
    isAdmin,
    onListingsUpdate,
    onListingsError,
    onUsersUpdate,
    onCompletedCountUpdate
}) {
    const unsubscribers = [];

    const listingsQuery = query(
        collection(db, "listings"),
        orderBy("createdAt", "desc")
    );
    unsubscribers.push(
        onSnapshot(
            listingsQuery,
            (snapshot) => {
                const rawListings = snapshot.docs.map((d) => ({
                    ...d.data(),
                    id: d.id
                }));
                onListingsUpdate(rawListings);
            },
            (error) => {
                if (onListingsError) onListingsError(error);
            }
        )
    );

    unsubscribers.push(
        onSnapshot(
            collection(db, "users"),
            (snapshot) => {
                onUsersUpdate(Math.max(1, snapshot.size));
            },
            () => {
                onUsersUpdate(1);
            }
        )
    );

    if (isAdmin) {
        unsubscribers.push(
            onSnapshot(
                collection(db, "inquiries"),
                (snapshot) => {
                    let completedCount = 0;
                    snapshot.docs.forEach((d) => {
                        if (d.data().status === "Completed") completedCount += 1;
                    });
                    onCompletedCountUpdate(completedCount);
                },
                (err) => console.warn("Admin inquiries listener:", err.message)
            )
        );
    } else if (user) {
        const sellerCompleted = new Set();
        const buyerCompleted = new Set();
        const emitCombined = () => {
            onCompletedCountUpdate(new Set([...sellerCompleted, ...buyerCompleted]).size);
        };

        unsubscribers.push(
            onSnapshot(
                query(collection(db, "inquiries"), where("sellerUid", "==", user.uid)),
                (snapshot) => {
                    sellerCompleted.clear();
                    snapshot.docs.forEach((d) => {
                        if (d.data().status === "Completed") sellerCompleted.add(d.id);
                    });
                    emitCombined();
                },
                (err) => console.warn("Seller inquiries listener:", err.message)
            )
        );

        unsubscribers.push(
            onSnapshot(
                query(collection(db, "inquiries"), where("buyerUid", "==", user.uid)),
                (snapshot) => {
                    buyerCompleted.clear();
                    snapshot.docs.forEach((d) => {
                        if (d.data().status === "Completed") buyerCompleted.add(d.id);
                    });
                    emitCombined();
                },
                (err) => console.warn("Buyer inquiries listener:", err.message)
            )
        );
    }

    return () => {
        unsubscribers.forEach((unsub) => {
            if (typeof unsub === "function") unsub();
        });
    };
}
