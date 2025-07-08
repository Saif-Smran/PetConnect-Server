const express = require('express');
const cors = require('cors');
const { MongoClient, ObjectId } = require('mongodb');
require('dotenv').config();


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