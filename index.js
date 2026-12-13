
import express from "express";
import cors from "cors";
import "dotenv/config";
import { MongoClient } from "mongodb";
import profileRoutes from "./routes/profile.js";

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

// Collections
const usersCollection = db.collection("users");
const menuItemsCollection = db.collection("menuItems");
const ordersCollection = db.collection("orders");
const transactionsCollection = db.collection("transactions");

const subscriptionsCollection = db.collection(
    "vendorSubscriptions"
);

// Pass collections to Vendor routes
setVendorCollections({
    menuItemsCollection,
    ordersCollection,
    subscriptionsCollection,
});

// Pass collections to Admin routes
setAdminCollections({
    usersCollection,
    menuItemsCollection,
    transactionsCollection,
});

// Pass collections to Customer routes
setCustomerCollections({
    ordersCollection,
    menuItemsCollection,
});

// Admin APIs
app.use("/admin", adminRoutes);

// Vendor APIs
app.use("/vendor", vendorRoutes);

// Customer APIs
app.use("/customer", customerRoutes);

// Profile APIs
app.use("/profile", profileRoutes);

// Public Menu API
app.get("/menuItems", async (req, res) => {
    try {
        const result = await menuItemsCollection.find({
            status: "Approved",
            isAvailable: true,
        }).toArray();

        res.send(result);
    } catch (error) {
        console.error("Menu fetch error:", error);

        res.status(500).send({
            message: "Failed to fetch menu items!",
        });
    }
});

// Server
app.listen(process.env.PORT || 5000, () => {
    console.log("Server is running on port 5000");
});
