
import express from "express";
import { ObjectId } from "mongodb";
import verifyAdmin from "../middleware/verifyAdmin.js";

const router = express.Router();

let usersCollection;
let menuItemsCollection;
let transactionsCollection;

export const setAdminCollections = (collections) => {
    usersCollection = collections.usersCollection;
    menuItemsCollection = collections.menuItemsCollection;
    transactionsCollection = collections.transactionsCollection;
};

router.use(verifyAdmin);

// Get Users with Search and Role Filter
router.get("/users", async (req, res) => {
    try {
        const { search = "", role = "" } = req.query;
        const filter = {};

        if (search.trim()) {
            const safeSearch = search.trim().replace(
                /[.*+?^${}()|[\]\\]/g,
                "\\$&"
            );

            filter.$or = [
                {
                    name: {
                        $regex: safeSearch,
                        $options: "i",
                    },
                },
                {
                    email: {
                        $regex: safeSearch,
                        $options: "i",
                    },
                },
            ];
        }

        if (["admin", "vendor", "customer"].includes(role)) {
            filter.role = role;
        }

        const users = await usersCollection
            .find(filter)
            .project({
                name: 1,
                email: 1,
                image: 1,
                role: 1,
                isBlocked: 1,
                businessName: 1,
                createdAt: 1,
            })
            .sort({ createdAt: -1 })
            .toArray();

        res.send({
            success: true,
            data: users,
        });
    } catch (error) {
        console.error("Get users error:", error);

        res.status(500).send({
            success: false,
            message: "Failed to fetch users!",
        });
    }
});

// Block or Unblock User
router.patch("/users/:id/block", async (req, res) => {
    try {
        const { id } = req.params;
        const { isBlocked } = req.body;

        if (
            !ObjectId.isValid(id) ||
            typeof isBlocked !== "boolean"
        ) {
            return res.status(400).send({
                success: false,
                message: "Invalid request!",
            });
        }

        const idFilter = {
            $or: [
                { _id: new ObjectId(id) },
                { _id: id },
                { id: id },
            ],
        };

        const targetUser = await usersCollection.findOne(idFilter);

        if (!targetUser) {
            return res.status(404).send({
                success: false,
                message: "User not found!",
            });
        }

        if (targetUser.role === "admin") {
            return res.status(403).send({
                success: false,
                message: "You cannot block or unblock an admin!",
            });
        }

        if (!["customer", "vendor"].includes(targetUser.role)) {
            return res.status(403).send({
                success: false,
                message: "Only customers and vendors can be blocked!",
            });
        }

        await usersCollection.updateOne(
            {
                _id: targetUser._id,
            },
            {
                $set: {
                    isBlocked,
                    updatedAt: new Date(),
                },
            }
        );

        res.send({
            success: true,
            message: isBlocked
                ? "User blocked successfully!"
                : "User unblocked successfully!",
        });
    } catch (error) {
        console.error("Block user error:", error);

        res.status(500).send({
            success: false,
            message: "Failed to update user status!",
        });
    }
});

// Get Transactions
router.get("/transactions", async (req, res) => {
    try {
        const transactions = await transactionsCollection
            .find({})
            .sort({ createdAt: -1 })
            .toArray();

        res.send({
            success: true,
            data: transactions,
        });
    } catch (error) {
        console.error("Admin transactions error:", error);

        res.status(500).send({
            success: false,
            message: "Failed to fetch transactions!",
        });
    }
});

// Delete Menu Item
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

// Approve or Reject Menu Item
router.patch("/menu-items/:id/status", async (req, res) => {
    try {
        const { id } = req.params;
        const { status } = req.body;

        if (!ObjectId.isValid(id)) {
            return res.status(400).send({
                success: false,
                message: "Invalid menu item ID!",
            });
        }

        if (!["Approved", "Rejected"].includes(status)) {
            return res.status(400).send({
                success: false,
                message: "Invalid menu item status!",
            });
        }

        const result = await menuItemsCollection.updateOne(
            {
                _id: new ObjectId(id),
            },
            {
                $set: {
                    status,
                    ...(status === "Rejected" && {
                        isAvailable: false,
                    }),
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
            message: `Menu item ${status.toLowerCase()} successfully!`,
        });
    } catch (error) {
        console.error("Update menu status error:", error);

        res.status(500).send({
            success: false,
            message: "Failed to update menu item status!",
        });
    }
});

// Get Menu Items with Advanced Search and Status Filter
router.get("/menu-items", async (req, res) => {
    try {
        const { search = "", status = "all" } = req.query;

        const filter = {};

        // Search by name, category, vendor or location
        if (search.trim()) {
            const safeSearch = search.trim().replace(
                /[.*+?^${}()|[\]\\]/g,
                "\\$&"
            );

            filter.$or = [
                {
                    name: {
                        $regex: safeSearch,
                        $options: "i",
                    },
                },
                {
                    category: {
                        $regex: safeSearch,
                        $options: "i",
                    },
                },
                {
                    vendorName: {
                        $regex: safeSearch,
                        $options: "i",
                    },
                },
                {
                    location: {
                        $regex: safeSearch,
                        $options: "i",
                    },
                },
            ];
        }

        // Filter by menu item status
        if (["Pending", "Approved", "Rejected"].includes(status)) {
            filter.status = status;
        }

        const result = await menuItemsCollection
            .find(filter)
            .sort({ createdAt: -1 })
            .toArray();

        res.send({
            success: true,
            data: result,
        });
    } catch (error) {
        console.error("Admin menu items error:", error);

        res.status(500).send({
            success: false,
            message: "Failed to fetch menu items!",
        });
    }
});

// Dashboard Statistics
router.get("/stats", async (req, res) => {
    try {
        const [
            totalUsers,
            totalVendors,
            totalCustomers,
            totalMenuItems,
            pendingMenuItems,
            totalTransactions,
        ] = await Promise.all([
            usersCollection.countDocuments({}),
            usersCollection.countDocuments({
                role: "vendor",
            }),
            usersCollection.countDocuments({
                role: "customer",
            }),
            menuItemsCollection.countDocuments({}),
            menuItemsCollection.countDocuments({
                status: "Pending",
            }),
            transactionsCollection.countDocuments({}),
        ]);

        res.send({
            success: true,
            stats: {
                totalUsers,
                totalVendors,
                totalCustomers,
                totalMenuItems,
                pendingMenuItems,
                totalTransactions,
            },
        });
    } catch (error) {
        console.error("Dashboard stats error:", error);

        res.status(500).send({
            success: false,
            message: "Failed to load dashboard statistics!",
        });
    }
});

export default router;
