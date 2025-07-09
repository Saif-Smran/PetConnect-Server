const express = require('express');
const cors = require('cors');
const { MongoClient, ObjectId } = require('mongodb');
require('dotenv').config();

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