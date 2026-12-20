
import jwt from "jsonwebtoken";

const verifyToken = (req, res, next) => {
    try {
        // Get token from request header
        const authHeader = req.headers.authorization;

        // Check if token exists
        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized! Token is required.",
            });
        }

        // Get actual token
        const token = authHeader.split(" ")[1];

        // Verify JWT token
        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET
        );

        // Store verified user information
        req.user = decoded;

        // Allow next route
        next();

    } catch (error) {
        return res.status(401).json({
            success: false,
            message: "Invalid or expired token.",
        });
    }
};

export default verifyToken;
