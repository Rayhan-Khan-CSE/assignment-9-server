
import express from "express";
import cors from "cors";
import "dotenv/config";
import { MongoClient } from "mongodb";

import vendorRoutes, {
    setVendorCollections,
} from "./routes/vendor.js";

const app = express();

app.use(
    cors({
        origin: process.env.FRONTEND_URL,
        credentials: true,
    })
);

app.use(express.json());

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

// Existing collections
const usersCollection = db.collection("users");
const menuItemsCollection = db.collection("menuItems");
const ordersCollection = db.collection("orders");
const transactionsCollection = db.collection("transactions");

// New collection
const subscriptionsCollection = db.collection(
    "vendorSubscriptions"
);

// Pass collections to vendor routes
setVendorCollections({
    menuItemsCollection,
    ordersCollection,
    subscriptionsCollection,
});

// Vendor APIs
app.use("/vendor", vendorRoutes);

app.get("/menuItems", async (req, res) => {
    try {
        // Customers must only see approved and available items
        const result = await menuItemsCollection.find({
            status: "Approved",
            isAvailable: true,
        }).toArray();

        res.send(result);
    } catch (error) {
        res.status(500).send({
            message: "Failed to fetch menu items!",
        });
    }
});

app.listen(process.env.PORT || 5000, () => {
    console.log("Server is running on port 5000");
});