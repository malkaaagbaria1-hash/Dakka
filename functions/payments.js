const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");

const REGION = "europe-west1";

const PAYMENT_METHODS = Object.freeze({
    CASH: "cash",
    CARD: "card",
    BIT: "bit"
});

const PAYMENT_STATUS = Object.freeze({
    PENDING: "pending",
    PROCESSING: "processing",
    PAID: "paid",
    FAILED: "failed",
    CANCELLED: "cancelled",
    REFUNDED: "refunded"
});

const CURRENCY = "ILS";

function validatePaymentMethod(method) {
    if (!Object.values(PAYMENT_METHODS).includes(method)) {
        throw new HttpsError(
            "invalid-argument",
            "Invalid payment method."
        );
    }

    return method;
}

function validatePaymentAmount(amount) {
    if (
        !Number.isSafeInteger(amount) ||
        amount < 1 ||
        amount > 10000
    ) {
        throw new HttpsError(
            "invalid-argument",
            "Invalid payment amount."
        );
    }

    return amount * 100;
}
function validateReceiptEmail(email) {
    if (typeof email !== "string") {
        throw new HttpsError(
            "invalid-argument",
            "Invalid receipt email."
        );
    }

    const cleanEmail = email.trim();

    if (
        cleanEmail.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)
    ) {
        throw new HttpsError(
            "invalid-argument",
            "Invalid receipt email."
        );
    }

    return cleanEmail;
}
function requireVerifiedUser(request) {
    if (!request.auth) {
        throw new HttpsError(
            "unauthenticated",
            "You must sign in first."
        );
    }

    if (request.auth.token.email_verified !== true) {
        throw new HttpsError(
            "permission-denied",
            "Email verification is required."
        );
    }

    return request.auth.uid;
}
async function requireOrderOwner(orderId, uid) {
    if (
        typeof orderId !== "string" ||
        !/^[a-zA-Z0-9_-]{1,128}$/.test(orderId)
    ) {
        throw new HttpsError(
            "invalid-argument",
            "Invalid order ID."
        );
    }

    const db = getFirestore();

    const [orderSnap, userSnap, blockedSnap] =
        await Promise.all([
            db.collection("orders").doc(orderId).get(),
            db.collection("users").doc(uid).get(),
            db.collection("blocked").doc(uid).get()
        ]);

    if (
        blockedSnap.exists ||
        !userSnap.exists ||
        userSnap.data().role !== "rest"
    ) {
        throw new HttpsError(
            "permission-denied",
            "Payment is not allowed."
        );
    }

    if (!orderSnap.exists || orderSnap.data().by !== uid) {
        throw new HttpsError(
            "permission-denied",
            "Order is not accessible."
        );
    }

    const order = orderSnap.data();

    if (order.status === "cancelled") {
        throw new HttpsError(
            "failed-precondition",
            "Order is cancelled."
        );
    }

    return order;
}

function buildPaymentData(orderId, uid, order, method, email) {
    return {
        orderId: orderId,
        ownerUid: uid,
        paymentMethod: validatePaymentMethod(method),
        paymentStatus: PAYMENT_STATUS.PENDING,
        amount: validatePaymentAmount(order.price),
        currency: CURRENCY,
        receiptEmail: validateReceiptEmail(email),
        receiptId: null,
        paidAt: null,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
    };
}

