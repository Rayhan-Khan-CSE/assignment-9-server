
import express from "express";
import { ObjectId } from "mongodb";
import verifyCustomer from "../middleware/verifyCustomer.js";

const router = express.Router();

let ordersCollection;
let menuItemsCollection;

export const setCustomerCollections = (collections) => {
    ordersCollection = collections.ordersCollection;
    menuItemsCollection = collections.menuItemsCollection;
};

router.use(verifyCustomer);

// Customer Dashboard
router.get("/dashboard", async (req, res) => {
    try {
        const customerId = req.user.id;

        const [
            totalOrders,
            pendingOrders,
            acceptedOrders,
            rejectedOrders,
        ] = await Promise.all([
            ordersCollection.countDocuments({ customerId }),
            ordersCollection.countDocuments({
                customerId,
                status: "Pending",
            }),
            ordersCollection.countDocuments({
                customerId,
                status: "Accepted",
            }),
            ordersCollection.countDocuments({
                customerId,
                status: "Rejected",
            }),
        ]);

        res.send({
            success: true,
            stats: {
                totalOrders,
                pendingOrders,
                acceptedOrders,
                rejectedOrders,
            },
        });
    } catch (error) {
        console.error(error);

        res.status(500).send({
            success: false,
            message: "Failed to load dashboard!",
        });
    }
});

// Place Order with Duplicate Order Prevention
router.post("/orders", async (req, res) => {
    try {
        const {
            itemId,
            deliveryDate,
            deliveryAddress,
            message,
        } = req.body;

        if (
            !ObjectId.isValid(itemId) ||
            !deliveryDate ||
            !deliveryAddress?.trim()
        ) {
            return res.status(400).send({
                success: false,
                message: "Please provide valid order information!",
            });
        }

        const item = await menuItemsCollection.findOne({
            _id: new ObjectId(itemId),
            status: "Approved",
            isAvailable: true,
        });

        if (!item) {
            return res.status(404).send({
                success: false,
                message: "Menu item is unavailable!",
            });
        }

        if (item.vendorId === req.user.id) {
            return res.status(403).send({
                success: false,
                message: "You cannot order your own item!",
            });
        }

        // Check if the customer already has an active duplicate order
        const existingOrder = await ordersCollection.findOne({
            customerId: req.user.id,
            itemId: String(item._id),
            deliveryDate,
            status: {
                $in: ["Pending", "Accepted"],
            },
        });

        if (existingOrder) {
            return res.status(409).send({
                success: false,
                message: "You have already placed this order!",
            });
        }

        // Create new order
        const order = {
            itemId: String(item._id),
            itemName: item.name,
            itemImage: item.image,
            itemPrice: item.price,
            vendorId: item.vendorId,
            vendorName: item.vendorName,
            customerId: req.user.id,
            customerName: req.user.name,
            customerEmail: req.user.email,
            deliveryDate,
            deliveryAddress: deliveryAddress.trim(),
            message: message?.trim() || "",
            status: "Pending",
            createdAt: new Date(),
        };

        const result = await ordersCollection.insertOne(order);

        res.status(201).send({
            success: true,
            message: "Order placed successfully!",
            insertedId: result.insertedId,
        });
    } catch (error) {
        console.error(error);

        res.status(500).send({
            success: false,
            message: "Failed to place order!",
        });
    }
});

// Get Customer Orders
router.get("/orders", async (req, res) => {
    try {
        const orders = await ordersCollection
            .find({
                customerId: req.user.id,
            })
            .sort({ createdAt: -1 })
            .toArray();

        res.send({
            success: true,
            data: orders,
        });
    } catch (error) {
        console.error(error);

        res.status(500).send({
            success: false,
            message: "Failed to fetch orders!",
        });
    }
});

// Cancel Order
router.patch("/orders/:id/cancel", async (req, res) => {
    try {
        const { id } = req.params;

        if (!ObjectId.isValid(id)) {
            return res.status(400).send({
                success: false,
                message: "Invalid order ID!",
            });
        }

        const result = await ordersCollection.updateOne(
            {
                _id: new ObjectId(id),
                customerId: req.user.id,
                status: "Pending",
            },
            {
                $set: {
                    status: "Cancelled",
                    updatedAt: new Date(),
                },
            }
        );

        if (!result.modifiedCount) {
            return res.status(409).send({
                success: false,
                message: "Order cannot be cancelled!",
            });
        }

        res.send({
            success: true,
            message: "Order cancelled successfully!",
        });
    } catch (error) {
        console.error(error);

        res.status(500).send({
            success: false,
            message: "Failed to cancel order!",
        });
    }
});

export default router;
