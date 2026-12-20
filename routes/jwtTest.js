
import express from "express";
import jwt from "jsonwebtoken";
import verifyToken from "../middleware/verifyToken.js";

const router = express.Router();

// Create JWT token for testing
// Development only
router.get("/create-token", (req, res) => {
    if (process.env.NODE_ENV === "production") {
        return res.status(404).json({
            success: false,
            message: "Route not found",
        });
    }

    const user = {
        userId: "pizzahub-test-user-123",
        email: "test@pizzahub.com",
        role: "customer",
    };

    const token = jwt.sign(
        user,
        process.env.JWT_SECRET,
        {
            expiresIn: "1h",
        }
    );

    res.json({
        success: true,
        message: "Test token created successfully",
        token,
    });
});

// Protected route
router.get("/protected", verifyToken, (req, res) => {
    res.json({
        success: true,
        message: "JWT verification successful!",
        user: req.user,
    });
});

export default router;
