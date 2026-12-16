
import express from "express";
import cors from "cors";
import "dotenv/config";
import { MongoClient } from "mongodb";

import profileRoutes from "./routes/profile.js";

import paymentRoutes, {
    setPaymentCollections,
} from "./routes/payment.js";

import adminRoutes, {
    setAdminCollections,
} from "./routes/admin.js";

import vendorRoutes, {
    setVendorCollections,
} from "./routes/vendor.js";

import customerRoutes, {
    setCustomerCollections,
} from "./routes/customer.js";

const app = express();

// Middleware
app.use(
    cors({
        origin: process.env.FRONTEND_URL,
        credentials: true,
    })
);

app.use(express.json());

// MongoDB Connection
const client = new MongoClient(process.env.DB_URI);

export async function connectToMongoDB() {
    try {
        await client.connect();

        console.log("You successfully connected to MongoDB!");

        return client;
    } catch (error) {
        console.error("MongoDB connection failed:", error);
        throw error;
    }
}

const connectedClient = await connectToMongoDB();

const db = connectedClient.db("pizza-hub");

// MongoDB Collections
const usersCollection = db.collection("user");
const menuItemsCollection = db.collection("menuItems");
const ordersCollection = db.collection("orders");
const transactionsCollection = db.collection("transactions");
const subscriptionsCollection = db.collection("vendorSubscriptions");
const paymentCollection = db.collection("payments");

// Vendor Collections
setVendorCollections({
    menuItemsCollection,
    ordersCollection,
    subscriptionsCollection,
});

// Admin Collections
setAdminCollections({
    usersCollection,
    menuItemsCollection,
    transactionsCollection,
});

// Customer Collections
setCustomerCollections({
    ordersCollection,
    menuItemsCollection,
});

// Payment Collections
setPaymentCollections({
    paymentCollection,
    subscriptionsCollection,
    transactionsCollection,
});

// ======================================
// API ROUTES
// ======================================

app.use("/admin", adminRoutes);
app.use("/vendor", vendorRoutes);
app.use("/customer", customerRoutes);
app.use("/profile", profileRoutes);
app.use("/payments", paymentRoutes);

// ======================================
// PUBLIC MENU API
// GET APPROVED AND AVAILABLE MENU ITEMS
// PREMIUM ITEMS WILL APPEAR FIRST
// ======================================

app.get("/menuItems", async (req, res) => {
    try {
        // Step 1: Get approved and available menu items
        const menuItems = await menuItemsCollection
            .find({
                status: "Approved",
                isAvailable: true,
            })
            .toArray();

        // No menu items found
        if (menuItems.length === 0) {
            return res.send([]);
        }

        // Step 2: Get all vendor IDs
        const vendorIds = [
            ...new Set(menuItems.map((item) => item.vendorId)),
        ];

        // Step 3: Find Premium vendors
        const premiumVendors = await subscriptionsCollection
            .find({
                vendorId: { $in: vendorIds },
                plan: "Premium",
            })
            .project({
                vendorId: 1,
            })
            .toArray();

        // Step 4: Create a list of Premium vendor IDs
        const premiumVendorIds = new Set(
            premiumVendors.map((vendor) => vendor.vendorId)
        );

        // Step 5: Add Premium information to menu items
        const result = menuItems.map((item) => {
            const isPremium = premiumVendorIds.has(item.vendorId);

            return {
                ...item,
                isPremium,
                isFeatured: isPremium,
                premiumBadge: isPremium ? "Premium" : null,
            };
        });

        // Step 6: Premium items first, then newest items
        result.sort((a, b) => {
            if (a.isPremium !== b.isPremium) {
                return Number(b.isPremium) - Number(a.isPremium);
            }

            return (
                new Date(b.createdAt || 0) -
                new Date(a.createdAt || 0)
            );
        });

        res.send(result);
    } catch (error) {
        console.error("Menu fetch error:", error);

        res.status(500).send({
            success: false,
            message: "Failed to fetch menu items!",
        });
    }
});

// ======================================
// SERVER
// ======================================

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});
