// dss-plm/backend/src/utils/seed.js
require('dotenv').config();
const mongoose = require('mongoose');
const { User, Document, Part, ECR } = require('../models');

// Paste the seed arrays from the original db.js here
const seedUsers = [ /* copy from db.js */ ];
const seedDocs  = [ /* copy from db.js */ ];

async function seed() {
  await mongoose.connect(process.env.MONGODB_URI);
  console.log('Connected. Seeding...');

  await User.deleteMany({});
  await Document.deleteMany({});
  await Part.deleteMany({});
  await ECR.deleteMany({});

  await User.insertMany(seedUsers);
  await Document.insertMany(seedDocs);

  console.log('✅ Database seeded!');
  process.exit(0);
}

seed().catch(console.error);