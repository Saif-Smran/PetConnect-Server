# PetConnect Server

A comprehensive Node.js backend server for the PetConnect application - a platform for pet adoption and donation campaigns.

## 📋 Table of Contents

- [Overview](#overview)
- [Features](#features)
- [Technology Stack](#technology-stack)
- [Installation](#installation)
- [Environment Variables](#environment-variables)
- [API Endpoints](#api-endpoints)
- [Database Collections](#database-collections)
- [Authentication](#authentication)
- [Deployment](#deployment)
- [Contributing](#contributing)

## 🌟 Overview

PetConnect Server is a robust backend service that powers a pet adoption and donation platform. It provides secure authentication, comprehensive pet management, donation campaigns, adoption request handling, and administrative features.

## ✨ Features

### Core Features
- **User Authentication**: Firebase-based authentication with JWT tokens
- **Pet Management**: CRUD operations for pet listings
- **Adoption System**: Handle adoption requests and approvals
- **Donation Campaigns**: Create and manage fundraising campaigns
- **Payment Integration**: Stripe integration for secure donations
- **Admin Panel**: Administrative controls for user and content management
- **Role-Based Access**: User and admin role management

### Security Features
- Firebase Admin SDK integration
- JWT token verification
- Role-based middleware protection
- Input validation and sanitization
- Secure payment processing

## 🛠 Technology Stack

- **Runtime**: Node.js
- **Framework**: Express.js
- **Database**: MongoDB (with MongoDB Atlas)
- **Authentication**: Firebase Admin SDK
- **Payment**: Stripe
- **Environment**: dotenv
- **CORS**: Cross-origin resource sharing enabled

## 🚀 Installation

1. **Clone the repository**
   ```bash
   git clone <repository-url>
   cd PetConnect-Server
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Set up environment variables**
   Create a `.env` file in the root directory (see [Environment Variables](#environment-variables))

4. **Seed admin user** (optional)
   ```bash
   node seedAdmin.js
   ```

5. **Start the server**
   ```bash
   # Development mode
   npm run dev
   
   # Production mode
   npm start
   ```

## 🔧 Environment Variables

Create a `.env` file with the following variables:

```env
# MongoDB Configuration
MONGO_URI=mongodb+srv://username:password@cluster.mongodb.net/database

# Stripe Configuration
STRIPE_SECRET_KEY=sk_test_your_stripe_secret_key

# JWT Configuration
JWT_SECRET=your_jwt_secret_key

# Firebase Configuration
FIREBASE_SERVICE_ACCOUNT_JSON='{
  "type": "service_account",
  "project_id": "your-project-id",
  // ... other Firebase service account JSON fields
}'

# Server Configuration
PORT=3000
```

## 🔌 API Endpoints

### Authentication Routes

| Method | Endpoint | Description | Auth Required |
|--------|----------|-------------|---------------|
| POST | `/auth/save-user` | Save user to database | ❌ |
| GET | `/auth/profile` | Get user profile | ✅ |
| GET | `/auth/users` | Get all users | ✅ Admin |
| PATCH | `/auth/users/:uid/promote` | Promote user to admin | ✅ Admin |
| PATCH | `/auth/users/:uid/demote` | Demote admin to user | ✅ Admin |
| PATCH | `/auth/users/:uid/ban` | Ban user | ✅ Admin |
| PATCH | `/auth/users/:uid/unban` | Unban user | ✅ Admin |
| GET | `/auth/check-user/:uid` | Check if user exists | ❌ |

### Pet Management Routes

| Method | Endpoint | Description | Auth Required |
|--------|----------|-------------|---------------|
| GET | `/pets` | Get all pets (with filters) | ❌ |
| GET | `/pets/:id` | Get pet by ID | ❌ |
| GET | `/pets/my-pets` | Get user's pets | ✅ |
| POST | `/pets` | Add new pet | ✅ |
| PUT | `/pets/:id` | Update pet | ✅ |
| DELETE | `/pets/:id` | Delete pet | ✅ |
| PUT | `/admin/pets/:id` | Update any pet | ✅ Admin |
| DELETE | `/admin/pets/:id` | Delete any pet | ✅ Admin |

### Donation Campaign Routes

| Method | Endpoint | Description | Auth Required |
|--------|----------|-------------|---------------|
| GET | `/donations` | Get all donation campaigns | ❌ |
| GET | `/donations/:id` | Get campaign by ID | ❌ |
| GET | `/donations/recommended/:id` | Get recommended campaigns | ❌ |
| POST | `/donation-campaigns` | Create campaign | ✅ |
| GET | `/donation-campaigns/my-campaigns` | Get user's campaigns | ✅ |
| PUT | `/donation-campaigns/:id` | Update campaign | ✅ |
| PATCH | `/donation-campaigns/:id/toggle-status` | Toggle campaign status | ✅ |
| GET | `/donation-campaigns/:id/donations` | Get campaign donations | ✅ |

### Payment Routes

| Method | Endpoint | Description | Auth Required |
|--------|----------|-------------|---------------|
| POST | `/create-payment-intent` | Create Stripe payment intent | ❌ |
| POST | `/donations/record` | Record successful donation | ❌ |

### Adoption Routes

| Method | Endpoint | Description | Auth Required |
|--------|----------|-------------|---------------|
| POST | `/adoption-requests` | Create adoption request | ✅ |
| GET | `/adoption-requests` | Get adoption requests | ✅ |
| PATCH | `/adoption-requests/:requestId` | Update request status | ✅ |

### Dashboard Routes

| Method | Endpoint | Description | Auth Required |
|--------|----------|-------------|---------------|
| GET | `/admin/stats` | Get admin dashboard stats | ✅ Admin |
| GET | `/user-stats` | Get user dashboard stats | ✅ |
| GET | `/my-donations` | Get user's donations | ✅ |

### Admin Routes

| Method | Endpoint | Description | Auth Required |
|--------|----------|-------------|---------------|
| PUT | `/admin/donations/:id/pause` | Pause donation campaign | ✅ Admin |
| PUT | `/admin/donations/:id/resume` | Resume donation campaign | ✅ Admin |
| DELETE | `/admin/donations/:id` | Delete donation campaign | ✅ Admin |

## 🗄️ Database Collections

### users
- User authentication and profile information
- Fields: `uid`, `email`, `displayName`, `photoURL`, `role`, `banned`, `createdAt`, `updatedAt`

### petList
- Pet listings for adoption
- Fields: `petName`, `petAge`, `petCategory`, `petLocation`, `shortDescription`, `longDescription`, `petImage`, `addedBy`, `addedByEmail`, `adopted`, `dateAdded`

### donationList
- Donation campaigns
- Fields: `petName`, `petImage`, `maxDonationAmount`, `raisedAmount`, `lastDate`, `shortDescription`, `longDescription`, `createdBy`, `status`, `donationsCount`

### donationRecords
- Individual donation transactions
- Fields: `donationId`, `amount`, `donorEmail`, `donorName`, `paymentIntentId`, `date`

### adoptionRequests
- Pet adoption requests
- Fields: `petId`, `petName`, `petOwnerEmail`, `requesterEmail`, `requesterName`, `requesterPhone`, `status`, `requestDate`

## 🔐 Authentication

The server uses Firebase Authentication with custom JWT tokens:

1. **Firebase ID Token Verification**: All protected routes verify Firebase ID tokens
2. **User Role Management**: Supports 'user' and 'admin' roles
3. **Middleware Protection**: `authenticateToken` and `requireAdmin` middleware
4. **Automatic User Registration**: New users are automatically registered in the database

## 📝 API Usage Examples

### Creating a Pet Listing
```javascript
const petData = {
  petName: "Buddy",
  petAge: 3,
  petCategory: "Dog",
  petLocation: "New York",
  shortDescription: "Friendly and energetic",
  longDescription: "A very loving dog looking for a new home...",
  petImage: "https://example.com/image.jpg"
};

fetch('/pets', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Authorization': 'Bearer your-firebase-token'
  },
  body: JSON.stringify(petData)
});
```

### Making a Donation
```javascript
// 1. Create payment intent
const paymentIntentResponse = await fetch('/create-payment-intent', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    amount: 5000, // $50.00 in cents
    donationId: 'campaign-id',
    donorEmail: 'donor@example.com',
    donorName: 'John Doe'
  })
});

// 2. Process payment with Stripe (client-side)
// ... Stripe payment processing ...

// 3. Record donation
await fetch('/donations/record', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    donationId: 'campaign-id',
    amount: 50,
    donorEmail: 'donor@example.com',
    donorName: 'John Doe',
    paymentIntentId: 'pi_stripe_payment_id'
  })
});
```

## 🚀 Deployment

The server can be deployed to various platforms:

### Vercel
1. Install Vercel CLI: `npm i -g vercel`
2. Run: `vercel --prod`

### Heroku
1. Create Heroku app: `heroku create your-app-name`
2. Set environment variables: `heroku config:set MONGO_URI=your-uri`
3. Deploy: `git push heroku main`

### Railway/Render
1. Connect your repository
2. Set environment variables
3. Deploy automatically

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/new-feature`
3. Commit changes: `git commit -am 'Add new feature'`
4. Push to branch: `git push origin feature/new-feature`
5. Submit a pull request

## 📄 License

This project is licensed under the ISC License.

## 👥 Authors

- **Hosain** - Initial work and development

## 🐛 Known Issues

- Ensure Firebase service account JSON is properly formatted in environment variables
- Stripe webhook endpoints may need additional configuration for production
- Rate limiting is not implemented (consider adding for production)

## 🔄 Version History

- **v1.0.0** - Initial release with core features
  - User authentication and authorization
  - Pet management system
  - Donation campaigns
  - Adoption requests
  - Payment integration
  - Admin dashboard

## 📞 Support

For support, please contact the development team or create an issue in the repository.

---

**Note**: This server is part of the PetConnect application ecosystem. Make sure to also set up the corresponding frontend application for full functionality.
