// This script will test the API endpoint directly
const axios = require('axios');

const testAPI = async () => {
    try {
        console.log('🔄 Testing API endpoint...');
        
        // First, let's try the unprotected pets endpoint
        const response1 = await axios.get('http://localhost:3000/pets');
        console.log('✅ Unprotected /pets endpoint works:', response1.data.length, 'pets');

        // Test the protected endpoint without auth (should fail)
        try {
            const response2 = await axios.get('http://localhost:3000/pets/my-pets');
            console.log('❌ Protected endpoint without auth should have failed');
        } catch (error) {
            console.log('✅ Protected endpoint correctly rejected request without auth:', error.response.status);
        }

        // Test with fake token (should fail)
        try {
            const response3 = await axios.get('http://localhost:3000/pets/my-pets', {
                headers: {
                    'Authorization': 'Bearer fake-token'
                }
            });
            console.log('❌ Protected endpoint with fake token should have failed');
        } catch (error) {
            console.log('✅ Protected endpoint correctly rejected fake token:', error.response.status);
        }

    } catch (error) {
        console.error('❌ Test error:', error.message);
    }
};

testAPI();
