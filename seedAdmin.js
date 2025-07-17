const { MongoClient } = require('mongodb');
require('dotenv').config();

const uri = process.env.MONGO_URI;
const client = new MongoClient(uri);

async function createAdminUser() {
    try {
        await client.connect();
        console.log('✅ Connected to MongoDB');

        const db = client.db('PetConnect');
        const usersCollection = db.collection('users');

        // Check if admin user already exists
        const existingAdmin = await usersCollection.findOne({ role: 'admin' });
        
        if (existingAdmin) {
            console.log('🔍 Admin user already exists:', existingAdmin.email);
            return;
        }

        // Create a sample admin user
        // Note: In a real application, this would be created through proper registration
        const adminUser = {
            uid: 'uagRE6mx2IP5wVAnm3UDwmezWzo2',
            email: 'hosain@gmail.com',
            displayName: 'PetConnect Admin',
            photoURL: '',
            provider: 'password',
            role: 'admin',
            isFirstTime: false,
            createdAt: new Date(),
            updatedAt: new Date()
        };

        await usersCollection.insertOne(adminUser);
        console.log('✅ Admin user created successfully:', adminUser.email);
        console.log('🔑 Admin credentials: admin@petconnect.com');
        console.log('📝 Note: This is a seeded admin user for development purposes.');

    } catch (error) {
        console.error('❌ Error creating admin user:', error);
    } finally {
        await client.close();
    }
}

// Run the seeder
createAdminUser();
