const { MongoClient } = require('mongodb');
require('dotenv').config();

async function checkDonations() {
    const client = new MongoClient(process.env.MONGO_URI);
    try {
        await client.connect();
        console.log('✅ Connected to MongoDB');
        
        const db = client.db('PetConnect');
        const donationCollection = db.collection('donationList');
        
        const donations = await donationCollection.find({}).toArray();
        console.log(`Found ${donations.length} donations in the database`);
        
        if (donations.length > 0) {
            console.log('Sample donation:');
            console.log(JSON.stringify(donations[0], null, 2));
        }
        
    } catch (error) {
        console.error('❌ Error:', error);
    } finally {
        await client.close();
        console.log('👋 Disconnected from MongoDB');
    }
}

checkDonations();
