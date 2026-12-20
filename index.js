
import express from "express";
import cors from "cors";
import "dotenv/config";
import { MongoClient } from "mongodb";

// Existing routes
import profileRoutes from "./routes/profile.js";

import paymentRoutes, {
    setPaymentCollections,
    handleStripeWebhook,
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

// JWT test route
import jwtTestRoutes from "./routes/jwtTest.js";

const app = express();

// CORS configuration
app.use(
    cors({
        origin: process.env.FRONTEND_URL,
        credentials: true,
    })
);

// MongoDB connection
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

// Database collections
const usersCollection = db.collection("user");
const menuItemsCollection = db.collection("menuItems");
const ordersCollection = db.collection("orders");
const transactionsCollection = db.collection("transactions");
const subscriptionsCollection = db.collection("vendorSubscriptions");
const paymentCollection = db.collection("payments");

// Set collections for routes
setVendorCollections({
    menuItemsCollection,
    ordersCollection,
    subscriptionsCollection,
});

setAdminCollections({
    usersCollection,
    menuItemsCollection,
    transactionsCollection,
});

setCustomerCollections({
    ordersCollection,
    menuItemsCollection,
});

setPaymentCollections({
    paymentCollection,
    subscriptionsCollection,
    transactionsCollection,
});

// Unique indexes for payment records
await paymentCollection.createIndex(
    { sessionId: 1 },
    { unique: true }
);

await transactionsCollection.createIndex(
    { sessionId: 1 },
    { unique: true }
);

// Stripe webhook must be before express.json()
app.post(
    "/payments/webhook",
    express.raw({ type: "application/json" }),
    handleStripeWebhook
);

// Normal JSON middleware
app.use(express.json());

// Existing backend routes
app.use("/admin", adminRoutes);
app.use("/vendor", vendorRoutes);
app.use("/customer", customerRoutes);
app.use("/profile", profileRoutes);
app.use("/payments", paymentRoutes);

// JWT testing route
app.use("/api/jwt", jwtTestRoutes);

// Helper function to safely search text
const escapeRegex = (text) => {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
};

// Public Menu API with Advanced Search and Price Sorting
app.get("/menuItems", async (req, res) => {
    try {
        const { search, category, sort } = req.query;

        // Base query
        const query = {
            status: "Approved",
            isAvailable: true,
        };

        // Category filtering
        if (category) {
            query.category = {
                $regex: `^${escapeRegex(category.trim())}$`,
                $options: "i",
            };
        }

        // Advanced search
        if (search && search.trim()) {
            const searchRegex = new RegExp(
                escapeRegex(search.trim()),
                "i"
            );

            query.$or = [
                { name: searchRegex },
                { category: searchRegex },
                { vendorName: searchRegex },
                { location: searchRegex },
            ];
        }

        // Get matching menu items
        const menuItems = await menuItemsCollection
            .find(query)
            .toArray();

        if (menuItems.length === 0) {
            return res.send([]);
        }

        // Find premium vendors
        const vendorIds = [
            ...new Set(menuItems.map((item) => item.vendorId)),
        ];

        const premiumVendors = await subscriptionsCollection
            .find({
                vendorId: { $in: vendorIds },
                plan: "Premium",
            })
            .project({
                vendorId: 1,
            })
            .toArray();

        const premiumVendorIds = new Set(
            premiumVendors.map((vendor) => vendor.vendorId)
        );

        // Add premium information
        const result = menuItems.map((item) => {
            const isPremium = premiumVendorIds.has(item.vendorId);

            return {
                ...item,
                isPremium,
                isFeatured: isPremium,
                premiumBadge: isPremium ? "Premium" : null,
            };
        });

        // Price sorting
        if (sort === "low") {
            result.sort(
                (a, b) => Number(a.price) - Number(b.price)
            );
        } else if (sort === "high") {
            result.sort(
                (a, b) => Number(b.price) - Number(a.price)
            );
        } else {
            // Default: Premium vendors first
            result.sort((a, b) => {
                if (a.isPremium !== b.isPremium) {
                    return Number(b.isPremium) - Number(a.isPremium);
                }

                return (
                    new Date(b.createdAt || 0) -
                    new Date(a.createdAt || 0)
                );
            });
        }

        res.send(result);

    } catch (error) {
        console.error("Menu fetch error:", error);

        res.status(500).send({
            success: false,
            message: "Failed to fetch menu items!",
        });
    }
});

// Start server
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});
