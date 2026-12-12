
const verifyVendor = async (req, res, next) => {
    try {
        const response = await fetch(
            `${process.env.FRONTEND_URL}/api/auth/get-session`,
            {
                headers: {
                    cookie: req.headers.cookie || "",
                },
            }
        );

        const session = await response.json();

        if (!response.ok || !session?.user) {
            return res.status(401).send({
                success: false,
                message: "Please login first!",
            });
        }

        if (session.user.role !== "vendor") {
            return res.status(403).send({
                success: false,
                message: "Only vendors can access this route!",
            });
        }

        req.user = session.user;

        next();
    } catch (error) {
        console.error("Authentication error:", error);

        res.status(500).send({
            success: false,
            message: "Authentication failed!",
        });
    }
};

export default verifyVendor;