require('dotenv').config();
const { PutCommand } = require('@aws-sdk/lib-dynamodb');
const { docClient, TABLES } = require('./db');

const now = new Date().toISOString();

const samplePPS = [
  {
    ppsId: 'pps-shah-alam-01',
    name: 'SK Taman Sri Muda (Demo)',
    district: 'Petaling',
    state: 'Selangor',
    lat: 3.0345,
    lng: 101.539,
    capacity: 500,
    occupants: 420,
    status: 'open',
    updatedAt: now
  },
  {
    ppsId: 'pps-hulu-langat-01',
    name: 'Dewan Orang Ramai Hulu Langat (Demo)',
    district: 'Hulu Langat',
    state: 'Selangor',
    lat: 3.112,
    lng: 101.815,
    capacity: 300,
    occupants: 300,
    status: 'full',
    updatedAt: now
  },
  {
    ppsId: 'pps-kota-bharu-01',
    name: 'SMK Sultan Ismail (Demo)',
    district: 'Kota Bharu',
    state: 'Kelantan',
    lat: 6.1254,
    lng: 102.2381,
    capacity: 600,
    occupants: 215,
    status: 'open',
    updatedAt: now
  },
  {
    ppsId: 'pps-kuantan-01',
    name: 'Dewan Sukpa Indera Mahkota (Demo)',
    district: 'Kuantan',
    state: 'Pahang',
    lat: 3.8295,
    lng: 103.296,
    capacity: 800,
    occupants: 340,
    status: 'open',
    updatedAt: now
  }
];

const sampleNeeds = [
  {
    ppsId: 'pps-shah-alam-01',
    needId: 'need-sa-01',
    item: 'Baby diapers',
    category: 'Hygiene',
    neededQty: 120,
    pledgedQty: 40,
    unit: 'packs',
    urgency: 'high',
    updatedAt: now
  },
  {
    ppsId: 'pps-shah-alam-01',
    needId: 'need-sa-02',
    item: 'Drinking water',
    category: 'Food & Water',
    neededQty: 200,
    pledgedQty: 150,
    unit: 'cartons',
    urgency: 'medium',
    updatedAt: now
  },
  {
    ppsId: 'pps-hulu-langat-01',
    needId: 'need-hl-01',
    item: 'Paracetamol & basic medicine',
    category: 'Medical',
    neededQty: 50,
    pledgedQty: 10,
    unit: 'kits',
    urgency: 'high',
    updatedAt: now
  },
  {
    ppsId: 'pps-kota-bharu-01',
    needId: 'need-kb-01',
    item: 'Dry food rations',
    category: 'Food & Water',
    neededQty: 150,
    pledgedQty: 60,
    unit: 'boxes',
    urgency: 'medium',
    updatedAt: now
  },
  {
    ppsId: 'pps-kuantan-01',
    needId: 'need-kt-01',
    item: 'Blankets & mats',
    category: 'Shelter',
    neededQty: 180,
    pledgedQty: 30,
    unit: 'sets',
    urgency: 'high',
    updatedAt: now
  }
];

async function seed() {
  for (const pps of samplePPS) {
    await docClient.send(new PutCommand({ TableName: TABLES.PPS, Item: pps }));
  }
  for (const need of sampleNeeds) {
    await docClient.send(new PutCommand({ TableName: TABLES.NEEDS, Item: need }));
  }
  console.log(`Seeded ${samplePPS.length} PPS centres and ${sampleNeeds.length} needs.`);
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});