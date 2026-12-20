
import express from "express";
import Stripe from "stripe";

import verifyVendor from "../middleware/verifyVendor.js";

const router = express.Router();

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

let paymentCollection;
let subscriptionsCollection;
let transactionsCollection;

// Set MongoDB collections
export function setPaymentCollections(collections) {
    paymentCollection = collections.paymentCollection;
    subscriptionsCollection = collections.subscriptionsCollection;
    transactionsCollection = collections.transactionsCollection;
}

// Check database connection
function checkCollections(req, res, next) {
    if (
        !paymentCollection ||
        !subscriptionsCollection ||
        !transactionsCollection
    ) {
        return res.status(500).send({
            success: false,
            message: "Payment database is not connected!",
        });
    }

    next();
}

// --------------------------------------------------
// 1. STRIPE WEBHOOK
// --------------------------------------------------

// IMPORTANT:
// This function is exported and used directly in index.js.
// Do not put verifyVendor middleware on this endpoint.
// Stripe sends the request, not the logged-in vendor.

export async function handleStripeWebhook(req, res) {
    const signature = req.headers["stripe-signature"];

    let event;

    // Verify Stripe signature
    try {
        if (!process.env.STRIPE_WEBHOOK_SECRET) {
            throw new Error("Stripe webhook secret is missing!");
        }

        event = stripe.webhooks.constructEvent(
            req.body,
            signature,
            process.env.STRIPE_WEBHOOK_SECRET
        );
    } catch (error) {
        console.error("Webhook signature verification failed:", error.message);

        return res.status(400).send({
            success: false,
            message: "Invalid Stripe webhook signature!",
        });
    }

    // We only need this event for our one-time Premium payment
    if (event.type !== "checkout.session.completed") {
        return res.status(200).send({
            received: true,
            message: "Event ignored!",
        });
    }

    try {
        const session = event.data.object;

        // Check payment information
        if (
            session.mode !== "payment" ||
            session.payment_status !== "paid"
        ) {
            return res.status(200).send({
                received: true,
                message: "Payment is not completed!",
            });
        }

        // Check vendor information
        const vendorId = session.metadata?.userId;

        if (
            !vendorId ||
            session.metadata?.plan !== "Premium"
        ) {
            return res.status(400).send({
                success: false,
                message: "Invalid payment metadata!",
            });
        }

        const paymentDate = new Date();

        const payment = {
            sessionId: session.id,
            vendorId,
            vendorName: session.metadata?.vendorName || "",
            customer_email:
                session.customer_details?.email ||
                session.customer_email ||
                "",
            amount: session.amount_total,
            currency: session.currency,
            payment_status: session.payment_status,
            status: session.status,
            payment_intent: session.payment_intent,
            plan: "Premium",
            payment_date: paymentDate,
            createdAt: paymentDate,
        };

        // Save payment only once
        await paymentCollection.updateOne(
            { sessionId: session.id },
            {
                $setOnInsert: payment,
            },
            { upsert: true }
        );

        // Save transaction only once
        await transactionsCollection.updateOne(
            { sessionId: session.id },
            {
                $setOnInsert: {
                    sessionId: session.id,
                    vendorId,
                    vendorName: payment.vendorName,
                    email: payment.customer_email,
                    amount: payment.amount,
                    currency: payment.currency,
                    paymentMethod: "Stripe",
                    type: "Lifetime Premium",
                    status: "Paid",
                    createdAt: paymentDate,
                },
            },
            { upsert: true }
        );

        // Activate Premium
        await subscriptionsCollection.updateOne(
            { vendorId },
            {
                $set: {
                    plan: "Premium",
                    updatedAt: paymentDate,
                },
                $setOnInsert: {
                    vendorId,
                    createdAt: paymentDate,
                },
            },
            { upsert: true }
        );

        console.log(
            `Premium activated successfully for vendor: ${vendorId}`
        );

        return res.status(200).send({
            received: true,
            success: true,
            message: "Premium activated successfully!",
        });
    } catch (error) {
        console.error("Webhook processing error:", error);

        // Stripe will retry when it receives a server error
        return res.status(500).send({
            success: false,
            message: "Webhook processing failed!",
        });
    }
}

