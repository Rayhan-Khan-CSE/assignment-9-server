
import express from "express";
import multer from "multer";
import { ObjectId } from "mongodb";
import verifyVendor from "../middleware/verifyVendor.js";
const router = express.Router();
const storage = multer.memoryStorage()
const upload = multer({
    storage,
    limits: {
        fileSize: 5 * 1024 * 1024,
    },
});
let menuItemsCollection;
let ordersCollection;
let subscriptionsCollection;
export const setVendorCollections = (collections) => {
    menuItemsCollection = collections.menuItemsCollection;
    ordersCollection = collections.ordersCollection;
    subscriptionsCollection = collections.subscriptionsCollection;
};
const getVendorPlan = async (vendorId) => {
    const subscription = await subscriptionsCollection.findOne({
        vendorId,
    });
    return subscription?.plan === "Premium" ? "Premium" : "Free";
};
router.use(verifyVendor);
router.get("/dashboard", async (req, res) => {
    try {
        const vendorId = req.user.id;
        const [
            totalItems,
            activeItems,
            pendingOrders,
            acceptedOrders,
            plan,
        ] = await Promise.all([
            menuItemsCollection.countDocuments({ vendorId }),
            menuItemsCollection.countDocuments({
                vendorId,
                status: "Approved",
                isAvailable: true,
            }),
            ordersCollection.countDocuments({
                vendorId,
                status: "Pending",
            }),
            ordersCollection.countDocuments({
                vendorId,
                status: "Accepted",
            }),
            getVendorPlan(vendorId),
        ]);
        res.send({
            success: true,
            stats: {
                totalItems,
                activeItems,
                pendingOrders,
                acceptedOrders,
                plan,
                isPremium: plan === "Premium",
                isFeatured: plan === "Premium",
                premiumBadge: plan === "Premium" ? "Premium" : null,
                activeItemLimit: plan === "Premium" ? "Unlimited" : 3,
            },
        });
    } catch (error) {
        console.error("Vendor dashboard error:", error);
        res.status(500).send({
            success: false,
            message: "Failed to load dashboard!",
        });
    }
});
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
                    success: false,
                    message: "All fields and image are required!",
                });
            }
            const numericPrice = Number(price);
            if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
                return res.status(400).send({
                    success: false,
                    message: "Please enter a valid price!",
                });
            }
            if (
                !["image/jpeg", "image/png", "image/webp"].includes(
                    req.file.mimetype
                )
            ) {
                return res.status(400).send({
                    success: false,
                    message: "Only JPG, PNG and WEBP images are allowed!",
                });
            }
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
                    success: false,
                    message: "Image upload failed!",
                });
            }
            const vendorId = req.user.id;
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
            const result = await menuItemsCollection.insertOne(menuItem);
            res.status(201).send({
                success: true,
                message: "Menu item submitted for admin approval!",
                insertedId: result.insertedId,
            });
        } catch (error) {
            console.error("Add menu item error:", error);
            res.status(500).send({
                success: false,
                message: "Failed to add menu item!",
            });
        }
    }
);
router.get("/menu-items", async (req, res) => {
    try {
        const vendorId = req.user.id;
        const [items, plan] = await Promise.all([
            menuItemsCollection
                .find({ vendorId })
                .sort({ createdAt: -1 })
                .toArray(),
            getVendorPlan(vendorId),
        ]);
        const result = items.map((item) => ({
            ...item,
            isPremium: plan === "Premium",
            isFeatured: plan === "Premium",
        }));
        res.send({
            success: true,
            data: result,
        });
    } catch (error) {
        console.error("Get vendor menu items error:", error);
        res.status(500).send({
            success: false,
            message: "Failed to fetch menu items!",
        });
    }
});
router.put("/menu-items/:id", async (req, res) => {
    try {
        const { id } = req.params;
        if (!ObjectId.isValid(id)) {
            return res.status(400).send({
                success: false,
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
                success: false,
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
                success: false,
                message: "Menu item not found!",
            });
        }
        res.send({
            success: true,
            message: "Menu item updated successfully!",
        });
    } catch (error) {
        console.error("Update menu item error:", error);
        res.status(500).send({
            success: false,
            message: "Failed to update menu item!",
        });
    }
});
router.patch("/menu-items/:id/availability", async (req, res) => {
    try {
        const { id } = req.params;
        const { isAvailable } = req.body;
        if (
            !ObjectId.isValid(id) ||
            typeof isAvailable !== "boolean"
        ) {
            return res.status(400).send({
                success: false,
                message: "Invalid request!",
            });
        }
        const vendorId = req.user.id;
        const item = await menuItemsCollection.findOne({
            _id: new ObjectId(id),
            vendorId,
        });
        if (!item) {
            return res.status(404).send({
                success: false,
                message: "Menu item not found!",
            });
        }
        if (item.status !== "Approved") {
            return res.status(403).send({
                success: false,
                message: "Only approved items can be activated!",
            });
        }
        if (isAvailable && !item.isAvailable) {
            const plan = await getVendorPlan(vendorId);
            if (plan === "Free") {
                const activeCount =
                    await menuItemsCollection.countDocuments({
                        vendorId,
                        status: "Approved",
                        isAvailable: true,
                    });
                if (activeCount >= 3) {
                    return res.status(403).send({
                        success: false,
                        message:
                            "Free plan allows only 3 active items. Upgrade to Premium for unlimited items!",
                    });
                }
            }
        }
        await menuItemsCollection.updateOne(
            {
                _id: new ObjectId(id),
                vendorId,
            },
            {
                $set: {
                    isAvailable,
                    updatedAt: new Date(),
                },
            }
        );
        res.send({
            success: true,
            message: isAvailable
                ? "Menu item activated successfully!"
                : "Menu item deactivated successfully!",
        });
    } catch (error) {
        console.error("Update availability error:", error);
        res.status(500).send({
            success: false,
            message: "Failed to update availability!",
        });
    }
});
router.delete("/menu-items/:id", async (req, res) => {
    try {
        const { id } = req.params;
        if (!ObjectId.isValid(id)) {
            return res.status(400).send({
                success: false,
                message: "Invalid menu item ID!",
            });
        }
        const result = await menuItemsCollection.deleteOne({
            _id: new ObjectId(id),
            vendorId: req.user.id,
        });
        if (!result.deletedCount) {
            return res.status(404).send({
                success: false,
                message: "Menu item not found!",
            });
        }
        res.send({
            success: true,
            message: "Menu item deleted successfully!",
        });
    } catch (error) {
        console.error("Delete menu item error:", error);
        res.status(500).send({
            success: false,
            message: "Failed to delete menu item!",
        });
    }
});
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
        console.error("Get vendor orders error:", error);
        res.status(500).send({
            success: false,
            message: "Failed to fetch orders!",
        });
    }
});
router.patch("/orders/:id/status", async (req, res) => {
    try {
        const { id } = req.params;
        const { status } = req.body;
        if (!ObjectId.isValid(id)) {
            return res.status(400).send({
                success: false,
                message: "Invalid order ID!",
            });
        }
        if (!["Accepted", "Rejected"].includes(status)) {
            return res.status(400).send({
                success: false,
                message: "Invalid order status!",
            });
        }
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
                success: false,
                message:
                    "Order is not pending, does not belong to you, or was already processed!",
            });
        }
        res.send({
            success: true,
            message: `Order ${status.toLowerCase()} successfully!`,
        });
    } catch (error) {
        console.error("Update order error:", error);
        res.status(500).send({
            success: false,
            message: "Failed to update order!",
        });
    }
});
router.get("/subscription", async (req, res) => {
    try {
        const vendorId = req.user.id;
        const plan = await getVendorPlan(vendorId);
        res.send({
            success: true,
            data: {
                plan,
                isPremium: plan === "Premium",
                isFeatured: plan === "Premium",
                premiumBadge: plan === "Premium" ? "Premium" : null,
                activeItemLimit: plan === "Premium" ? "Unlimited" : 3,
                benefits: plan === "Premium"
                    ? [
                        "Unlimited active menu items",
                        "Premium vendor badge",
                        "Featured homepage placement",
                        "Order management",
                    ]
                    : [
                        "Maximum 3 active menu items",
                        "Basic vendor dashboard",
                        "Order management",
                    ],
            },
        });
    } catch (error) {
        console.error("Get subscription error:", error);
        res.status(500).send({
            success: false,
            message: "Failed to fetch subscription!",
        });
    }
});
export default router;
