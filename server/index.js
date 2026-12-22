const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 8080;

app.use(cors());
app.use(express.json());

// Health check route (used by Elastic Beanstalk & verification)
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'BanjirLink API',
    timestamp: new Date().toISOString()
  });
});

// Serve React static build in production
const clientDistPath = path.join(__dirname, '..', 'client', 'dist');
app.use(express.static(clientDistPath));

app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api')) {
    return res.sendFile(path.join(clientDistPath, 'index.html'));
  }
  next();
});

app.listen(PORT, () => {
  console.log(`BanjirLink server running on port ${PORT}`);
});