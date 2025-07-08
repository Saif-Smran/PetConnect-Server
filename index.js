const express = require('express');
const cors = require('cors');
const { MongoClient } = require('mongodb');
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

        // Api to get pet list according to category
        app.get('/pets', async (req, res) => {
            const category = req.query.category;

            try {
                const query = category ? { category } : {};
                if (category) {
                    const pets = await petCollection.find(query).toArray();
                    res.json(pets);
                } else {
                    // console.log('🔍 Fetching all pets');
                    const pets = await petCollection.find({}).toArray();
                    res.json(pets);
                    // console.log(`📦 Fetched ${pets.length} pets from the database`);
                }
 
            } catch (error) {
                console.error('❌ Error fetching pets:', error);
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