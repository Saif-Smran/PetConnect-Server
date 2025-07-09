const express = require('express');
const cors = require('cors');
const { MongoClient, ObjectId } = require('mongodb');
const jwt = require('jsonwebtoken');
const admin = require('firebase-admin');
require('dotenv').config();

// Initialize Firebase Admin SDK
const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
admin.initializeApp({
    credential: admin.credential.cert(serviceAccount)
});

// Initialize Stripe with proper error handling
let stripe;
if (process.env.STRIPE_SECRET_KEY) {
    stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
} else {
    console.warn('⚠️ STRIPE_SECRET_KEY not found. Stripe functionality will be disabled.');
}


const app = express();
const port = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());


// MongoDB connection 
const uri = process.env.MONGO_URI;
// console.log(`Using MongoDB URI: ${uri}`);


if (!uri) {
    console.error('❌ MongoDB URI is not defined. Please set MONGODB_URI environment variable or check your .env file');
    process.exit(1);
}

// Create client
const client = new MongoClient(uri);

async function run() {
    try {
        // Connect the client
        await client.connect();
        console.log('✅ Connected to MongoDB');

        const db = client.db('PetConnect');
        const petCollection = db.collection('petList');
        const donationCollection = db.collection('donationList');
        const donationRecordsCollection = db.collection('donationRecords');
        const usersCollection = db.collection('users');

        // JWT Authentication Middleware
        const authenticateToken = (req, res, next) => {
            const authHeader = req.headers['authorization'];
            const token = authHeader && authHeader.split(' ')[1];

            if (!token) {
                return res.status(401).json({ error: 'Access token required' });
            }

            jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
                if (err) {
                    return res.status(403).json({ error: 'Invalid or expired token' });
                }
                req.user = user;
                next();
            });
        };

        // Admin middleware
        const requireAdmin = async (req, res, next) => {
            try {
                const user = await usersCollection.findOne({ uid: req.user.uid });
                if (!user || user.role !== 'admin') {
                    return res.status(403).json({ error: 'Admin access required' });
                }
                next();
            } catch (error) {
                res.status(500).json({ error: 'Error checking admin status' });
            }
        };

        // ===============================
        // AUTHENTICATION ROUTES
        // ===============================

        // Save user to database and issue JWT
        app.post('/auth/save-user', async (req, res) => {
            try {
                const { uid, email, displayName, photoURL, provider, isFirstTime } = req.body;

                // Check if user already exists
                let user = await usersCollection.findOne({ uid });

                if (!user) {
                    // Create new user with default role
                    user = {
                        uid,
                        email,
                        displayName: displayName || '',
                        photoURL: photoURL || '',
                        provider,
                        role: 'user', // Default role
                        isFirstTime: true,
                        createdAt: new Date(),
                        updatedAt: new Date()
                    };

                    await usersCollection.insertOne(user);
                    console.log(`✅ New user created: ${email}`);
                } else {
                    // Update existing user info if needed
                    const updateData = {
                        updatedAt: new Date()
                    };

                    // Update display name if provided and different
                    if (displayName && displayName !== user.displayName) {
                        updateData.displayName = displayName;
                    }

                    // Update photo URL if provided and different
                    if (photoURL && photoURL !== user.photoURL) {
                        updateData.photoURL = photoURL;
                    }

                    // Only update if there are changes
                    if (Object.keys(updateData).length > 1) { // More than just updatedAt
                        await usersCollection.updateOne(
                            { uid },
                            { $set: updateData }
                        );
                    }

                    // Mark that this is not the first time if user already exists
                    user.isFirstTime = false;
                }

                // Generate JWT token
                const token = jwt.sign(
                    { uid, email, role: user.role },
                    process.env.JWT_SECRET,
                    { expiresIn: '7d' }
                );

                res.json({
                    success: true,
                    access_token: token,
                    isFirstTime: user.isFirstTime,
                    user: {
                        uid,
                        email,
                        displayName: user.displayName,
                        photoURL: user.photoURL,
                        role: user.role
                    }
                });

            } catch (error) {
                console.error('❌ Error saving user:', error);
                res.status(500).json({ error: 'Error saving user to database' });
            }
        });

        // Get user profile
        app.get('/auth/profile', authenticateToken, async (req, res) => {
            try {
                const user = await usersCollection.findOne({ uid: req.user.uid });
                if (!user) {
                    return res.status(404).json({ error: 'User not found' });
                }

                res.json({
                    uid: user.uid,
                    email: user.email,
                    displayName: user.displayName,
                    photoURL: user.photoURL,
                    role: user.role,
                    createdAt: user.createdAt
                });
            } catch (error) {
                console.error('❌ Error fetching user profile:', error);
                res.status(500).json({ error: 'Error fetching user profile' });
            }
        });

        // Get all users (Admin only)
        app.get('/auth/users', authenticateToken, requireAdmin, async (req, res) => {
            try {
                const users = await usersCollection.find({}, { 
                    projection: { 
                        uid: 1, 
                        email: 1, 
                        displayName: 1, 
                        photoURL: 1, 
                        role: 1, 
                        createdAt: 1 
                    } 
                }).toArray();

                res.json(users);
            } catch (error) {
                console.error('❌ Error fetching users:', error);
                res.status(500).json({ error: 'Error fetching users' });
            }
        });

        // Promote user to admin (Admin only)
        app.patch('/auth/users/:uid/promote', authenticateToken, requireAdmin, async (req, res) => {
            try {
                const { uid } = req.params;
                
                const result = await usersCollection.updateOne(
                    { uid },
                    { 
                        $set: { 
                            role: 'admin',
                            updatedAt: new Date()
                        } 
                    }
                );

                if (result.matchedCount === 0) {
                    return res.status(404).json({ error: 'User not found' });
                }

                res.json({ success: true, message: 'User promoted to admin successfully' });
            } catch (error) {
                console.error('❌ Error promoting user:', error);
                res.status(500).json({ error: 'Error promoting user' });
            }
        });

        // Demote admin to user (Admin only)
        app.patch('/auth/users/:uid/demote', authenticateToken, requireAdmin, async (req, res) => {
            try {
                const { uid } = req.params;
                
                // Prevent demoting yourself
                if (uid === req.user.uid) {
                    return res.status(400).json({ error: 'Cannot demote yourself' });
                }
                
                const result = await usersCollection.updateOne(
                    { uid },
                    { 
                        $set: { 
                            role: 'user',
                            updatedAt: new Date()
                        } 
                    }
                );

                if (result.matchedCount === 0) {
                    return res.status(404).json({ error: 'User not found' });
                }

                res.json({ success: true, message: 'User demoted to regular user successfully' });
            } catch (error) {
                console.error('❌ Error demoting user:', error);
                res.status(500).json({ error: 'Error demoting user' });
            }
        });

        // Check if user exists in database
        app.get('/auth/check-user/:uid', async (req, res) => {
            try {
                const { uid } = req.params;
                
                const user = await usersCollection.findOne({ uid });
                
                res.json({
                    exists: !!user,
                    user: user ? {
                        uid: user.uid,
                        email: user.email,
                        displayName: user.displayName,
                        role: user.role
                    } : null
                });
            } catch (error) {
                console.error('❌ Error checking user existence:', error);
                res.status(500).json({ error: 'Error checking user existence' });
            }
        });

        // ===============================
        // EXISTING PET ROUTES
        // ===============================

        // Api to get pet list according to category
        app.get('/pets', async (req, res) => {
            const { category } = req.query;
            const limit = parseInt(req.query.limit) || 0;
            const skip = parseInt(req.query.skip) || 0;

            try {
                const filter = {};
                if (category) filter.category = category;

                let cursor = petCollection.find(filter).sort({ date: -1 });

                if (skip > 0) cursor = cursor.skip(skip);
                if (limit > 0) cursor = cursor.limit(limit);

                const pets = await cursor.toArray();
                res.json(pets);
            } catch (error) {
                console.error('❌ Error fetching pets:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // Api to get pet details by id
        app.get('/pets/:id', async (req, res) => {
            const id = req.params.id;
            try {
                const pet = await petCollection.findOne({ _id: new ObjectId(id) });
                if (pet) {
                    res.json(pet);
                } else {
                    res.status(404).json({ error: 'Pet not found' });
                }
            } catch (error) {
                console.error('❌ Error fetching pet:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // Donation API to get donation list
        app.get('/donations', async (req, res) => {
            const limit = parseInt(req.query.limit) || 0;
            const skip = parseInt(req.query.skip) || 0;

            try {
                let cursor = donationCollection.find().sort({ date: -1 });

                if (skip > 0) cursor = cursor.skip(skip);
                if (limit > 0) cursor = cursor.limit(limit);

                const donations = await cursor.toArray();
                res.json(donations);
            } catch (error) {
                console.error('❌ Error fetching donations:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        app.get('/donations/:id', async (req, res) => {
            const id = req.params.id;
            try {
                const donation = await donationCollection.findOne({ _id: new ObjectId(id) });
                if (donation) {
                    // Get recent donations for this campaign
                    const recentDonations = await donationRecordsCollection
                        .find({ donationId: id })
                        .sort({ date: -1 })
                        .limit(10)
                        .toArray();
                    
                    donation.recentDonations = recentDonations;
                    donation.donorsCount = recentDonations.length;
                    
                    res.json(donation);
                } else {
                    res.status(404).json({ error: 'Donation not found' });
                }
            } catch (error) {
                console.error('❌ Error fetching donation:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // API to get recommended donations (exclude current donation)
        app.get('/donations/recommended/:id', async (req, res) => {
            const currentId = req.params.id;
            try {
                const recommendations = await donationCollection
                    .find({ 
                        _id: { $ne: new ObjectId(currentId) },
                        status: 'active'
                    })
                    .sort({ date: -1 })
                    .limit(3)
                    .toArray();
                
                res.json(recommendations);
            } catch (error) {
                console.error('❌ Error fetching recommended donations:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // Stripe payment intent creation
        app.post('/create-payment-intent', async (req, res) => {
            try {
                if (!stripe) {
                    return res.status(500).json({ error: 'Stripe not configured' });
                }

                const { amount, donationId, donorEmail, donorName } = req.body;

                if (!amount || !donationId || !donorEmail) {
                    return res.status(400).json({ error: 'Amount, donation ID, and donor email are required' });
                }

                // Create payment intent
                const paymentIntent = await stripe.paymentIntents.create({
                    amount: amount, // Amount in cents
                    currency: 'usd',
                    metadata: {
                        donationId,
                        donorEmail,
                        donorName: donorName || donorEmail
                    }
                });

                res.json({
                    clientSecret: paymentIntent.client_secret
                });
            } catch (error) {
                console.error('❌ Error creating payment intent:', error);
                res.status(500).json({ error: 'Failed to create payment intent' });
            }
        });

        // Record donation after successful payment
        app.post('/donations/record', async (req, res) => {
            try {
                const { donationId, amount, donorEmail, donorName, paymentIntentId } = req.body;

                if (!donationId || !amount || !donorEmail || !paymentIntentId) {
                    return res.status(400).json({ error: 'Missing required fields' });
                }

                // Record the donation
                const donationRecord = {
                    donationId,
                    amount,
                    donorEmail,
                    donorName: donorName || donorEmail,
                    paymentIntentId,
                    date: new Date()
                };

                await donationRecordsCollection.insertOne(donationRecord);

                // Update the donation campaign's raised amount
                await donationCollection.updateOne(
                    { _id: new ObjectId(donationId) },
                    { $inc: { raised: amount } }
                );

                res.json({ message: 'Donation recorded successfully' });
            } catch (error) {
                console.error('❌ Error recording donation:', error);
                res.status(500).json({ error: 'Failed to record donation' });
            }
        });

        // API to get donations made by a specific user (for dashboard)
        app.get('/user-donations/:email', async (req, res) => {
            const email = req.params.email;
            try {
                const userDonations = await donationRecordsCollection
                    .find({ donorEmail: email })
                    .sort({ date: -1 })
                    .toArray();

                // Get donation details for each record
                const donationsWithDetails = await Promise.all(
                    userDonations.map(async (record) => {
                        const donation = await donationCollection.findOne({ 
                            _id: new ObjectId(record.donationId) 
                        });
                        return {
                            ...record,
                            campaignTitle: donation?.title || 'Unknown Campaign',
                            campaignImage: donation?.image || ''
                        };
                    })
                );

                res.json(donationsWithDetails);
            } catch (error) {
                console.error('❌ Error fetching user donations:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // API to get donations received by campaigns created by a user
        app.get('/campaign-donations/:email', async (req, res) => {
            const email = req.params.email;
            try {
                // Find campaigns created by this user
                const userCampaigns = await donationCollection
                    .find({ creatorEmail: email })
                    .toArray();

                if (userCampaigns.length === 0) {
                    return res.json([]);
                }

                // Get donations for these campaigns
                const campaignIds = userCampaigns.map(campaign => campaign._id.toString());
                const receivedDonations = await donationRecordsCollection
                    .find({ donationId: { $in: campaignIds } })
                    .sort({ date: -1 })
                    .toArray();

                // Add campaign details to each donation
                const donationsWithCampaigns = receivedDonations.map(donation => {
                    const campaign = userCampaigns.find(c => c._id.toString() === donation.donationId);
                    return {
                        ...donation,
                        campaignTitle: campaign?.title || 'Unknown Campaign',
                        campaignImage: campaign?.image || ''
                    };
                });

                res.json(donationsWithCampaigns);
            } catch (error) {
                console.error('❌ Error fetching campaign donations:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        app.post('/donations', async (req, res) => {
            const donationData = req.body;
            if (!donationData || !donationData.name || !donationData.amount) {
                return res.status(400).json({ error: 'Name and amount are required' });
            }
            try {
                const result = await donationCollection.insertOne(donationData);
                res.status(201).json({ message: 'Donation created successfully', id: result.insertedId });
            } catch (error) {
                console.error('❌ Error creating donation:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        app.put('/donations/:id', async (req, res) => {
            const id = req.params.id;
            const updatedData = req.body;

            try {
                const result = await donationCollection.updateOne(
                    { _id: new ObjectId(id) },
                    { $set: updatedData }
                );

                if (result.modifiedCount > 0) {
                    res.json({ message: 'Donation updated successfully' });
                } else {
                    res.status(404).json({ error: 'Donation not found or no changes made' });
                }
            } catch (error) {
                console.error('❌ Error updating donation:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

    } catch (error) {
        console.error('❌ MongoDB connection error:', error);
    }
}

run().catch(console.error);

app.get('/', (req, res) => {
    res.send('Welcome to the PetConnect API!');
});

app.listen(port, () => {
    console.log(`Server is running on port ${port}`);
});