// --------------------------------------------------
// 2. NORMAL PAYMENT ROUTES
// --------------------------------------------------

router.use(verifyVendor);
router.use(checkCollections);

// Create Stripe Checkout Session
router.post("/checkout", async (req, res) => {
    try {
        const amount = Number(process.env.PREMIUM_PRICE);

        const currency = (
            process.env.STRIPE_CURRENCY || "usd"
        ).toLowerCase();

        if (!Number.isSafeInteger(amount) || amount <= 0) {
            return res.status(500).send({
                success: false,
                message: "Please configure a valid Premium price!",
            });
        }

        if (!process.env.FRONTEND_URL) {
            return res.status(500).send({
                success: false,
                message: "Frontend URL is not configured!",
            });
        }

        const subscription = await subscriptionsCollection.findOne({
            vendorId: req.user.id,
        });

        if (subscription?.plan === "Premium") {
            return res.status(409).send({
                success: false,
                message: "You already have Lifetime Premium!",
            });
        }

        const session = await stripe.checkout.sessions.create({
            mode: "payment",

            line_items: [
                {
                    price_data: {
                        currency,

                        product_data: {
                            name: "PizzaHub Lifetime Premium",
                            description:
                                "One-time payment for Lifetime Premium membership",
                        },

                        unit_amount: amount,
                    },

                    quantity: 1,
                },
            ],

            customer_email: req.user.email,

            metadata: {
                userId: req.user.id,
                vendorName: req.user.name || "",
                plan: "Premium",
            },

            success_url:
                `${process.env.FRONTEND_URL}/dashboard/vendor/subscription/success?session_id={CHECKOUT_SESSION_ID}`,

            cancel_url:
                `${process.env.FRONTEND_URL}/dashboard/vendor/subscription`,
        });

        return res.send({
            success: true,
            url: session.url,
        });
    } catch (error) {
        console.error("Stripe Checkout Error:", error);

        return res.status(500).send({
            success: false,
            message:
                error.message || "Unable to start Stripe Checkout!",
        });
    }
});

// --------------------------------------------------
// 3. VERIFY PAYMENT STATUS
// --------------------------------------------------

// This endpoint DOES NOT activate Premium.
// Only the verified Stripe webhook can activate Premium.

router.post("/checkout-verify", async (req, res) => {
    try {
        const { sessionId } = req.body;

        if (!sessionId) {
            return res.status(400).send({
                success: false,
                message: "Session ID is required!",
            });
        }

        const session = await stripe.checkout.sessions.retrieve(sessionId);

        // Check payment ownership
        if (
            session.metadata?.userId !== req.user.id ||
            session.metadata?.plan !== "Premium"
        ) {
            return res.status(403).send({
                success: false,
                message: "This payment does not belong to you!",
            });
        }

        if (
            session.status !== "complete" ||
            session.payment_status !== "paid"
        ) {
            return res.status(400).send({
                success: false,
                message: "Payment has not been completed!",
            });
        }

        // Check whether the webhook activated Premium
        const subscription = await subscriptionsCollection.findOne({
            vendorId: req.user.id,
            plan: "Premium",
        });

        if (!subscription) {
            return res.status(202).send({
                success: true,
                activated: false,
                message:
                    "Payment received! Waiting for Stripe webhook confirmation.",
            });
        }

        return res.send({
            success: true,
            activated: true,
            message: "Lifetime Premium is active!",
        });
    } catch (error) {
        console.error("Payment verification error:", error);

        return res.status(500).send({
            success: false,
            message:
                error.message || "Payment verification failed!",
        });
    }
});

export default router;
