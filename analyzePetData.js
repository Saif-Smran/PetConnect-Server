const { MongoClient } = require('mongodb');
require('dotenv').config();

// Database analysis script to check pet data structure and categories
async function analyzePetData() {
    const client = new MongoClient(process.env.MONGO_URI);
    
    try {
        await client.connect();
        console.log('✅ Connected to MongoDB');
        
        const db = client.db('PetConnect');
        const petCollection = db.collection('pets');
        
        // Get all pets
        const allPets = await petCollection.find({}).toArray();
        console.log(`📊 Total pets in database: ${allPets.length}`);
        
        if (allPets.length === 0) {
            console.log('❌ No pets found in database');
            return;
        }
        
        // Analyze categories
        const categories = new Set();
        const fieldAnalysis = {
            petName: 0,
            name: 0,
            petImage: 0,
            image: 0,
            petCategory: 0,
            category: 0,
            petLocation: 0,
            location: 0,
            petAge: 0,
            age: 0,
            shortDescription: 0,
            description: 0,
            descriptionShort: 0,
            longDescription: 0,
            descriptionLong: 0
        };
        
        allPets.forEach(pet => {
            // Count field usage
            Object.keys(fieldAnalysis).forEach(field => {
                if (pet[field]) fieldAnalysis[field]++;
            });
            
            // Collect categories
            if (pet.petCategory) categories.add(pet.petCategory);
            if (pet.category) categories.add(pet.category);
        });
        
        console.log('\n📈 Field Usage Analysis:');
        console.log('========================');
        Object.entries(fieldAnalysis).forEach(([field, count]) => {
            if (count > 0) {
                console.log(`${field}: ${count} pets (${((count/allPets.length)*100).toFixed(1)}%)`);
            }
        });
        
        console.log('\n🏷️  Categories Found:');
        console.log('==================');
        [...categories].sort().forEach(cat => {
            const count = allPets.filter(pet => 
                (pet.petCategory && pet.petCategory.toLowerCase() === cat.toLowerCase()) ||
                (pet.category && pet.category.toLowerCase() === cat.toLowerCase())
            ).length;
            console.log(`${cat}: ${count} pets`);
        });
        
        // Show sample pet data
        console.log('\n📋 Sample Pet Data:');
        console.log('==================');
        allPets.slice(0, 3).forEach((pet, index) => {
            console.log(`\nPet ${index + 1}:`);
            console.log(`  _id: ${pet._id}`);
            console.log(`  petName: ${pet.petName || 'N/A'}`);
            console.log(`  name: ${pet.name || 'N/A'}`);
            console.log(`  petCategory: ${pet.petCategory || 'N/A'}`);
            console.log(`  category: ${pet.category || 'N/A'}`);
            console.log(`  petImage: ${pet.petImage ? pet.petImage.substring(0, 50) + '...' : 'N/A'}`);
            console.log(`  image: ${pet.image ? pet.image.substring(0, 50) + '...' : 'N/A'}`);
            console.log(`  adopted: ${pet.adopted}`);
            console.log(`  dateAdded: ${pet.dateAdded || 'N/A'}`);
        });
        
    } catch (error) {
        console.error('❌ Analysis failed:', error);
    } finally {
        await client.close();
        console.log('\n👋 Disconnected from MongoDB');
    }
}

// Run the analysis
if (require.main === module) {
    analyzePetData();
}

module.exports = analyzePetData;
