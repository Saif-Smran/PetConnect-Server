const express = require('express');
const cors = require('cors');
const { MongoClient, ObjectId } = require('mongodb');
const jwt = require('jsonwebtoken');
const admin = require('firebase-admin');
require('dotenv').config();

// Initialize Firebase Admin SDK
try {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
    console.log('🔥 Firebase Admin SDK initializing with project:', serviceAccount.project_id);

    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount)
    });

    console.log('✅ Firebase Admin SDK initialized successfully');
} catch (error) {
    console.error('❌ Error initializing Firebase Admin SDK:', error);
    process.exit(1);
}

// Initialize Stripe with proper error handling
let stripe;
if (process.env.STRIPE_SECRET_KEY) {
    stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
} else {
    console.warn('⚠️ STRIPE_SECRET_KEY not found. Stripe functionality will be disabled.');
}


const app = express();
const port = process.env.PORT || 3000;

app.use(cors({
  origin: ['https://pet-connect-6d036.web.app', 'http://localhost:5173'],
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  credentials: true
}));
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
        // await client.connect();
        // console.log('✅ Connected to MongoDB');

        const db = client.db('PetConnect');
        const petCollection = db.collection('petList');
        const donationCollection = db.collection('donationList');
        const donationRecordsCollection = db.collection('donationRecords');
        const usersCollection = db.collection('users');
        const adoptionRequestsCollection = db.collection('adoptionRequests');

        // Firebase Authentication Middleware (moved inside run function)
        const authenticateToken = async (req, res, next) => {
            // console.log('🔍 Authenticating request to:', req.method, req.path);
            
            const authHeader = req.headers['authorization'];
            const token = authHeader && authHeader.split(' ')[1];

            // console.log('🔍 Auth attempt:', {
            //     hasAuthHeader: !!authHeader,
            //     tokenLength: token ? token.length : 0,
            //     tokenPreview: token ? token.substring(0, 20) + '...' : 'none',
            //     userAgent: req.headers['user-agent']
            // });

            if (!token) {
                console.log('❌ No token provided');
                return res.status(401).json({ error: 'Access token required' });
            }

            try {
                // Verify Firebase ID token
                // console.log('🔐 Verifying Firebase token...');
                const decodedToken = await admin.auth().verifyIdToken(token);
                // console.log('✅ Token verified successfully:', {
                //     uid: decodedToken.uid,
                //     email: decodedToken.email,
                //     name: decodedToken.name,
                //     aud: decodedToken.aud,
                //     iss: decodedToken.iss,
                //     auth_time: decodedToken.auth_time,
                //     exp: decodedToken.exp
                // });

                // Get user from database to include role information
                const user = await usersCollection.findOne({ uid: decodedToken.uid });
                // console.log('👤 User from database:', user ? {
                //     uid: user.uid,
                //     email: user.email,
                //     role: user.role,
                //     displayName: user.displayName
                // } : 'not found');

                req.user = {
                    uid: decodedToken.uid,
                    email: decodedToken.email,
                    displayName: user?.displayName || decodedToken.name || decodedToken.email,
                    role: user?.role || 'user'
                };

                // console.log('✅ Request user set:', req.user);
                next();
            } catch (error) {
                console.error('❌ Error verifying Firebase token:', error.message);
                console.error('❌ Full error:', error);
                
                // Check if it's a token expiration error
                if (error.code === 'auth/id-token-expired') {
                    console.log('🕐 Token expired');
                    return res.status(401).json({ error: 'Token expired', code: 'TOKEN_EXPIRED' });
                }
                
                return res.status(403).json({ error: 'Invalid or expired token' });
            }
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

        // Save user to database (no JWT needed - Firebase handles auth)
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
                    // console.log(`✅ New user created: ${email}`);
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

                res.json({
                    success: true,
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
                        banned: 1,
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

        // Ban user (Admin only)
        app.patch('/auth/users/:uid/ban', authenticateToken, requireAdmin, async (req, res) => {
            try {
                const { uid } = req.params;

                // Prevent banning yourself
                if (uid === req.user.uid) {
                    return res.status(400).json({ error: 'Cannot ban yourself' });
                }

                const result = await usersCollection.updateOne(
                    { uid },
                    {
                        $set: {
                            banned: true,
                            updatedAt: new Date()
                        }
                    }
                );

                if (result.matchedCount === 0) {
                    return res.status(404).json({ error: 'User not found' });
                }

                res.json({ success: true, message: 'User banned successfully' });
            } catch (error) {
                console.error('❌ Error banning user:', error);
                res.status(500).json({ error: 'Error banning user' });
            }
        });

        // Unban user (Admin only)
        app.patch('/auth/users/:uid/unban', authenticateToken, requireAdmin, async (req, res) => {
            try {
                const { uid } = req.params;

                const result = await usersCollection.updateOne(
                    { uid },
                    {
                        $set: {
                            banned: false,
                            updatedAt: new Date()
                        }
                    }
                );

                if (result.matchedCount === 0) {
                    return res.status(404).json({ error: 'User not found' });
                }

                res.json({ success: true, message: 'User unbanned successfully' });
            } catch (error) {
                console.error('❌ Error unbanning user:', error);
                res.status(500).json({ error: 'Error unbanning user' });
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
        // DONATION CAMPAIGN ROUTES
        // ===============================

        // Create donation campaign (Protected)
        app.post('/donation-campaigns', authenticateToken, async (req, res) => {
            try {
                const {
                    petName,
                    petImage,
                    maxDonationAmount,
                    lastDate,
                    shortDescription,
                    longDescription
                } = req.body;

                // console.log('📝 Creating donation campaign:', { petName, maxDonationAmount, lastDate });

                // Validate required fields
                if (!petName || !petImage || !maxDonationAmount || !lastDate || !shortDescription || !longDescription) {
                    return res.status(400).json({ error: 'All fields are required.' });
                }

                // Get user info from JWT
                const createdBy = req.user.uid;
                const createdByEmail = req.user.email;
                const createdByName = req.user.displayName || req.user.email;

                const newCampaign = {
                    petName,
                    petImage,
                    maxDonationAmount: parseFloat(maxDonationAmount),
                    lastDate: new Date(lastDate),
                    shortDescription,
                    longDescription,
                    createdBy,
                    createdByEmail,
                    createdByName,
                    createdAt: new Date(),
                    raisedAmount: 0,
                    status: 'active', // active, paused, completed, expired
                    donationsCount: 0
                };

                const result = await donationCollection.insertOne(newCampaign);
                if (result.insertedId) {
                    res.status(201).json({ 
                        message: 'Donation campaign created successfully', 
                        campaign: { ...newCampaign, _id: result.insertedId } 
                    });
                } else {
                    res.status(500).json({ error: 'Failed to create donation campaign' });
                }
            } catch (error) {
                console.error('❌ Error creating donation campaign:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // Get donation campaigns by user (Protected)
        app.get('/donation-campaigns/my-campaigns', authenticateToken, async (req, res) => {
            try {
                const campaigns = await donationCollection
                    .find({ createdByEmail: req.user.email })
                    .sort({ createdAt: -1 })
                    .toArray();

                // console.log(`✅ Found ${campaigns.length} campaigns for user: ${req.user.email}`);
                res.json(campaigns);
            } catch (error) {
                console.error('❌ Error fetching user campaigns:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // Get single donation campaign by ID
        app.get('/donation-campaigns/:id', async (req, res) => {
            try {
                const { id } = req.params;
                if (!ObjectId.isValid(id)) {
                    return res.status(400).json({ error: 'Invalid campaign ID' });
                }

                const campaign = await donationCollection.findOne({ _id: new ObjectId(id) });
                if (!campaign) {
                    return res.status(404).json({ error: 'Campaign not found' });
                }

                // Get donation records for this campaign
                const donations = await donationRecordsCollection
                    .find({ donationId: id })
                    .sort({ date: -1 })
                    .toArray();

                res.json({
                    ...campaign,
                    donations,
                    donationsCount: donations.length
                });
            } catch (error) {
                console.error('❌ Error fetching campaign:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // Update donation campaign (Protected)
        app.put('/donation-campaigns/:id', authenticateToken, async (req, res) => {
            try {
                const { id } = req.params;
                const updates = req.body;

                if (!ObjectId.isValid(id)) {
                    return res.status(400).json({ error: 'Invalid campaign ID' });
                }

                // Remove fields that shouldn't be updated
                delete updates._id;
                delete updates.createdBy;
                delete updates.createdByEmail;
                delete updates.createdAt;
                delete updates.raisedAmount;
                delete updates.donationsCount;

                // Add updated timestamp
                updates.updatedAt = new Date();

                const result = await donationCollection.updateOne(
                    { _id: new ObjectId(id), createdByEmail: req.user.email },
                    { $set: updates }
                );

                if (result.matchedCount === 0) {
                    return res.status(404).json({ error: 'Campaign not found or not authorized' });
                }

                if (result.modifiedCount > 0) {
                    res.json({ message: 'Campaign updated successfully' });
                } else {
                    res.json({ message: 'No changes made' });
                }
            } catch (error) {
                console.error('❌ Error updating campaign:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // Pause/Resume donation campaign (Protected)
        app.patch('/donation-campaigns/:id/toggle-status', authenticateToken, async (req, res) => {
            try {
                const { id } = req.params;
                
                if (!ObjectId.isValid(id)) {
                    return res.status(400).json({ error: 'Invalid campaign ID' });
                }

                // Find the campaign first
                const campaign = await donationCollection.findOne({ 
                    _id: new ObjectId(id), 
                    createdByEmail: req.user.email 
                });

                if (!campaign) {
                    return res.status(404).json({ error: 'Campaign not found or not authorized' });
                }

                // Toggle status between active and paused
                const newStatus = campaign.status === 'active' ? 'paused' : 'active';
                
                const result = await donationCollection.updateOne(
                    { _id: new ObjectId(id), createdByEmail: req.user.email },
                    { 
                        $set: { 
                            status: newStatus,
                            updatedAt: new Date()
                        } 
                    }
                );

                if (result.modifiedCount > 0) {
                    res.json({ 
                        message: `Campaign ${newStatus === 'active' ? 'resumed' : 'paused'} successfully`,
                        status: newStatus
                    });
                } else {
                    res.status(500).json({ error: 'Failed to update campaign status' });
                }
            } catch (error) {
                console.error('❌ Error toggling campaign status:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // Get donations for a specific campaign (Protected)
        app.get('/donation-campaigns/:id/donations', authenticateToken, async (req, res) => {
            try {
                const { id } = req.params;
                
                if (!ObjectId.isValid(id)) {
                    return res.status(400).json({ error: 'Invalid campaign ID' });
                }

                // Verify user owns this campaign
                const campaign = await donationCollection.findOne({ 
                    _id: new ObjectId(id), 
                    createdByEmail: req.user.email 
                });

                if (!campaign) {
                    return res.status(404).json({ error: 'Campaign not found or not authorized' });
                }

                // Get donations for this campaign
                const donations = await donationRecordsCollection
                    .find({ donationId: id })
                    .sort({ date: -1 })
                    .toArray();

                res.json(donations);
            } catch (error) {
                console.error('❌ Error fetching campaign donations:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // ===============================
        // ADMIN DONATION MANAGEMENT
        // ===============================

        // Admin: Pause donation campaign
        app.put('/admin/donations/:id/pause', authenticateToken, requireAdmin, async (req, res) => {
            try {
                const { id } = req.params;
                
                if (!ObjectId.isValid(id)) {
                    return res.status(400).json({ error: 'Invalid campaign ID' });
                }

                const result = await donationCollection.updateOne(
                    { _id: new ObjectId(id) },
                    { 
                        $set: { 
                            status: 'paused',
                            updatedAt: new Date()
                        } 
                    }
                );

                if (result.modifiedCount > 0) {
                    res.json({ message: 'Campaign paused successfully', status: 'paused' });
                } else {
                    res.status(404).json({ error: 'Campaign not found' });
                }
            } catch (error) {
                console.error('❌ Error pausing campaign:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // Admin: Resume donation campaign
        app.put('/admin/donations/:id/resume', authenticateToken, requireAdmin, async (req, res) => {
            try {
                const { id } = req.params;
                
                if (!ObjectId.isValid(id)) {
                    return res.status(400).json({ error: 'Invalid campaign ID' });
                }

                const result = await donationCollection.updateOne(
                    { _id: new ObjectId(id) },
                    { 
                        $set: { 
                            status: 'active',
                            updatedAt: new Date()
                        } 
                    }
                );

                if (result.modifiedCount > 0) {
                    res.json({ message: 'Campaign resumed successfully', status: 'active' });
                } else {
                    res.status(404).json({ error: 'Campaign not found' });
                }
            } catch (error) {
                console.error('❌ Error resuming campaign:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // Admin: Delete donation campaign
        app.delete('/admin/donations/:id', authenticateToken, requireAdmin, async (req, res) => {
            try {
                const { id } = req.params;
                
                if (!ObjectId.isValid(id)) {
                    return res.status(400).json({ error: 'Invalid campaign ID' });
                }

                const result = await donationCollection.deleteOne({ _id: new ObjectId(id) });

                if (result.deletedCount > 0) {
                    res.json({ message: 'Campaign deleted successfully' });
                } else {
                    res.status(404).json({ error: 'Campaign not found' });
                }
            } catch (error) {
                console.error('❌ Error deleting campaign:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // ===============================
        // MY DONATIONS & ADOPTION REQUESTS
        // ===============================

        // Get user's donations (Protected)
        app.get('/my-donations', authenticateToken, async (req, res) => {
            try {
                const userEmail = req.user.email;
                // console.log(`📊 Fetching donations for user: ${userEmail}`);

                // Get donations made by this user
                const userDonations = await donationRecordsCollection
                    .find({ donorEmail: userEmail })
                    .sort({ date: -1 })
                    .toArray();

                // console.log(`✅ Found ${userDonations.length} donations for user: ${userEmail}`);

                // Get campaign details for each donation
                const donationsWithCampaigns = await Promise.all(
                    userDonations.map(async (donation) => {
                        const campaign = await donationCollection.findOne({
                            _id: new ObjectId(donation.donationId)
                        });
                        
                        return {
                            ...donation,
                            campaign: campaign ? {
                                _id: campaign._id,
                                title: campaign.title || campaign.petName,
                                image: campaign.image || campaign.petImage,
                                target: campaign.target || campaign.maxDonationAmount,
                                raised: campaign.raised || campaign.raisedAmount,
                                status: campaign.status,
                                organizer: campaign.organizer || campaign.createdByName,
                                creatorEmail: campaign.creatorEmail || campaign.createdByEmail,
                                location: campaign.location,
                                category: campaign.category,
                                description: campaign.description,
                                donorsCount: campaign.donorsCount || campaign.donationsCount || 0
                            } : null
                        };
                    })
                );

                // Filter out donations where campaign doesn't exist
                const validDonations = donationsWithCampaigns.filter(donation => donation.campaign);

                res.json(validDonations);
            } catch (error) {
                console.error('❌ Error fetching user donations:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // Get admin dashboard statistics (Admin only)
        app.get('/admin/stats', authenticateToken, requireAdmin, async (req, res) => {
            try {
                // console.log('📊 Fetching admin dashboard stats...');

                // Get total users count
                const totalUsers = await usersCollection.countDocuments();

                // Get total pets count
                const totalPets = await petCollection.countDocuments();

                // Get total donation campaigns count
                const totalDonations = await donationCollection.countDocuments();

                // Get total raised amount across all campaigns
                const allCampaigns = await donationCollection.find().toArray();
                const totalRaised = allCampaigns.reduce((sum, campaign) => 
                    sum + (campaign.raisedAmount || 0), 0);

                // Get recent users (last 5)
                const recentUsers = await usersCollection
                    .find({}, { 
                        projection: { 
                            displayName: 1, 
                            email: 1, 
                            photoURL: 1, 
                            createdAt: 1, 
                            role: 1 
                        } 
                    })
                    .sort({ createdAt: -1 })
                    .limit(5)
                    .toArray();

                // Get recent pets (last 5)
                const recentPets = await petCollection
                    .find({}, { 
                        projection: { 
                            name: 1, 
                            breed: 1, 
                            image: 1, 
                            createdAt: 1, 
                            adopted: 1,
                            addedByEmail: 1
                        } 
                    })
                    .sort({ createdAt: -1 })
                    .limit(5)
                    .toArray();

                // Get recent donation campaigns (last 5)
                const recentDonations = await donationCollection
                    .find({}, { 
                        projection: { 
                            petName: 1, 
                            petImage: 1, 
                            maxDonationAmount: 1, 
                            raisedAmount: 1, 
                            createdAt: 1, 
                            status: 1,
                            creatorName: 1,
                            creatorEmail: 1
                        } 
                    })
                    .sort({ createdAt: -1 })
                    .limit(5)
                    .toArray();

                const stats = {
                    totalUsers,
                    totalPets,
                    totalDonations,
                    totalRaised,
                    recentUsers,
                    recentPets,
                    recentDonations
                };

                // console.log('✅ Admin dashboard stats:', stats);
                res.json(stats);
            } catch (error) {
                console.error('❌ Error fetching admin dashboard stats:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // Get user dashboard statistics (Protected)
        app.get('/user-stats', authenticateToken, async (req, res) => {
            try {
                const userEmail = req.user.email;
                // console.log(`📊 Fetching dashboard stats for user: ${userEmail}`);

                // Get user's pets count
                const myPetsCount = await petCollection.countDocuments({ 
                    createdByEmail: userEmail 
                });

                // Get user's donation campaigns count
                const myCampaignsCount = await donationCollection.countDocuments({ 
                    creatorEmail: userEmail 
                });

                // Get user's total donations made
                const userDonations = await donationRecordsCollection
                    .find({ donorEmail: userEmail })
                    .toArray();

                const totalDonated = userDonations.reduce((sum, donation) => sum + (donation.amount || 0), 0);

                // Get adoption requests for user's pets (with fallback for missing collection)
                let adoptionRequests = [];
                let pendingAdoptionRequests = 0;
                let recentAdoptionRequests = 0;

                try {
                    adoptionRequests = await adoptionRequestsCollection
                        .find({ petOwnerEmail: userEmail })
                        .toArray();
                    
                    pendingAdoptionRequests = adoptionRequests.filter(request => request.status === 'pending').length;
                    
                    const recentAdoptionRequestsArray = await adoptionRequestsCollection
                        .find({ petOwnerEmail: userEmail })
                        .sort({ requestDate: -1 })
                        .limit(5)
                        .toArray();
                    
                    recentAdoptionRequests = recentAdoptionRequestsArray.length;
                } catch (adoptionError) {
                    console.log('ℹ️ Adoption requests collection not found or error:', adoptionError.message);
                }

                // Get active campaigns created by user
                const activeCampaigns = await donationCollection.countDocuments({
                    creatorEmail: userEmail,
                    status: 'active'
                });

                // Get recent donations (last 5)
                const recentDonations = await donationRecordsCollection
                    .find({ donorEmail: userEmail })
                    .sort({ date: -1 })
                    .limit(5)
                    .toArray();

                const stats = {
                    myPetsCount,
                    myCampaignsCount,
                    totalDonated,
                    pendingAdoptionRequests,
                    activeCampaigns,
                    recentDonations: recentDonations.length,
                    recentAdoptionRequests
                };

                console.log(`✅ Dashboard stats for ${userEmail}:`, stats);
                res.json(stats);
            } catch (error) {
                console.error('❌ Error fetching user dashboard stats:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // Refund donation (Protected)
        app.delete('/my-donations/:donationId/refund', authenticateToken, async (req, res) => {
            try {
                const { donationId } = req.params;
                const userEmail = req.user.email;

                console.log(`🔄 Processing refund for donation: ${donationId} by user: ${userEmail}`);

                // Find the donation record
                const donation = await donationRecordsCollection.findOne({
                    _id: new ObjectId(donationId),
                    donorEmail: userEmail
                });

                if (!donation) {
                    return res.status(404).json({ error: 'Donation not found or not authorized' });
                }

                // Find the campaign
                const campaign = await donationCollection.findOne({
                    _id: new ObjectId(donation.donationId)
                });

                if (!campaign) {
                    return res.status(404).json({ error: 'Campaign not found' });
                }

                // Check if campaign is still active (you can only refund from active campaigns)
                if (campaign.status !== 'active') {
                    return res.status(400).json({ error: 'Cannot refund from inactive campaigns' });
                }

                // Remove the donation record
                await donationRecordsCollection.deleteOne({
                    _id: new ObjectId(donationId),
                    donorEmail: userEmail
                });

                // Update the campaign's raised amount and donation count
                await donationCollection.updateOne(
                    { _id: new ObjectId(donation.donationId) },
                    { 
                        $inc: { 
                            raisedAmount: -parseFloat(donation.amount),
                            donationsCount: -1
                        }
                    }
                );

                // If campaign was completed and now falls below the goal, change status back to active
                const updatedCampaign = await donationCollection.findOne({ _id: new ObjectId(donation.donationId) });
                if (updatedCampaign.status === 'completed' && updatedCampaign.raisedAmount < updatedCampaign.maxDonationAmount) {
                    await donationCollection.updateOne(
                        { _id: new ObjectId(donation.donationId) },
                        { $set: { status: 'active' } }
                    );
                }

                // console.log(`✅ Refund processed successfully for donation: ${donationId}`);
                res.json({ message: 'Donation refunded successfully' });
            } catch (error) {
                console.error('❌ Error processing refund:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // Create adoption request (Protected)
        app.post('/adoption-requests', authenticateToken, async (req, res) => {
            try {
                const { petId, requesterName, requesterEmail, requesterPhone, requesterLocation } = req.body;
                
                // Validate required fields
                if (!petId || !requesterName || !requesterEmail || !requesterPhone || !requesterLocation) {
                    return res.status(400).json({ error: 'All fields are required' });
                }

                // Check if pet exists
                const pet = await petCollection.findOne({ _id: new ObjectId(petId) });
                if (!pet) {
                    return res.status(404).json({ error: 'Pet not found' });
                }

                // Check if pet is already adopted
                if (pet.adopted) {
                    return res.status(400).json({ error: 'Pet is already adopted' });
                }

                // Check if user already has a pending request for this pet
                const existingRequest = await db.collection('adoptionRequests').findOne({
                    petId: petId,
                    requesterEmail: requesterEmail,
                    status: 'pending'
                });

                if (existingRequest) {
                    return res.status(400).json({ error: 'You already have a pending adoption request for this pet' });
                }

                // Create adoption request
                const adoptionRequest = {
                    petId: petId,
                    petName: pet.petName,
                    petImage: pet.petImage,
                    petOwnerEmail: pet.addedByEmail,
                    petOwnerName: pet.addedByName,
                    requesterEmail: requesterEmail,
                    requesterName: requesterName,
                    requesterPhone: requesterPhone,
                    requesterLocation: requesterLocation,
                    status: 'pending', // pending, accepted, rejected
                    requestDate: new Date(),
                    updatedAt: new Date()
                };

                const result = await db.collection('adoptionRequests').insertOne(adoptionRequest);
                
                if (result.insertedId) {
                    // console.log(`✅ Adoption request created for pet: ${pet.petName} by: ${requesterName}`);
                    res.status(201).json({ 
                        message: 'Adoption request submitted successfully',
                        request: { ...adoptionRequest, _id: result.insertedId }
                    });
                } else {
                    res.status(500).json({ error: 'Failed to create adoption request' });
                }
            } catch (error) {
                console.error('❌ Error creating adoption request:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // Get adoption requests for pets owned by user (Protected)
        app.get('/adoption-requests', authenticateToken, async (req, res) => {
            try {
                const userEmail = req.user.email;
                // console.log(`📊 Fetching adoption requests for pets owned by: ${userEmail}`);

                // Get adoption requests for pets owned by this user
                const adoptionRequests = await db.collection('adoptionRequests')
                    .find({ petOwnerEmail: userEmail })
                    .sort({ requestDate: -1 })
                    .toArray();

                // console.log(`✅ Found ${adoptionRequests.length} adoption requests for user: ${userEmail}`);
                res.json(adoptionRequests);
            } catch (error) {
                console.error('❌ Error fetching adoption requests:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // Update adoption request status (Protected)
        app.patch('/adoption-requests/:requestId', authenticateToken, async (req, res) => {
            try {
                const { requestId } = req.params;
                const { action } = req.body; // 'accept' or 'reject'
                const userEmail = req.user.email;

                if (!action || !['accept', 'reject'].includes(action)) {
                    return res.status(400).json({ error: 'Invalid action. Must be "accept" or "reject"' });
                }

                // console.log(`🔄 Processing adoption request ${action} for request: ${requestId} by user: ${userEmail}`);

                // Find the adoption request
                const adoptionRequest = await db.collection('adoptionRequests').findOne({
                    _id: new ObjectId(requestId),
                    petOwnerEmail: userEmail
                });

                if (!adoptionRequest) {
                    return res.status(404).json({ error: 'Adoption request not found or not authorized' });
                }

                // Check if request is still pending
                if (adoptionRequest.status !== 'pending') {
                    return res.status(400).json({ error: 'Adoption request has already been processed' });
                }

                const newStatus = action === 'accept' ? 'accepted' : 'rejected';

                // Update the adoption request
                await db.collection('adoptionRequests').updateOne(
                    { _id: new ObjectId(requestId) },
                    { 
                        $set: { 
                            status: newStatus,
                            updatedAt: new Date()
                        }
                    }
                );

                // If accepted, mark the pet as adopted and reject all other pending requests
                if (action === 'accept') {
                    // Update pet as adopted
                    await petCollection.updateOne(
                        { _id: new ObjectId(adoptionRequest.petId) },
                        { 
                            $set: { 
                                adopted: true,
                                adoptedBy: adoptionRequest.requesterEmail,
                                adoptedByName: adoptionRequest.requesterName,
                                adoptedDate: new Date()
                            }
                        }
                    );

                    // Reject all other pending requests for this pet
                    await db.collection('adoptionRequests').updateMany(
                        { 
                            petId: adoptionRequest.petId,
                            status: 'pending',
                            _id: { $ne: new ObjectId(requestId) }
                        },
                        { 
                            $set: { 
                                status: 'rejected',
                                updatedAt: new Date(),
                                rejectionReason: 'Pet was adopted by another applicant'
                            }
                        }
                    );
                }

                // console.log(`✅ Adoption request ${action}ed successfully for request: ${requestId}`);
                res.json({ 
                    message: `Adoption request ${action}ed successfully`,
                    status: newStatus
                });
            } catch (error) {
                console.error('❌ Error updating adoption request:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // ===============================
        // EXISTING PET ROUTES
        // ===============================

        // Add new pet (Protected)
        app.post('/pets', authenticateToken, async (req, res) => {
            try {
                const {
                    petName,
                    petAge,
                    petCategory,
                    petLocation,
                    shortDescription,
                    longDescription,
                    petImage
                } = req.body;
                // console.log(`Received pet data: ${JSON.stringify(req.body)}`);

                // Validate required fields
                if (!petName || !petAge || !petCategory || !petLocation || !shortDescription || !longDescription || !petImage) {
                    return res.status(400).json({ error: 'All fields are required.' });
                }

                // Get user info from JWT
                const addedBy = req.user.uid;
                const addedByEmail = req.user.email;
                const addedByName = req.user.displayName || req.user.email;

                const newPet = {
                    petName,
                    petAge: parseInt(petAge),
                    petCategory,
                    petLocation,
                    shortDescription,
                    longDescription,
                    petImage,
                    addedBy,
                    addedByEmail,
                    addedByName,
                    dateAdded: new Date(),
                    adopted: false
                };

                const result = await petCollection.insertOne(newPet);
                if (result.insertedId) {
                    res.status(201).json({ message: 'Pet added successfully', pet: { ...newPet, _id: result.insertedId } });
                } else {
                    res.status(500).json({ error: 'Failed to add pet' });
                }
            } catch (error) {
                console.error('❌ Error adding pet:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // Api to get pet list according to category
        app.get('/pets', async (req, res) => {
            const { category } = req.query;
            const limit = parseInt(req.query.limit) || 0;
            const skip = parseInt(req.query.skip) || 0;

            try {
                const filter = {};
                if (category) {
                    // Support both old and new field names for backward compatibility
                    filter.$or = [
                        { petCategory: new RegExp(`^${category}$`, 'i') }, // New field name
                        { category: new RegExp(`^${category}$`, 'i') }     // Old field name
                    ];
                }

                // console.log('🔍 Pets filter:', JSON.stringify(filter, null, 2));

                let cursor = petCollection.find(filter).sort({ dateAdded: -1 });

                if (skip > 0) cursor = cursor.skip(skip);
                if (limit > 0) cursor = cursor.limit(limit);

                const pets = await cursor.toArray();
                // console.log(`📊 Found ${pets.length} pets with filter:`, JSON.stringify(filter, null, 2));
                
                // Transform old pets to new format for consistency
                const transformedPets = pets.map(pet => ({
                    ...pet,
                    // Ensure all pets have the new field names
                    petName: pet.petName || pet.name,
                    petImage: pet.petImage || pet.image,
                    petCategory: pet.petCategory || pet.category,
                    petLocation: pet.petLocation || pet.location,
                    petAge: pet.petAge || pet.age,
                    shortDescription: pet.shortDescription || pet.descriptionShort || pet.description,
                    longDescription: pet.longDescription || pet.descriptionLong || pet.description
                }));
                
                res.json(transformedPets);
            } catch (error) {
                console.error('❌ Error fetching pets:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // API to get pet list by email (Protected) - MOVED BEFORE /pets/:id
        app.get('/pets/my-pets', authenticateToken, async (req, res) => {
            // console.log('🔍 /pets/my-pets endpoint hit');
            // console.log('🔍 Request headers:', req.headers);
            // console.log('🔍 Authenticated user:', req.user);
            // console.log('🔍 Fetching pets for user:', req.user.email);
            
            const email = req.user.email;
            try {
                const pets = await petCollection.find({ addedByEmail: email }).toArray();
                // console.log('✅ Found pets:', pets.length);
                // console.log('✅ Pet data:', pets.map(p => ({ id: p._id, name: p.petName || p.name, email: p.addedByEmail })));
                
                // Transform old pets to new format for consistency
                const transformedPets = pets.map(pet => ({
                    ...pet,
                    // Ensure all pets have the new field names
                    petName: pet.petName || pet.name,
                    petImage: pet.petImage || pet.image,
                    petCategory: pet.petCategory || pet.category,
                    petLocation: pet.petLocation || pet.location,
                    petAge: pet.petAge || pet.age,
                    shortDescription: pet.shortDescription || pet.descriptionShort || pet.description,
                    longDescription: pet.longDescription || pet.descriptionLong || pet.description
                }));
                
                res.json(transformedPets);
            } catch (error) {
                console.error('❌ Error fetching pets by email:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // API to get pet details by id
        app.get('/pets/:id', async (req, res) => {
            const id = req.params.id;
            if (!ObjectId.isValid(id)) {
                return res.status(400).json({ error: 'Invalid pet ID' });
            }
            try {
                const pet = await petCollection.findOne({ _id: new ObjectId(id) });
                if (pet) {
                    // Transform old pet data to new format for consistency
                    const transformedPet = {
                        ...pet,
                        // Ensure all pets have the new field names
                        petName: pet.petName || pet.name,
                        petImage: pet.petImage || pet.image,
                        petCategory: pet.petCategory || pet.category,
                        petLocation: pet.petLocation || pet.location,
                        petAge: pet.petAge || pet.age,
                        shortDescription: pet.shortDescription || pet.descriptionShort || pet.description,
                        longDescription: pet.longDescription || pet.descriptionLong || pet.description
                    };
                    res.json(transformedPet);
                } else {
                    res.status(404).json({ error: 'Pet not found' });
                }
            } catch (error) {
                console.error('❌ Error fetching pet:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // API to update pet details (Protected)
        app.put('/pets/:id', authenticateToken, async (req, res) => {
            const id = req.params.id;
            const updates = req.body;

            try {
                const result = await petCollection.updateOne({ _id: new ObjectId(id), addedByEmail: req.user.email }, { $set: updates });
                if (result.modifiedCount > 0) {
                    res.json({ message: 'Pet updated successfully' });
                } else {
                    res.status(404).json({ error: 'Pet not found or not authorized' });
                }
            } catch (error) {
                console.error('❌ Error updating pet:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // API to delete pet (Protected)
        app.delete('/pets/:id', authenticateToken, async (req, res) => {
            const id = req.params.id;

            try {
                const result = await petCollection.deleteOne({ _id: new ObjectId(id), addedByEmail: req.user.email });
                if (result.deletedCount > 0) {
                    res.json({ message: 'Pet deleted successfully' });
                } else {
                    res.status(404).json({ error: 'Pet not found or not authorized' });
                }
            } catch (error) {
                console.error('❌ Error deleting pet:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // Admin API to update any pet (Admin only)
        app.put('/admin/pets/:id', authenticateToken, requireAdmin, async (req, res) => {
            const id = req.params.id;
            const updates = req.body;

            try {
                const result = await petCollection.updateOne({ _id: new ObjectId(id) }, { $set: updates });
                if (result.modifiedCount > 0) {
                    res.json({ message: 'Pet updated successfully' });
                } else {
                    res.status(404).json({ error: 'Pet not found' });
                }
            } catch (error) {
                console.error('❌ Error updating pet:', error);
                res.status(500).json({ error: 'Internal server error' });
            }
        });

        // Admin API to delete any pet (Admin only)
        app.delete('/admin/pets/:id', authenticateToken, requireAdmin, async (req, res) => {
            const id = req.params.id;

            try {
                const result = await petCollection.deleteOne({ _id: new ObjectId(id) });
                if (result.deletedCount > 0) {
                    res.json({ message: 'Pet deleted successfully' });
                } else {
                    res.status(404).json({ error: 'Pet not found' });
                }
            } catch (error) {
                console.error('❌ Error deleting pet:', error);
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
                
                // Transform old donations to new format for consistency
                const transformedDonations = donations.map(donation => ({
                    ...donation,
                    // Ensure all donations have the new field names
                    petName: donation.petName || donation.name,
                    petImage: donation.petImage || donation.image,
                    maxDonationAmount: donation.maxDonationAmount || donation.target || donation.maxDonation,
                    raisedAmount: donation.raisedAmount || donation.raised || donation.donatedAmount || 0,
                    lastDate: donation.lastDate || donation.deadline || donation.date,
                    shortDescription: donation.shortDescription || donation.description,
                    longDescription: donation.longDescription || donation.description,
                    status: donation.status || 'active',
                    donationsCount: donation.donationsCount || 0,
                    donorsCount: donation.donationsCount || 0, // Frontend expects this
                    createdAt: donation.createdAt || donation.date,
                    // Add frontend-expected field names (prioritize the most recent/accurate data)
                    title: donation.title || donation.petName || donation.name,
                    image: donation.image || donation.petImage,
                    target: donation.target || donation.maxDonationAmount || donation.maxDonation,
                    raised: donation.raisedAmount || donation.raised || donation.donatedAmount || 0,
                    maxDonation: donation.maxDonationAmount || donation.target || donation.maxDonation,
                    donatedAmount: donation.raisedAmount || donation.raised || donation.donatedAmount || 0,
                    deadline: donation.deadline || donation.lastDate || donation.date,
                    description: donation.shortDescription || donation.description
                }));
                
                res.json(transformedDonations);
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

                    // Transform old donation to new format for consistency
                    const transformedDonation = {
                        ...donation,
                        // Ensure all donations have the new field names
                        petName: donation.petName || donation.name,
                        petImage: donation.petImage || donation.image,
                        maxDonationAmount: donation.maxDonationAmount || donation.target || donation.maxDonation,
                        raisedAmount: donation.raisedAmount || donation.raised || donation.donatedAmount || 0,
                        lastDate: donation.lastDate || donation.deadline || donation.date,
                        shortDescription: donation.shortDescription || donation.description,
                        longDescription: donation.longDescription || donation.description,
                        status: donation.status || 'active',
                        donationsCount: donation.donationsCount || recentDonations.length,
                        donorsCount: donation.donationsCount || recentDonations.length, // Frontend expects this
                        createdAt: donation.createdAt || donation.date,
                        recentDonations: recentDonations,
                        // Add frontend-expected field names (prioritize the most recent/accurate data)
                        title: donation.title || donation.petName || donation.name,
                        image: donation.image || donation.petImage,
                        target: donation.target || donation.maxDonationAmount || donation.maxDonation,
                        raised: donation.raisedAmount || donation.raised || donation.donatedAmount || 0,
                        maxDonation: donation.maxDonationAmount || donation.target || donation.maxDonation,
                        donatedAmount: donation.raisedAmount || donation.raised || donation.donatedAmount || 0,
                        deadline: donation.deadline || donation.lastDate || donation.date,
                        description: donation.shortDescription || donation.description
                    };

                    res.json(transformedDonation);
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

                // Transform the recommendations to include frontend-expected field names
                const transformedRecommendations = recommendations.map(donation => ({
                    ...donation,
                    // Ensure all donations have the new field names
                    petName: donation.petName || donation.name,
                    petImage: donation.petImage || donation.image,
                    maxDonationAmount: donation.maxDonationAmount || donation.target || donation.maxDonation,
                    raisedAmount: donation.raisedAmount || donation.raised || donation.donatedAmount || 0,
                    lastDate: donation.lastDate || donation.deadline || donation.date,
                    shortDescription: donation.shortDescription || donation.description,
                    longDescription: donation.longDescription || donation.description,
                    status: donation.status || 'active',
                    donationsCount: donation.donationsCount || 0,
                    donorsCount: donation.donationsCount || 0, // Frontend expects this
                    createdAt: donation.createdAt || donation.date,
                    // Add frontend-expected field names (prioritize the most recent/accurate data)
                    title: donation.title || donation.petName || donation.name,
                    image: donation.image || donation.petImage,
                    target: donation.target || donation.maxDonationAmount || donation.maxDonation,
                    raised: donation.raisedAmount || donation.raised || donation.donatedAmount || 0,
                    maxDonation: donation.maxDonationAmount || donation.target || donation.maxDonation,
                    donatedAmount: donation.raisedAmount || donation.raised || donation.donatedAmount || 0,
                    deadline: donation.deadline || donation.lastDate || donation.date,
                    description: donation.shortDescription || donation.description
                }));

                res.json(transformedRecommendations);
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

                // Check if campaign exists and is active
                const campaign = await donationCollection.findOne({ _id: new ObjectId(donationId) });
                if (!campaign) {
                    return res.status(404).json({ error: 'Campaign not found' });
                }

                if (campaign.status !== 'active') {
                    return res.status(400).json({ error: 'Campaign is not active' });
                }

                // Check if campaign has expired
                if (campaign.lastDate && new Date() > new Date(campaign.lastDate)) {
                    return res.status(400).json({ error: 'Campaign has expired' });
                }

                // Record the donation
                const donationRecord = {
                    donationId,
                    campaignId: donationId, // For backward compatibility
                    amount: parseFloat(amount),
                    donorEmail,
                    donorName: donorName || donorEmail,
                    paymentIntentId,
                    date: new Date()
                };

                await donationRecordsCollection.insertOne(donationRecord);

                // Get unique donors count for this campaign
                const uniqueDonors = await donationRecordsCollection.distinct('donorEmail', { 
                    donationId: donationId 
                });
                const uniqueDonorsCount = uniqueDonors.length;

                // Update the donation campaign's raised amount and count
                const updateResult = await donationCollection.updateOne(
                    { _id: new ObjectId(donationId) },
                    { 
                        $inc: { 
                            raisedAmount: parseFloat(amount)
                        },
                        $set: {
                            donationsCount: uniqueDonorsCount
                        }
                    }
                );

                // Check if campaign goal is reached
                const updatedCampaign = await donationCollection.findOne({ _id: new ObjectId(donationId) });
                if (updatedCampaign && updatedCampaign.raisedAmount >= updatedCampaign.maxDonationAmount) {
                    await donationCollection.updateOne(
                        { _id: new ObjectId(donationId) },
                        { $set: { status: 'completed' } }
                    );
                }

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

        // Test endpoint to verify client-server communication
        app.get('/test-connection', (req, res) => {
            // console.log('🔍 Test connection endpoint hit');
            res.json({ message: 'Connection successful', timestamp: new Date() });
        });

        // Test endpoint to verify token
        app.get('/auth/test', authenticateToken, (req, res) => {
            res.json({
                message: 'Token is valid!',
                user: req.user
            });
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