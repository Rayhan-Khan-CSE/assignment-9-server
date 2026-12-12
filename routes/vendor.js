
import express from "express";
import multer from "multer";
import { ObjectId } from "mongodb";
import verifyVendor from "../middleware/verifyVendor.js";

const router = express.Router();

// Image upload configuration
const storage = multer.memoryStorage();

const upload = multer({
    storage,
    limits: {
        fileSize: 5 * 1024 * 1024,
    },
});

// These collections are provided by index.js
let menuItemsCollection;
let ordersCollection;
let subscriptionsCollection;

export const setVendorCollections = (collections) => {
    menuItemsCollection = collections.menuItemsCollection;
    ordersCollection = collections.ordersCollection;
    subscriptionsCollection = collections.subscriptionsCollection;
};

// All routes below require vendor authentication
router.use(verifyVendor);

// 1. Vendor Dashboard Overview
router.get("/dashboard", async (req, res) => {
    try {
        const vendorId = req.user.id;

        const totalItems = await menuItemsCollection.countDocuments({
            vendorId,
        });

        const activeItems = await menuItemsCollection.countDocuments({
            vendorId,
            status: "Approved",
            isAvailable: true,
        });

        const pendingOrders = await ordersCollection.countDocuments({
            vendorId,
            status: "Pending",
        });

        const acceptedOrders = await ordersCollection.countDocuments({
            vendorId,
            status: "Accepted",
        });

        const subscription = await subscriptionsCollection.findOne({
            vendorId,
        });

        res.send({
            success: true,
            stats: {
                totalItems,
                activeItems,
                pendingOrders,
                acceptedOrders,
                plan: subscription?.plan || "Free",
            },
        });
    } catch (error) {
        console.error(error);
        res.status(500).send({
            message: "Failed to load dashboard!",
        });
    }
});

// 2. Add Menu Item
router.post(
    "/menu-items",
    upload.single("image"),
    async (req, res) => {
        try {
            const {
                name,
                category,
                description,
                price,
                location,
            } = req.body;

            if (
                !name?.trim() ||
                !category?.trim() ||
                !description?.trim() ||
                !price ||
                !location?.trim() ||
                !req.file
            ) {
                return res.status(400).send({
                    message: "All fields and image are required!",
                });
            }

            const numericPrice = Number(price);

            if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
                return res.status(400).send({
                    message: "Please enter a valid price!",
                });
            }

            if (
                !["image/jpeg", "image/png", "image/webp"].includes(
                    req.file.mimetype
                )
            ) {
                return res.status(400).send({
                    message: "Only JPG, PNG and WEBP images are allowed!",
                });
            }

            const vendorId = req.user.id;

            const subscription = await subscriptionsCollection.findOne({
                vendorId,
            });

            const plan = subscription?.plan || "Free";

            // Check Free plan active item limit
            if (plan === "Free") {
                const activeCount =
                    await menuItemsCollection.countDocuments({
                        vendorId,
                        status: "Approved",
                        isAvailable: true,
                    });

                if (activeCount >= 3) {
                    return res.status(403).send({
                        message:
                            "Free plan allows only 3 active menu items. Upgrade to Premium!",
                    });
                }
            }

            // Upload image to ImgBB
            const imageData = new FormData();

            imageData.append(
                "image",
                req.file.buffer.toString("base64")
            );

            const imageResponse = await fetch(
                `https://api.imgbb.com/1/upload?key=${process.env.IMGBB_API_KEY}`,
                {
                    method: "POST",
                    body: imageData,
                }
            );

            const imageResult = await imageResponse.json();

            if (!imageResponse.ok || !imageResult.success) {
                return res.status(500).send({
                    message: "Image upload failed!",
                });
            }

            const menuItem = {
                name: name.trim(),
                category: category.trim(),
                description: description.trim(),
                price: numericPrice,
                location: location.trim(),
                image: imageResult.data.url,
                vendorId,
                vendorName: req.user.name,
                status: "Pending",
                isAvailable: false,
                createdAt: new Date(),
            };

            const result = await menuItemsCollection.insertOne(
                menuItem
            );

            res.status(201).send({
                success: true,
                message: "Menu item submitted for admin approval!",
                insertedId: result.insertedId,
            });
        } catch (error) {
            console.error("Add menu item error:", error);

            res.status(500).send({
                message: "Failed to add menu item!",
            });
        }
    }
);

// 3. Get Vendor's Own Menu Items
router.get("/menu-items", async (req, res) => {
    try {
        const result = await menuItemsCollection
            .find({
                vendorId: req.user.id,
            })
            .sort({ createdAt: -1 })
            .toArray();

        res.send({
            success: true,
            data: result,
        });
    } catch (error) {
        res.status(500).send({
            message: "Failed to fetch menu items!",
        });
    }
});

