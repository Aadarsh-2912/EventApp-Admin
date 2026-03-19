const { getFirestore } = require('../config/firebase');
const { v4: uuidv4 } = require('uuid');

// Mock data definitions (moved out for reuse)
const MOCK_VENDORS = {
    'catering_123': {
        id: 'catering_123',
        type: "Catering",
        name: "Al safa Catering",
        location: "Masab Tank",
        rating: 4.5,
        reviewsCount: 89,
        images: ["cat_url1"],
        about: "Specializing in authentic Hyderabadi cuisine.",
        reviews: [
            { user: "Shubham", rating: 4, comment: "Magical world! Great place to hang out." },
            { user: "Shubham", rating: 5, comment: "Unparalleled experience." }
        ]
    },
    'card_123': {
        id: 'card_123',
        type: "Invitation Card",
        name: "New Age Cards",
        location: "Koti",
        rating: 4.2,
        reviewsCount: 45,
        images: ["card_url1"],
        about: "Premium wedding cards with customizable designs.",
        specifications: {
            "Card Type": "With Envelope",
            "Printing Style": "Foil Stamped",
            "Card Material": "Matte",
            "Delivery Timeframe": "15 days",
            "Includes an RSVP Card": "No"
        },
        reviews: [
            { user: "Ahmed", rating: 5, comment: "Beautiful designs and timely delivery." }
        ]
    },
    'card_456': {
        id: 'card_456',
        type: "Invitation Card",
        name: "Royal Impressions",
        location: "Banjara Hills",
        rating: 4.6,
        reviewsCount: 112,
        images: ["card_url2"],
        about: "Luxury wedding cards for all traditions.",
        specifications: {
            "Card Type": "Box Invite",
            "Printing Style": "Digital + Gold",
            "Card Material": "Velvet",
            "Delivery Timeframe": "20 days",
            "Includes an RSVP Card": "Yes"
        },
        reviews: [
            { user: "Raj", rating: 5, comment: "Absolutely stunning craftsmanship." }
        ]
    },
    'car_123': {
        id: 'car_123',
        type: "Car Rental",
        name: "Amazing Car Rentals",
        location: "Masab Tank",
        rating: 4.5,
        reviewsCount: 32,
        images: ["car_bmw_url"],
        pricePerHour: 1000,
        extraChargesPerHour: 200,
        about: "Premium luxury cars for your special day.",
        specifications: {
            "Brand Name": "BMW",
            "Model Name": "i5 M60 xDrive",
            "Car Category": "Sedan",
            "Year of Manufacturing": "2022",
            "Driver": "Included"
        },
        reviews: [
            { user: "Shubham", rating: 4, comment: "Great car, smooth ride." }
        ]
    },
    'photo_123': {
        id: 'photo_123',
        type: "Photography",
        name: "One Click Photography",
        location: "Madhapur",
        rating: 4.8,
        reviewsCount: 56,
        images: ["photo_url1"],
        startingPrice: 10000,
        about: "Capturing moments that last a lifetime.",
        additionalDetails: [
            { label: "Number of edited photos", value: "10" },
            { label: "Number of edited videos", value: "10" },
            { label: "Team Members", value: "6" },
            { label: "Delivery of photos in", value: "5 days" },
            { label: "Delivery of videos in", value: "10 days" },
            { label: "Photo delivery method", value: "USB drive, Printed Album" },
            { label: "Video delivery method", value: "USB drive, online link" },
            { label: "Video resolution", value: "4k UHD (2160k)" }
        ]
    },
    'makeup_123': {
        id: 'makeup_123',
        type: "Makeup Artist",
        name: "Zafrin Bridal Makeup",
        location: "Madhapur",
        rating: 4.6,
        reviewsCount: 42,
        images: ["makeup_url1"],
        startingPrice: 10000,
        about: "Expert bridal makeup artist with over 5 years of experience.",
        thingsToKnow: [
            "Makeup stays intact for 8-10 hours",
            "Artists may require 10-15 minutes setup time",
            "Ensure outfit and accessories are ready during the session for the perfect look"
        ]
    },
    'florist_123': {
        id: 'florist_123',
        type: "Florist",
        name: "Zareen Flower Arts",
        location: "Madhapur",
        rating: 4.7,
        reviewsCount: 28,
        images: ["florist_url1"],
        startingPrice: 20000,
        about: "Beautiful floral arrangements for your dream wedding.",
    },
    'decorator_123': {
        id: 'decorator_123',
        type: "Decoration",
        name: "Nayeem Decors",
        location: "Panjagutta",
        rating: 4.5,
        reviewsCount: 36,
        images: ["decor_url1"],
        startingPrice: 10000,
        about: "Transforming venues into magical spaces.",
    },
    'music_123': {
        id: 'music_123',
        type: "Music & Entertainment",
        name: "Shabbir DJ",
        location: "Madhapur",
        rating: 4.5, // Assumed from stars
        reviewsCount: 15,
        images: ["music_url1"],
        startingPrice: 10000,
        about: "Rocking your party events.",
        additionalDetails: [
            { label: "Years of Experience", value: "4 years" },
            { label: "Crew Members", value: "6 members" },
            { label: "Service duration", value: "5 hours" },
            { label: "Extra Charges per hour", value: "₹500" },
            { label: "Available equipment", value: "Sound system Mixer, Lighting, Smoke machine, LED screens" }
        ]
    },
    'officiant_123': {
        id: 'officiant_123',
        type: "Religious Officiants",
        name: "Rafi mouinuddin rabbi",
        location: "Golconda",
        rating: 4.5,
        reviewsCount: 12,
        images: ["officiant_url1"],
        startingPrice: 20000,
        about: "Experienced officiant for your spiritual ceremonies.",
        additionalDetails: [
            { label: "Ceremonies Performed", value: "Wedding" },
            { label: "Known Languages", value: "Urdu, Hindi, English" },
            { label: "Experience", value: "20 Yrs" }
        ],
        pricingDetails: [
            { label: "Ceremony Fee", value: "₹20,000" },
            { label: "Travelling Fee", value: "₹200" }
        ]
    },
    'bawarchi_123': {
        id: 'bawarchi_123',
        type: "Bawarchi",
        name: "Razak Pasha",
        location: "Madhapur",
        rating: 4.5,
        reviewsCount: 40,
        images: ["bawarchi_url1"],
        startingPrice: 10000,
        about: "Expert in traditional hygiene cooking for large gatherings.",
    },
    // Default Venue Mock
    'venue_123': {
        id: 'venue_123',
        type: "Venue",
        name: "Ruhana Celebrations",
        location: "Masab Tank",
        pricePerDay: 80000,
        rating: 4.8,
        reviewsCount: 124,
        images: ["url1", "url2"],
        about: "The hall is spacious and can accommodate 500 people easily. Facilities like lift, AC, and cleanliness are well-maintained.",
        guestArrangement: "Separate",
        capacity: {
            min: 100,
            max: 1200
        },
        operatingHours: "6:30 PM to 3:30 AM",
        address: "1-2-40, Hotel Incredible One, 41 & 43, Park Ln, Secunderabad, Telangana 500003",
        facilities: [
            { name: "Power backup", icon: "power" },
            { name: "Valet parking", icon: "parking" },
            { name: "Air conditioned", icon: "ac" },
            { name: "Catering", icon: "food" },
            { name: "Music/DJ", icon: "music" },
            { name: "Lift", icon: "lift" }
        ],
        additionalDetails: [
            { label: "Venue Size", value: "2500 sq ft" },
            { label: "Grace Time Allowed", value: "1 hour" },
            { label: "Extra Charged per hour", value: "₹ 1,000" },
            { label: "Bride & Groom Dining Setup", value: "Last round" },
            { label: "Dishwasher Staff", value: "10" },
            { label: "Waiter Staff", value: "15" },
            { label: "Parking Availability", value: "Medium (Up to 100 Vehicles)" },
            { label: "Included Staff", value: "15" }
        ],
        reviews: [
            { user: "Shubham", rating: 5, comment: "Magical world! Great place to hang out with family friends and kids." },
            { user: "Shubham", rating: 5, comment: "The world's largest film city promises an unparalleled experience." }
        ]
    }
};

