
import express from "express";
import Stripe from "stripe";
import verifyVendor from "../middleware/verifyVendor.js";

const router = express.Router();

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

let paymentCollection;
let subscriptionsCollection;
let transactionsCollection;

// Receive MongoDB collections from index.js
export function setPaymentCollections(collections) {
    paymentCollection = collections.paymentCollection;
    subscriptionsCollection = collections.subscriptionsCollection;
    transactionsCollection = collections.transactionsCollection;
}

// Check database collections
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

// All payment routes require vendor login
router.use(verifyVendor);
router.use(checkCollections);

// =====================================
// 1. CREATE STRIPE CHECKOUT SESSION
// =====================================
router.post("/checkout", async (req, res) => {
    try {
        const amount = Number(process.env.PREMIUM_PRICE);
        const currency = (
            process.env.STRIPE_CURRENCY || "usd"
        ).toLowerCase();

        console.log("Premium Price:", amount);
        console.log("Stripe Currency:", currency);

        // Validate Premium price
        if (!Number.isSafeInteger(amount) || amount <= 0) {
            return res.status(500).send({
                success: false,
                message: "Please configure a valid Premium price!",
            });
        }

        // Check frontend URL
        if (!process.env.FRONTEND_URL) {
            return res.status(500).send({
                success: false,
                message: "Frontend URL is not configured!",
            });
        }

        // Do not allow an already Premium vendor to pay again
        const subscription = await subscriptionsCollection.findOne({
            vendorId: req.user.id,
        });

        if (subscription?.plan === "Premium") {
            return res.status(409).send({
                success: false,
                message: "You already have Lifetime Premium!",
            });
        }

        // Create Stripe Checkout Session
        const session = await stripe.checkout.sessions.create({
            mode: "payment",

            // Do not use payment_method_types here.
            // Stripe manages available payment methods.

            line_items: [
                {
                    price_data: {
                        currency: currency,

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
        console.error("Stripe Checkout Error:", {
            message: error.message,
            type: error.type,
            code: error.code,
            statusCode: error.statusCode,
        });

        return res.status(500).send({
            success: false,
            message: error.message || "Unable to start Stripe Checkout!",
        });
    }
});

// =====================================
// 2. VERIFY STRIPE PAYMENT
// =====================================
router.post("/checkout-verify", async (req, res) => {
    try {
        const { sessionId } = req.body;

        if (!sessionId) {
            return res.status(400).send({
                success: false,
                message: "Session ID is required!",
            });
        }

        // Get payment session from Stripe
        const session = await stripe.checkout.sessions.retrieve(sessionId);

        // Check session owner
        if (
            !session.metadata ||
            session.metadata.userId !== req.user.id ||
            session.metadata.plan !== "Premium"
        ) {
            return res.status(403).send({
                success: false,
                message: "This payment does not belong to you!",
            });
        }

        // Payment must be completed and paid
        if (
            session.status !== "complete" ||
            session.payment_status !== "paid"
        ) {
            return res.status(400).send({
                success: false,
                message: "Payment has not been completed!",
            });
        }

        // Check whether this payment was already saved
        const existingPayment = await paymentCollection.findOne({
            sessionId: session.id,
        });

        if (existingPayment) {
            // Make sure subscription is still Premium
            await subscriptionsCollection.updateOne(
                { vendorId: req.user.id },
                {
                    $set: {
                        plan: "Premium",
                        updatedAt: new Date(),
                    },
                    $setOnInsert: {
                        vendorId: req.user.id,
                        createdAt: new Date(),
                    },
                },
                { upsert: true }
            );

            return res.send({
                success: true,
                message: "Payment already verified. Premium is active!",
            });
        }

        const paymentDate = new Date();

        // Create payment record
        const payment = {
            sessionId: session.id,
            vendorId: req.user.id,
            vendorName: req.user.name,

            customer_email:
                session.customer_details?.email ||
                session.customer_email,

            amount: session.amount_total,
            currency: session.currency,
            payment_status: session.payment_status,
            status: session.status,
            payment_intent: session.payment_intent,

            plan: "Premium",
            payment_date: paymentDate,
            createdAt: paymentDate,
        };

        // Save payment
        await paymentCollection.insertOne(payment);

        // Save transaction for Admin Transactions page
        await transactionsCollection.insertOne({
            sessionId: session.id,
            vendorId: req.user.id,
            vendorName: req.user.name,
            email: payment.customer_email,
            amount: payment.amount,
            currency: payment.currency,
            paymentMethod: "Stripe",
            type: "Lifetime Premium",
            status: "Paid",
            createdAt: paymentDate,
        });

        // Activate Premium subscription
        await subscriptionsCollection.updateOne(
            { vendorId: req.user.id },
            {
                $set: {
                    plan: "Premium",
                    updatedAt: paymentDate,
                },
                $setOnInsert: {
                    vendorId: req.user.id,
                    createdAt: paymentDate,
                },
            },
            { upsert: true }
        );

        return res.send({
            success: true,
            message: "Payment successful! Lifetime Premium activated.",
        });

    } catch (error) {
        console.error("Payment verification error:", {
            message: error.message,
            type: error.type,
            code: error.code,
        });

        return res.status(500).send({
            success: false,
            message: error.message || "Payment verification failed!",
        });
    }
});

export default router;
