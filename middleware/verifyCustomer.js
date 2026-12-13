
const verifyCustomer = async (req, res, next) => {
    try {
        const response = await fetch(
            `${process.env.FRONTEND_URL}/api/auth/get-session`,
            {
                headers: {
                    cookie: req.headers.cookie || "",
                },
                cache: "no-store",
            }
        );

        const session = await response.json();

        if (!response.ok || !session?.user) {
            return res.status(401).send({
                success: false,
                message: "Please login first!",
            });
        }

        if (session.user.isBlocked === true) {
            return res.status(403).send({
                success: false,
                message: "Your account has been blocked!",
            });
        }

        if (session.user.role !== "customer") {
            return res.status(403).send({
                success: false,
                message: "Only customers can access this route!",
            });
        }

        req.user = session.user;
        next();

    } catch (error) {
        console.error("Customer authentication error:", error);

        return res.status(500).send({
            success: false,
            message: "Authentication failed!",
        });
    }
};

export default verifyCustomer;