// Check availability for a vendor
const checkAvailability = async (req, res) => {
    try {
        const db = getFirestore();
        const { vendorId } = req.params;
        const { date, time } = req.query;

        if (!date) {
            return res.status(400).json({ error: 'Date is required' });
        }

        // Check if there are any confirmed bookings for this vendor on this date/time
        // This is a simplified check. Real logic would depend on vendor capacity, etc.
        const bookingsRef = db.collection('bookings');
        const query = bookingsRef
            .where('selectedVendors', 'array-contains', vendorId) // Assuming array of vendor IDs or objects containing IDs
            .where('eventDate', '==', date)
            .where('status', '==', 'confirmed'); // Only check confirmed bookings

        const snapshot = await query.get();

        const isAvailable = snapshot.empty;

        res.status(200).json({
            vendorId,
            date,
            isAvailable,
            message: isAvailable ? 'Vendor is available' : 'Vendor is fully booked for this date'
        });

    } catch (error) {
        console.error('Error checking availability:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// Get Vendor Details (Screen 1)
const getVendorDetails = async (req, res) => {
    try {
        const db = getFirestore();
        const { vendorId } = req.params;

        // Try getting from DB first
        const doc = await db.collection('vendors').doc(vendorId).get();

        if (doc.exists) {
            return res.status(200).json({ id: doc.id, ...doc.data() });
        }

        // Fallback to MOCK_VENDORS if not found in db
        if (MOCK_VENDORS[vendorId]) {
            return res.status(200).json(MOCK_VENDORS[vendorId]);
        }

        // Default to Venue mock (Ruhana) if not found in db or mocks (and let's assume venue_123 is roughly equivalent)
        return res.status(200).json({ id: vendorId, ...MOCK_VENDORS['venue_123'] });

    } catch (error) {
        console.error('Error getting vendor details:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// Get Vendor Booking Options (Screen 2 Data - Add-ons, Event Types)
const getVendorBookingOptions = async (req, res) => {
    try {
        const db = getFirestore();
        const { vendorId } = req.params;

        // Mocking structure based on image
        const bookingOptions = {
            vendorId,
            eventTypes: ["Wedding", "Reception", "Birthday", "Corporate Event", "Engagement"],
            addOnServices: [
                { id: "s1", name: "Themed stage decoration", price: 12000 },
                { id: "s2", name: "Floral arrangements", price: 14000 },
                { id: "s3", name: "Entry gate decoration", price: 5000 },
                { id: "s4", name: "Security staff", price: 14000 }
            ]
        };

        if (vendorId === 'photo_123') {
            return res.status(200).json({
                vendorId,
                packages: [
                    {
                        id: 'pkg1',
                        name: 'Wedding Package 1',
                        price: 20000,
                        features: [
                            'Wedding photography',
                            'Wedding Videography',
                            'Drone Photo / Video',
                            'Photo Album',
                            'Cinematic Video'
                        ]
                    },
                    {
                        id: 'pkg2',
                        name: 'Wedding Package 2',
                        price: 32000,
                        features: [
                            'Wedding photography',
                            'Wedding Videography',
                            'Drone Photo / Video',
                            'Photo Album',
                            'Cinematic Video'
                        ]
                    }
                ],
                customServices: [
                    { name: 'Wedding Photography', price: 12000 },
                    { name: 'Pre-Wedding Shoot', price: 14000 },
                    { name: 'Candid Photography', price: 5000 },
                    { name: 'Wedding Videography', price: 20000 },
                    { name: 'Cinematic videography', price: 11000 },
                    { name: 'Live streaming', price: 21000 },
                    { name: 'Photo Album design', price: 15000 },
                    { name: 'Drone Photography', price: 14000 }
                ]
            });
        }

        if (vendorId === 'makeup_123') {
            return res.status(200).json({
                vendorId,
                packages: [
                    {
                        id: 'pkg1',
                        name: 'Bridal Package 1',
                        price: 20000,
                        features: [
                            'Bridal Makeup',
                            'Facials and Skincare',
                            'Hair Treatments',
                            'Grooming',
                            'Outfit Draping'
                        ]
                    },
                    {
                        id: 'pkg2',
                        name: 'Bridal Package 2',
                        price: 32000,
                        features: [
                            'Bridal Makeup',
                            'Facials and Skincare',
                            'Hair Treatments',
                            'Grooming',
                            'Makeup Trials'
                        ]
                    }
                ],
                customServices: [
                    { name: 'Hair Styling', price: 12000 },
                    { name: 'Saree/Dress Draping', price: 14000 },
                    { name: 'Nail Art', price: 5000 },
                    { name: 'Skincare/Pre-Event Treatments', price: 20000 },
                    { name: 'Hair Treatments', price: 11000 },
                    { name: 'Grooming', price: 21000 },
                    { name: 'Outfit Draping', price: 15000 },
                    { name: 'Mehendi', price: 14000 }
                ]
            });
        }

        if (vendorId === 'florist_123') {
            return res.status(200).json({
                vendorId,
                // Florist mostly has custom services based on the image
                customServices: [
                    { name: 'Wedding stage decoration', price: 12000 },
                    { name: 'Mandap Setup', price: 14000 },
                    { name: 'Table Centerpieces', price: 5000 },
                    { name: 'Car Decoration', price: 20000 },
                    { name: 'Event Hall Decoration', price: 11000 },
                    { name: 'Wedding Garlands', price: 21000 }
                ]
            });
        }

        if (vendorId === 'decorator_123') {
            return res.status(200).json({
                vendorId,
                customServices: [
                    { name: 'Wedding stage decoration', price: 12000 },
                    { name: 'Mandap Setup', price: 14000 },
                    { name: 'Table & Chair Decoration', price: 5000 },
                    { name: 'Entrance Arch', price: 20000 },
                    { name: 'Event Hall Decoration', price: 11000 },
                    { name: 'Themed Photo Booth', price: 21000 }
                ]
            });
        }

        if (vendorId === 'bawarchi_123') {
            return res.status(200).json({
                vendorId,
                packages: [
                    {
                        id: 'pkg1',
                        name: 'Basic Package',
                        price: 32000,
                        guestCount: 500,
                        features: [
                            '4 Starters',
                            '3 Main Course',
                            '2 Deserts',
                            '1 Welcome Drink',
                            '2 Mocktails'
                        ]
                    },
                    {
                        id: 'pkg2',
                        name: 'Premium Package',
                        price: 96000,
                        guestCount: 500,
                        features: [
                            '4 Starters',
                            '3 Main Course',
                            '2 Deserts',
                            '1 Welcome Drink',
                            '2 Mocktails'
                        ]
                    }
                ]
            });
        }

        res.status(200).json(bookingOptions);

    } catch (error) {
        console.error('Error getting vendor booking options:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// New Function for Catering Menu
const getVendorMenu = async (req, res) => {
    try {
        const { vendorId } = req.params;

        // Mock menu data
        const menu = {
            categories: ["Veg", "Non Veg", "Mixed"],
            sections: [
                {
                    title: "Starters",
                    items: [
                        { id: "st1", name: "Paneer Tikka", price: 99, unit: "plate", type: "veg" },
                        { id: "st2", name: "Chicken Wings", price: 99, unit: "plate", type: "non-veg" },
                        { id: "st3", name: "Spring Rolls", price: 99, unit: "plate", type: "veg" },
                        { id: "st4", name: "Samosa", price: 99, unit: "plate", type: "veg" },
                        { id: "st5", name: "KFC Chicken", price: 99, unit: "plate", type: "non-veg" },
                        { id: "st6", name: "Tandoori Prawns", price: 99, unit: "plate", type: "non-veg" },
                        { id: "st7", name: "Malai Tikka", price: 99, unit: "plate", type: "veg" },
                        { id: "st8", name: "Garlic Chicken", price: 99, unit: "plate", type: "non-veg" },
                        { id: "st9", name: "Chicken 65", price: 99, unit: "plate", type: "non-veg" },
                        { id: "st10", name: "Mushroom Tikka", price: 99, unit: "plate", type: "veg" }
                    ]
                },
                {
                    title: "Main Course",
                    items: [
                        { id: "mc1", name: "Butter Chicken", price: 99, unit: "plate", type: "non-veg" },
                        { id: "mc2", name: "Dal Makhani", price: 99, unit: "plate", type: "veg" },
                        { id: "mc3", name: "Biryani", price: 99, unit: "plate", type: "mixed" },
                        { id: "mc4", name: "Grilled Fish", price: 99, unit: "plate", type: "non-veg" },
                        { id: "mc5", name: "Bruschetta", price: 99, unit: "plate", type: "veg" },
                        { id: "mc6", name: "Paneer Tikka", price: 99, unit: "plate", type: "veg" }
                    ]
                },
                {
                    title: "Deserts",
                    items: [
                        { id: "ds1", name: "Gulab Jamun", price: 99, unit: "plate", type: "veg" },
                        { id: "ds2", name: "Ice Cream", price: 99, unit: "plate", type: "veg" },
                        { id: "ds3", name: "Chocolate Cake", price: 99, unit: "plate", type: "veg" },
                        { id: "ds4", name: "Fruit Tart", price: 99, unit: "plate", type: "veg" },
                        { id: "ds5", name: "Kulfi", price: 99, unit: "plate", type: "veg" }
                    ]
                }
            ]
        };

        res.status(200).json(menu);

    } catch (error) {
        console.error("Error getting vendor menu:", error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// New: Get Vendors by Service (Category)
const getVendorsByService = async (req, res) => {
    try {
        const db = getFirestore();
        const { category } = req.query;

        console.log(`Searching for category in DB: ${category}`);

        if (!category) {
            return res.status(400).json({ error: 'Category query parameter is required' });
        }

        // Map categories to collection names based on actual Firestore collections
        const COLLECTION_MAP = {
            'Venue': 'venues', // Found in debug output
            'Catering': 'catering', // Found in debug output
            'Photography': 'photography', // Found in debug output
            'Makeup Artist': 'makeup', // Found in debug output (assuming 'makeup' maps to this)
            'Invitation Card': 'invitationCards', // Found in debug output
            'Car Rental': 'carRental', // Found in debug output
            'Florist': 'florist', // Found in debug output
            'Decoration': 'decoration', // Found in debug output
            'Music & Entertainment': 'musicEntertainment', // Found in debug output
            'Religious Officiants': 'religiousOfficiant', // Found in debug output
            'Bawarchi': 'bawarchi' // Found in debug output
        };

        // Determine collection name
        // 1. Check strict map
        let collectionName = COLLECTION_MAP[category];

        // 2. Fallback: simple pluralization (lowercase + s) if not mapped
        if (!collectionName) {
            collectionName = category.toLowerCase().replace(/\s+/g, '_') + 's';
        }

        console.log(`Querying collection: ${collectionName}`);

        // Fetch all documents from the determined collection
        const snapshot = await db.collection(collectionName).get();

        const vendors = [];
        snapshot.forEach(doc => {
            // Add ID to data
            vendors.push({ id: doc.id, ...doc.data() });
        });

        console.log(`Found ${vendors.length} vendors in ${collectionName}`);

        res.status(200).json(vendors);

    } catch (error) {
        console.error('Error fetching vendors by service:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// Create a review for a vendor by an authenticated user
const createVendorReview = async (req, res) => {
    try {
        const db = getFirestore();
        const userId = req.user && req.user.uid;
        const { vendorId } = req.params;
        const { rating, reviewDescription } = req.body;

        if (!userId) {
            return res.status(401).json({ error: 'Unauthorized: User ID not found in token' });
        }

        if (!vendorId) {
            return res.status(400).json({ error: 'Missing vendorId in path' });
        }

        const numericRating = Number(rating);
        if (!numericRating || numericRating < 1 || numericRating > 5) {
            return res.status(400).json({ error: 'Rating must be a number between 1 and 5' });
        }

        if (!reviewDescription || typeof reviewDescription !== 'string' || !reviewDescription.trim()) {
            return res.status(400).json({ error: 'Review description is required' });
        }

        // Optional: ensure user has at least one confirmed booking with this vendor
        const bookingsSnapshot = await db
            .collection('bookings')
            .where('userId', '==', userId)
            .where('vendorId', '==', vendorId)
            .where('status', '==', 'confirmed')
            .limit(1)
            .get();

        if (bookingsSnapshot.empty) {
            return res.status(403).json({
                error: 'Forbidden: You can only review vendors you have a confirmed booking with'
            });
        }

        const now = new Date().toISOString();
        const reviewId = uuidv4();

        const reviewData = {
            id: reviewId,
            vendorId,
            userId,
            rating: numericRating,
            reviewDescription: reviewDescription.trim(),
            createdAt: now,
            updatedAt: now
        };

        await db.collection('vendorReviews').doc(reviewId).set(reviewData);

        res.status(201).json({
            status: 'success',
            message: 'Review submitted successfully',
            data: reviewData
        });
    } catch (error) {
        console.error('Error creating vendor review:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// Get all reviews for a vendor
const getVendorReviews = async (req, res) => {
    try {
        const db = getFirestore();
        const { vendorId } = req.params;

        if (!vendorId) {
            return res.status(400).json({ error: 'Missing vendorId in path' });
        }

        const snapshot = await db
            .collection('vendorReviews')
            .where('vendorId', '==', vendorId)
            .get();

        let reviews = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));

        // Sort newest first without requiring a Firestore index
        reviews.sort((a, b) => {
            const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
            const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
            return bTime - aTime;
        });

        res.status(200).json({
            status: 'success',
            count: reviews.length,
            vendorId,
            data: reviews
        });
    } catch (error) {
        console.error('Error fetching vendor reviews:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};


module.exports = {
    checkAvailability,
    getVendorDetails,
    getVendorBookingOptions,
    getVendorMenu,
    getVendorsByService,
    createVendorReview,
    getVendorReviews
};
