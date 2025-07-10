const { MongoClient } = require('mongodb');
require('dotenv').config();

// Database migration script to update old pet records to new format
async function migratePetData() {
    const client = new MongoClient(process.env.MONGO_URI);
    
    try {
        await client.connect();
        console.log('✅ Connected to MongoDB');
        
        const db = client.db('PetConnect');
        const petCollection = db.collection('pets');
        
        // Find all pets that have old field names
        const oldPets = await petCollection.find({
            $or: [
                { name: { $exists: true } },
                { image: { $exists: true } },
                { category: { $exists: true } },
                { location: { $exists: true } },
                { age: { $exists: true } },
                { description: { $exists: true } },
                { descriptionShort: { $exists: true } },
                { descriptionLong: { $exists: true } }
            ]
        }).toArray();
        
        console.log(`📊 Found ${oldPets.length} pets with old field names`);
        
        if (oldPets.length === 0) {
            console.log('✅ No migration needed. All pets already have new field names.');
            return;
        }
        
        let updatedCount = 0;
        
        for (const pet of oldPets) {
            const updateDoc = {};
            
            // Map old field names to new ones
            if (pet.name && !pet.petName) {
                updateDoc.petName = pet.name;
            }
            if (pet.image && !pet.petImage) {
                updateDoc.petImage = pet.image;
            }
            if (pet.category && !pet.petCategory) {
                updateDoc.petCategory = pet.category;
            }
            if (pet.location && !pet.petLocation) {
                updateDoc.petLocation = pet.location;
            }
            if (pet.age && !pet.petAge) {
                updateDoc.petAge = pet.age;
            }
            if (pet.description && !pet.shortDescription) {
                updateDoc.shortDescription = pet.description;
            }
            if (pet.descriptionShort && !pet.shortDescription) {
                updateDoc.shortDescription = pet.descriptionShort;
            }
            if (pet.descriptionLong && !pet.longDescription) {
                updateDoc.longDescription = pet.descriptionLong;
            }
            if (pet.description && !pet.longDescription) {
                updateDoc.longDescription = pet.description;
            }
            
            // Add dateAdded if missing
            if (!pet.dateAdded) {
                updateDoc.dateAdded = new Date().toISOString();
            }
            
            // Add adopted status if missing
            if (pet.adopted === undefined) {
                updateDoc.adopted = false;
            }
            
            if (Object.keys(updateDoc).length > 0) {
                await petCollection.updateOne(
                    { _id: pet._id },
                    { $set: updateDoc }
                );
                updatedCount++;
                console.log(`✅ Updated pet: ${pet.name || pet.petName || pet._id}`);
            }
        }
        
        console.log(`🎉 Migration completed! Updated ${updatedCount} pets.`);
        
    } catch (error) {
        console.error('❌ Migration failed:', error);
    } finally {
        await client.close();
        console.log('👋 Disconnected from MongoDB');
    }
}

// Run the migration
if (require.main === module) {
    migratePetData();
}

module.exports = migratePetData;
