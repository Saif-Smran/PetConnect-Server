const { MongoClient } = require('mongodb');
require('dotenv').config();

const uri = process.env.MONGO_URI;
const client = new MongoClient(uri);

async function testDatabase() {
    try {
        await client.connect();
        console.log('✅ Connected to MongoDB');

        const db = client.db('PetConnect');
        const petCollection = db.collection('petList');

        // Test 1: Get all pets
        const allPets = await petCollection.find({}).toArray();
        console.log('📊 Total pets in database:', allPets.length);

        // Test 2: Get pets by specific email
        const email = "smrangb@gmail.com";
        const petsByEmail = await petCollection.find({ addedByEmail: email }).toArray();
        console.log(`📊 Pets by email ${email}:`, petsByEmail.length);
        
        if (petsByEmail.length > 0) {
            console.log('🔍 First pet details:');
            console.log('- Pet Name:', petsByEmail[0].petName);
            console.log('- Pet Age:', petsByEmail[0].petAge);
            console.log('- Pet Category:', petsByEmail[0].petCategory);
            console.log('- Added By Email:', petsByEmail[0].addedByEmail);
            console.log('- Added By Name:', petsByEmail[0].addedByName);
        }

        // Test 3: Check all unique emails in database
        const uniqueEmails = await petCollection.distinct('addedByEmail');
        console.log('📧 Unique emails in database:', uniqueEmails);

    } catch (error) {
        console.error('❌ Database test error:', error);
    } finally {
        await client.close();
    }
}

testDatabase();
