
import express from "express";
import cors from "cors";
import "dotenv/config";
import { MongoClient } from "mongodb";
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
import jwtTestRoutes from "./routes/jwtTest.js";
//test
const app = express();
app.use(
    cors({
        origin: process.env.FRONTEND_URL,
        credentials: true,
    })
);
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
const usersCollection = db.collection("user");
const menuItemsCollection = db.collection("menuItems");
const ordersCollection = db.collection("orders");
const transactionsCollection = db.collection("transactions");
const subscriptionsCollection = db.collection("vendorSubscriptions");
const paymentCollection = db.collection("payments");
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
await paymentCollection.createIndex(
    { sessionId: 1 },
    { unique: true }
);
await transactionsCollection.createIndex(
    { sessionId: 1 },
    { unique: true }
);
app.post(
    "/payments/webhook",
    express.raw({ type: "application/json" }),
    handleStripeWebhook
);
app.use(express.json());
app.get("/", (req, res) => {
    res.send("Welcome to Pizza Hub");
});
app.use("/admin", adminRoutes);
app.use("/vendor", vendorRoutes);
app.use("/customer", customerRoutes);
app.use("/profile", profileRoutes);
app.use("/payments", paymentRoutes);
app.use("/api/jwt", jwtTestRoutes);
const escapeRegex = (text) => {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
};
app.get("/menuItems", async (req, res) => {
    try {
        const { search, category, sort } = req.query;
        const query = {
            status: "Approved",
            isAvailable: true,
        };
        if (category) {
            query.category = {
                $regex: `^${escapeRegex(category.trim())}$`,
                $options: "i",
            };
        }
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
        const menuItems = await menuItemsCollection
            .find(query)
            .toArray();
        if (menuItems.length === 0) {
            return res.send([]);
        }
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
        const result = menuItems.map((item) => {
            const isPremium = premiumVendorIds.has(item.vendorId);
            return {
                ...item,
                isPremium,
                isFeatured: isPremium,
                premiumBadge: isPremium ? "Premium" : null,
            };
        });
        if (sort === "low") {
            result.sort(
                (a, b) => Number(a.price) - Number(b.price)
            );
        } else if (sort === "high") {
            result.sort(
                (a, b) => Number(b.price) - Number(a.price)
            );
        } else {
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
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});
export default app;