async function createPaymentRecord(orderId, uid, method, email) {
    const db = getFirestore();

    const orderRef = db.collection("orders").doc(orderId);
    const paymentRef = db.collection("payments").doc(orderId);
    const userRef = db.collection("users").doc(uid);
    const blockedRef = db.collection("blocked").doc(uid);

    return db.runTransaction(async (transaction) => {
        const orderSnap = await transaction.get(orderRef);
        const paymentSnap = await transaction.get(paymentRef);
        const userSnap = await transaction.get(userRef);
        const blockedSnap = await transaction.get(blockedRef);

        if (
            blockedSnap.exists ||
            !userSnap.exists ||
            userSnap.data().role !== "rest" ||
            !orderSnap.exists ||
            orderSnap.data().by !== uid
        ) {
            throw new HttpsError(
                "permission-denied",
                "Payment is not allowed."
            );
        }

        const order = orderSnap.data();

        if (order.status === "cancelled") {
            throw new HttpsError(
                "failed-precondition",
                "Order is cancelled."
            );
        }

        if (paymentSnap.exists) {
            throw new HttpsError(
                "already-exists",
                "Payment record already exists."
            );
        }

        const paymentData = buildPaymentData(
            orderId,
            uid,
            order,
            method,
            email
        );

        transaction.create(paymentRef, paymentData);

        return {
            orderId: orderId,
            paymentStatus: PAYMENT_STATUS.PENDING
        };
    });
}

const initializePayment = onCall(
    { region: REGION },
    async (request) => {
        const uid = requireVerifiedUser(request);

        const {
            orderId,
            paymentMethod,
            receiptEmail
        } = request.data || {};

        const method = validatePaymentMethod(paymentMethod);

        const email = validateReceiptEmail(
            receiptEmail || request.auth.token.email
        );

        await requireOrderOwner(orderId, uid);

        if (method !== PAYMENT_METHODS.CASH) {
            throw new HttpsError(
                "failed-precondition",
                "Electronic payments are not enabled yet."
            );
        }

        return await createPaymentRecord(
            orderId,
            uid,
            method,
            email
        );
    }
);

const confirmCashPayment = onCall({ region: REGION }, async (request) => {
    const uid = requireVerifiedUser(request);
    const { orderId } = request.data || {};

    if (typeof orderId !== "string" ||
        !/^[a-zA-Z0-9_-]{1,128}$/.test(orderId)) {
        throw new HttpsError("invalid-argument", "Invalid order ID.");
    }

    const db = getFirestore();

    const orderRef = db.collection("orders").doc(orderId);
    const paymentRef = db.collection("payments").doc(orderId);
    const userRef = db.collection("users").doc(uid);
    const blockedRef = db.collection("blocked").doc(uid);

    return db.runTransaction(async (transaction) => {
        const orderSnap = await transaction.get(orderRef);
        const paymentSnap = await transaction.get(paymentRef);
        const userSnap = await transaction.get(userRef);
        const blockedSnap = await transaction.get(blockedRef);

        if (blockedSnap.exists ||
            !userSnap.exists ||
            userSnap.data().role !== "drv") {
            throw new HttpsError("permission-denied", "Access denied.");
        }

        if (!orderSnap.exists || orderSnap.data().courier !== uid) {
            throw new HttpsError("permission-denied", "Access denied.");
        }

        const order = orderSnap.data();

        if (order.status !== "picked" &&
            order.status !== "delivered") {
            throw new HttpsError(
                "failed-precondition",
                "Invalid delivery status."
            );
        }

        if (!paymentSnap.exists) {
            if (order.status === "picked") {
    transaction.update(orderRef, {
        status: "delivered",
        deliveredAt: Date.now()
    });
}

            return { paymentStatus: null };
        }

        const payment = paymentSnap.data();

        if (payment.paymentMethod !== PAYMENT_METHODS.CASH) {
            throw new HttpsError("failed-precondition", "Not a cash payment.");
        }

                      if (order.status === "picked") {
            transaction.update(orderRef, {
                status: "delivered",
                deliveredAt: Date.now()
            });
        }
        if (payment.paymentStatus === PAYMENT_STATUS.PAID) {
            return { paymentStatus: PAYMENT_STATUS.PAID };
        }

        if (payment.paymentStatus !== PAYMENT_STATUS.PENDING) {
            throw new HttpsError("failed-precondition", "Invalid payment status.");
        }

        transaction.update(paymentRef, {
            paymentStatus: PAYMENT_STATUS.PAID,
            paidAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
            confirmedBy: uid
        });

        return { paymentStatus: PAYMENT_STATUS.PAID };
    });
});

module.exports = {
    initializePayment,
    confirmCashPayment
};