// 4. Update Menu Item
router.put("/menu-items/:id", async (req, res) => {
    try {
        const { id } = req.params;

        if (!ObjectId.isValid(id)) {
            return res.status(400).send({
                message: "Invalid menu item ID!",
            });
        }

        const {
            name,
            category,
            description,
            price,
            location,
        } = req.body;

        const numericPrice = Number(price);

        if (
            !name?.trim() ||
            !category?.trim() ||
            !description?.trim() ||
            !location?.trim() ||
            !Number.isFinite(numericPrice) ||
            numericPrice <= 0
        ) {
            return res.status(400).send({
                message: "Please provide valid menu item details!",
            });
        }

        const result = await menuItemsCollection.updateOne(
            {
                _id: new ObjectId(id),
                vendorId: req.user.id,
            },
            {
                $set: {
                    name: name.trim(),
                    category: category.trim(),
                    description: description.trim(),
                    price: numericPrice,
                    location: location.trim(),
                    updatedAt: new Date(),
                },
            }
        );

        if (!result.matchedCount) {
            return res.status(404).send({
                message: "Menu item not found!",
            });
        }

        res.send({
            success: true,
            message: "Menu item updated successfully!",
        });
    } catch (error) {
        res.status(500).send({
            message: "Failed to update menu item!",
        });
    }
});

// 5. Manage Availability
router.patch(
    "/menu-items/:id/availability",
    async (req, res) => {
        try {
            const { id } = req.params;
            const { isAvailable } = req.body;

            if (!ObjectId.isValid(id) || typeof isAvailable !== "boolean") {
                return res.status(400).send({
                    message: "Invalid request!",
                });
            }

            const item = await menuItemsCollection.findOne({
                _id: new ObjectId(id),
                vendorId: req.user.id,
            });

            if (!item) {
                return res.status(404).send({
                    message: "Menu item not found!",
                });
            }

            if (item.status !== "Approved") {
                return res.status(403).send({
                    message: "Only approved items can be activated!",
                });
            }

            if (isAvailable) {
                const subscription =
                    await subscriptionsCollection.findOne({
                        vendorId: req.user.id,
                    });

                if ((subscription?.plan || "Free") === "Free") {
                    const activeCount =
                        await menuItemsCollection.countDocuments({
                            vendorId: req.user.id,
                            status: "Approved",
                            isAvailable: true,
                        });

                    if (!item.isAvailable && activeCount >= 3) {
                        return res.status(403).send({
                            message: "Free plan allows only 3 active items!",
                        });
                    }
                }
            }

            await menuItemsCollection.updateOne(
                {
                    _id: new ObjectId(id),
                    vendorId: req.user.id,
                },
                {
                    $set: { isAvailable },
                }
            );

            res.send({
                success: true,
                message: "Availability updated!",
            });
        } catch (error) {
            res.status(500).send({
                message: "Failed to update availability!",
            });
        }
    }
);

// 6. Delete Menu Item
router.delete("/menu-items/:id", async (req, res) => {
    try {
        const { id } = req.params;

        if (!ObjectId.isValid(id)) {
            return res.status(400).send({
                message: "Invalid menu item ID!",
            });
        }

        const result = await menuItemsCollection.deleteOne({
            _id: new ObjectId(id),
            vendorId: req.user.id,
        });

        if (!result.deletedCount) {
            return res.status(404).send({
                message: "Menu item not found!",
            });
        }

        res.send({
            success: true,
            message: "Menu item deleted successfully!",
        });
    } catch (error) {
        res.status(500).send({
            message: "Failed to delete menu item!",
        });
    }
});

// 7. Get Vendor's Customer Orders
router.get("/orders", async (req, res) => {
    try {
        const orders = await ordersCollection
            .find({
                vendorId: req.user.id,
            })
            .sort({ createdAt: -1 })
            .toArray();

        res.send({
            success: true,
            data: orders,
        });
    } catch (error) {
        res.status(500).send({
            message: "Failed to fetch orders!",
        });
    }
});

// 8. Accept or Reject Order
router.patch("/orders/:id/status", async (req, res) => {
    try {
        const { id } = req.params;
        const { status } = req.body;

        if (!ObjectId.isValid(id)) {
            return res.status(400).send({
                message: "Invalid order ID!",
            });
        }

        if (!["Accepted", "Rejected"].includes(status)) {
            return res.status(400).send({
                message: "Invalid order status!",
            });
        }

        // Atomic condition: only a pending order can be changed
        const result = await ordersCollection.updateOne(
            {
                _id: new ObjectId(id),
                vendorId: req.user.id,
                status: "Pending",
            },
            {
                $set: {
                    status,
                    updatedAt: new Date(),
                },
            }
        );

        if (!result.modifiedCount) {
            return res.status(409).send({
                message:
                    "Order is not pending, does not belong to you, or was already processed!",
            });
        }

        res.send({
            success: true,
            message: `Order ${status.toLowerCase()} successfully!`,
        });
    } catch (error) {
        res.status(500).send({
            message: "Failed to update order!",
        });
    }
});

// 9. Get Subscription
router.get("/subscription", async (req, res) => {
    try {
        const subscription = await subscriptionsCollection.findOne({
            vendorId: req.user.id,
        });

        res.send({
            success: true,
            data: {
                plan: subscription?.plan || "Free",
            },
        });
    } catch (error) {
        res.status(500).send({
            message: "Failed to fetch subscription!",
        });
    }
});

export default router;
