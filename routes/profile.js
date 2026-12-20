
import express from "express";
import multer from "multer";

const router = express.Router();

// Image upload settings
const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 5 * 1024 * 1024,
    },
    fileFilter: (req, file, cb) => {
        const allowedTypes = [
            "image/jpeg",
            "image/png",
            "image/webp",
        ];

        if (allowedTypes.includes(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error("Only JPG, PNG and WEBP images are allowed!"));
        }
    },
});

// Verify logged-in user
const verifyUser = async (req, res, next) => {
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

        req.user = session.user;
        next();

    } catch (error) {
        console.error("Profile authentication error:", error);

        return res.status(500).send({
            success: false,
            message: "Authentication failed!",
        });
    }
};

// Upload profile image
router.post(
    "/upload-image",
    verifyUser,
    (req, res, next) => {
        upload.single("image")(req, res, (error) => {
            if (error) {
                return res.status(400).send({
                    success: false,
                    message: error.message,
                });
            }

            next();
        });
    },
    async (req, res) => {
        try {
            if (!req.file) {
                return res.status(400).send({
                    success: false,
                    message: "Please select an image!",
                });
            }

            if (!process.env.IMGBB_API_KEY) {
                return res.status(500).send({
                    success: false,
                    message: "ImgBB API key is missing!",
                });
            }

            const imageBase64 = req.file.buffer.toString("base64");

            const formData = new URLSearchParams();
            formData.append("image", imageBase64);

            const response = await fetch(
                `https://api.imgbb.com/1/upload?key=${process.env.IMGBB_API_KEY}`,
                {
                    method: "POST",
                    body: formData,
                }
            );

            const result = await response.json();

            if (!response.ok || !result.success) {
                console.error("ImgBB upload failed:", result);

                return res.status(500).send({
                    success: false,
                    message: "Image upload failed!",
                });
            }

            return res.send({
                success: true,
                message: "Profile image uploaded successfully!",
                url: result.data.url,
            });

        } catch (error) {
            console.error("Profile image upload error:", error);

            return res.status(500).send({
                success: false,
                message: "Failed to upload profile image!",
            });
        }
    }
);

// Update profile information
router.patch("/update", verifyUser, async (req, res) => {
    try {
        const { name, image } = req.body;

        if (typeof name !== "string" || !name.trim()) {
            return res.status(400).send({
                success: false,
                message: "Name is required!",
            });
        }

        if (name.trim().length > 100) {
            return res.status(400).send({
                success: false,
                message: "Name cannot exceed 100 characters!",
            });
        }

        // Forward the update to Better Auth
        const response = await fetch(
            `${process.env.FRONTEND_URL}/api/auth/update-user`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    cookie: req.headers.cookie || "",
                },
                body: JSON.stringify({
                    name: name.trim(),
                    ...(typeof image === "string" && image.trim()
                        ? { image: image.trim() }
                        : {}),
                }),
                cache: "no-store",
            }
        );

        const result = await response.json();

        if (!response.ok || result?.error) {
            return res.status(response.status || 400).send({
                success: false,
                message:
                    result?.message ||
                    result?.error?.message ||
                    "Failed to update profile!",
            });
        }

        return res.send({
            success: true,
            message: "Profile updated successfully!",
            data: result,
        });

    } catch (error) {
        console.error("Profile update error:", error);

        return res.status(500).send({
            success: false,
            message: "Failed to update profile!",
        });
    }
});

export default router;
