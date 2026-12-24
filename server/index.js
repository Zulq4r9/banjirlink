require('dotenv').config();
const { SNSClient, PublishCommand, SubscribeCommand } = require('@aws-sdk/client-sns');

const snsClient = new SNSClient({ region: process.env.AWS_REGION || 'ap-southeast-2' });
const SNS_TOPIC_ARN = process.env.SNS_TOPIC_ARN || '';
const express = require('express');
const cors = require('cors');
const path = require('path');
const crypto = require('crypto');
const { requireOfficer } = require('./auth');
const {
  ScanCommand,
  GetCommand,
  PutCommand,
  UpdateCommand,
  DeleteCommand,
  QueryCommand,
  TransactWriteCommand
} = require('@aws-sdk/lib-dynamodb');
const { docClient, TABLES } = require('./db');

const app = express();
const PORT = process.env.PORT || 8080;
const ALLOWED_STATUSES = new Set(['open', 'full', 'closed']);
const ALLOWED_URGENCY = new Set(['low', 'medium', 'high']);

app.use(cors());
app.use(express.json());

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'BanjirLink API',
    timestamp: new Date().toISOString()
  });
});

// GET /api/pps - list all PPS with merged needs (supports ?item= and ?district=)
app.get('/api/pps', async (req, res) => {
  try {
    const itemQuery = (req.query.item || '').trim().toLowerCase();
    const districtQuery = (req.query.district || '').trim().toLowerCase();

    const [ppsRes, needsRes] = await Promise.all([
      docClient.send(new ScanCommand({ TableName: TABLES.PPS })),
      docClient.send(new ScanCommand({ TableName: TABLES.NEEDS }))
    ]);

    const needsByPps = {};
    for (const need of needsRes.Items || []) {
      if (!needsByPps[need.ppsId]) needsByPps[need.ppsId] = [];
      needsByPps[need.ppsId].push(need);
    }

    let list = (ppsRes.Items || []).map((pps) => ({
      ...pps,
      needs: needsByPps[pps.ppsId] || []
    }));

    if (districtQuery) {
      list = list.filter((p) => (p.district || '').toLowerCase().includes(districtQuery));
    }

    if (itemQuery) {
      list = list.filter((p) =>
        p.needs.some((n) => (n.item || '').toLowerCase().includes(itemQuery))
      );
    }

    res.json({ count: list.length, data: list });
  } catch (err) {
    console.error('GET /api/pps error:', err);
    res.status(500).json({ error: 'Failed to load PPS centres' });
  }
});

// GET /api/pps/:ppsId - single PPS with its needs and pledges
app.get('/api/pps/:ppsId', async (req, res) => {
  try {
    const { ppsId } = req.params;
    const [ppsRes, needsRes, pledgesRes] = await Promise.all([
      docClient.send(new GetCommand({ TableName: TABLES.PPS, Key: { ppsId } })),
      docClient.send(
        new QueryCommand({
          TableName: TABLES.NEEDS,
          KeyConditionExpression: 'ppsId = :p',
          ExpressionAttributeValues: { ':p': ppsId }
        })
      ),
      docClient.send(
        new QueryCommand({
          TableName: TABLES.PLEDGES,
          KeyConditionExpression: 'ppsId = :p',
          ExpressionAttributeValues: { ':p': ppsId }
        })
      )
    ]);

    if (!ppsRes.Item) {
      return res.status(404).json({ error: 'PPS centre not found' });
    }

    res.json({
      ...ppsRes.Item,
      needs: needsRes.Items || [],
      pledges: pledgesRes.Items || []
    });
  } catch (err) {
    console.error('GET /api/pps/:ppsId error:', err);
    res.status(500).json({ error: 'Failed to load PPS details' });
  }
});

// POST /api/pps - create a PPS centre
app.post('/api/pps', requireOfficer, async (req, res) => {
  try {
    const { name, district, state, lat, lng, capacity, occupants = 0, status = 'open' } = req.body;
    if (!name || !district || !state || lat == null || lng == null || capacity == null) {
      return res.status(400).json({
        error: 'name, district, state, lat, lng, and capacity are required'
      });
    }
    if (!ALLOWED_STATUSES.has(status)) {
      return res.status(400).json({ error: 'status must be open, full, or closed' });
    }

    const item = {
      ppsId: `pps-${crypto.randomUUID().slice(0, 8)}`,
      name: String(name).trim(),
      district: String(district).trim(),
      state: String(state).trim(),
      lat: Number(lat),
      lng: Number(lng),
      capacity: Number(capacity),
      occupants: Number(occupants),
      status,
      updatedAt: new Date().toISOString()
    };

    await docClient.send(new PutCommand({ TableName: TABLES.PPS, Item: item }));
    res.status(201).json(item);
  } catch (err) {
    console.error('POST /api/pps error:', err);
    res.status(500).json({ error: 'Failed to create PPS centre' });
  }
});

// PATCH /api/pps/:ppsId - update occupants, capacity, or status (officer flow)
app.patch('/api/pps/:ppsId', requireOfficer, async (req, res) => {
  try {
    const { occupants, capacity, status } = req.body || {};

    const updateFields = ['#updatedAt = :updatedAt'];
    const expressionNames = { '#updatedAt': 'updatedAt' };
    const expressionValues = { ':updatedAt': new Date().toISOString() };

    if (occupants !== undefined) {
      updateFields.push('#occupants = :occupants');
      expressionNames['#occupants'] = 'occupants';
      expressionValues[':occupants'] = Number(occupants);
    }
    if (capacity !== undefined) {
      updateFields.push('#capacity = :capacity');
      expressionNames['#capacity'] = 'capacity';
      expressionValues[':capacity'] = Number(capacity);
    }
    if (status !== undefined) {
      updateFields.push('#status = :status');
      expressionNames['#status'] = 'status';
      expressionValues[':status'] = status;
    }

    const result = await docClient.send(
      new UpdateCommand({
        TableName: TABLES.PPS,
        Key: { ppsId: req.params.ppsId },
        UpdateExpression: `SET ${updateFields.join(', ')}`,
        ExpressionAttributeNames: expressionNames,
        ExpressionAttributeValues: expressionValues,
        ConditionExpression: 'attribute_exists(ppsId)',
        ReturnValues: 'ALL_NEW'
      })
    );

    res.json(result.Attributes);
  } catch (err) {
    if (err.name === 'ConditionalCheckFailedException') {
      return res.status(404).json({ error: 'PPS centre not found' });
    }
    console.error('PATCH /api/pps/:ppsId error:', err);
    res.status(500).json({ error: 'Failed to update PPS centre' });
  }
});

// POST /api/pps/:ppsId/needs - add a supply need to a PPS
app.post('/api/pps/:ppsId/needs', requireOfficer, async (req, res) => {
  try {
    const { ppsId } = req.params;
    const { item, category = 'General', neededQty, unit = 'units', urgency = 'medium' } = req.body;

    if (!item || neededQty == null || Number(neededQty) <= 0) {
      return res.status(400).json({ error: 'item and positive neededQty are required' });
    }
    if (!ALLOWED_URGENCY.has(urgency)) {
      return res.status(400).json({ error: 'urgency must be low, medium, or high' });
    }

    const need = {
      ppsId,
      needId: `need-${crypto.randomUUID().slice(0, 8)}`,
      item: String(item).trim(),
      category: String(category).trim(),
      neededQty: Number(neededQty),
      pledgedQty: 0,
      unit: String(unit).trim(),
      urgency,
      updatedAt: new Date().toISOString()
    };

    await docClient.send(new PutCommand({ TableName: TABLES.NEEDS, Item: need }));
    res.status(201).json(need);
  } catch (err) {
    console.error('POST /api/pps/:ppsId/needs error:', err);
    res.status(500).json({ error: 'Failed to add need' });
  }
});

// DELETE /api/pps/:ppsId/needs/:needId - remove a need
app.delete('/api/pps/:ppsId/needs/:needId', requireOfficer, async (req, res) => {
  try {
    const { ppsId, needId } = req.params;
    await docClient.send(
      new DeleteCommand({ TableName: TABLES.NEEDS, Key: { ppsId, needId } })
    );
    res.json({ deleted: true, ppsId, needId });
  } catch (err) {
    console.error('DELETE need error:', err);
    res.status(500).json({ error: 'Failed to delete need' });
  }
});

// POST /api/pledges - record a donor/NGO pledge AND increment need.pledgedQty atomically
app.post('/api/pledges', async (req, res) => {
  try {
    const { ppsId, needId, donorName, donorOrg = 'Individual', quantity, note = '' } = req.body;
    const qty = Number(quantity);

    if (!ppsId || !needId || !donorName || Number.isNaN(qty) || qty <= 0) {
      return res.status(400).json({
        error: 'ppsId, needId, donorName, and a positive quantity are required'
      });
    }

    const now = new Date().toISOString();
    const pledge = {
      ppsId,
      pledgeId: `plg-${crypto.randomUUID().slice(0, 8)}`,
      needId,
      donorName: String(donorName).trim(),
      donorOrg: String(donorOrg).trim(),
      quantity: qty,
      note: String(note).trim(),
      createdAt: now
    };

    await docClient.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Put: {
              TableName: TABLES.PLEDGES,
              Item: pledge
            }
          },
          {
            Update: {
              TableName: TABLES.NEEDS,
              Key: { ppsId, needId },
              UpdateExpression:
                'SET pledgedQty = if_not_exists(pledgedQty, :zero) + :qty, updatedAt = :now',
              ConditionExpression: 'attribute_exists(needId)',
              ExpressionAttributeValues: {
                ':zero': 0,
                ':qty': qty,
                ':now': now
              }
            }
          }
        ]
      })
    );

    res.status(201).json(pledge);
  } catch (err) {
    if (err.name === 'TransactionCanceledException') {
      return res.status(404).json({ error: 'Target need not found for that PPS' });
    }
    console.error('POST /api/pledges error:', err);
    res.status(500).json({ error: 'Failed to record pledge' });
  }
});

// GET /api/pledges - list pledges (optional ?ppsId= filter)
app.get('/api/pledges', async (req, res) => {
  try {
    const { ppsId } = req.query;
    const result = ppsId
      ? await docClient.send(
          new QueryCommand({
            TableName: TABLES.PLEDGES,
            KeyConditionExpression: 'ppsId = :p',
            ExpressionAttributeValues: { ':p': ppsId }
          })
        )
      : await docClient.send(new ScanCommand({ TableName: TABLES.PLEDGES }));

    res.json({ count: (result.Items || []).length, data: result.Items || [] });
  } catch (err) {
    console.error('GET /api/pledges error:', err);
    res.status(500).json({ error: 'Failed to load pledges' });
  }
});

// GET /api/stations - list JPS river level stations
app.get('/api/stations', async (req, res) => {
  try {
    const result = await docClient.send(new ScanCommand({ TableName: TABLES.STATIONS }));
    res.json({ count: (result.Items || []).length, data: result.Items || [] });
  } catch (err) {
    console.error('GET /api/stations error:', err);
    res.status(500).json({ error: 'Failed to load river stations' });
  }
});

// GET /api/config - public Cognito settings for the SPA
app.get('/api/config', (req, res) => {
  res.json({
    region: process.env.AWS_REGION || 'ap-southeast-2',
    userPoolId: process.env.COGNITO_USER_POOL_ID || '',
    clientId: process.env.COGNITO_CLIENT_ID || ''
  });
});

// POST /api/stations/:stationId/simulate-rise - demo button to push/reset danger threshold
app.post('/api/stations/:stationId/simulate-rise', async (req, res) => {
  try {
    const { stationId } = req.params;
    const reset = Boolean(req.body?.reset);

    const existing = await docClient.send(
      new GetCommand({ TableName: TABLES.STATIONS, Key: { stationId } })
    );
    if (!existing.Item) {
      return res.status(404).json({ error: 'Station not found' });
    }

    const s = existing.Item;
    const newLevel = reset
      ? Number((s.normalLevel || s.dangerLevel - 2.0).toFixed(2))
      : Number((s.dangerLevel + 0.45).toFixed(2));
    const alertStatus = newLevel >= s.dangerLevel ? 'danger' : 'normal';

    const result = await docClient.send(
      new UpdateCommand({
        TableName: TABLES.STATIONS,
        Key: { stationId },
        UpdateExpression: 'SET waterLevel = :wl, alertStatus = :as, updatedAt = :now',
        ExpressionAttributeValues: {
          ':wl': newLevel,
          ':as': alertStatus,
          ':now': new Date().toISOString()
        },
        ReturnValues: 'ALL_NEW'
      })
    );
    if (alertStatus === 'danger' && s.alertStatus !== 'danger' && SNS_TOPIC_ARN) {
    await snsClient.send(
      new PublishCommand({
        TopicArn: SNS_TOPIC_ARN,
        Subject: `BanjirLink Flood Alert: ${s.name}`,
        Message: [
          'DANGER LEVEL EXCEEDED (Dashboard Demo Trigger)',
          `Station: ${s.name}`,
          `District: ${s.district}, ${s.state}`,
          `Current Level: ${newLevel} m (Danger threshold: ${s.dangerLevel} m)`,
          `Time: ${new Date().toISOString()}`
        ].join('\n')
      })
    );
  }
    res.json(result.Attributes);
  } catch (err) {
    console.error('POST simulate-rise error:', err);
    res.status(500).json({ error: 'Failed to simulate water level' });
  }
});

// POST /api/alerts/subscribe - subscribe an email to the SNS flood alert topic
app.post('/api/alerts/subscribe', async (req, res) => {
  try {
    const email = (req.body?.email || '').trim();
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Valid email address is required' });
    }
    if (!SNS_TOPIC_ARN) {
      return res.status(503).json({ error: 'SNS topic is not configured' });
    }

    await snsClient.send(
      new SubscribeCommand({
        TopicArn: SNS_TOPIC_ARN,
        Protocol: 'email',
        Endpoint: email
      })
    );

    res.status(201).json({
      message: `Confirmation email sent to ${email}. Please check your inbox to confirm.`
    });
  } catch (err) {
    console.error('POST /api/alerts/subscribe error:', err);
    res.status(500).json({ error: 'Failed to subscribe email' });
  }
});

// Serve React static build in production
const clientDistPath = path.join(__dirname, '..', 'client', 'dist');
app.use(express.static(clientDistPath));

// Express 5 safe catch-all for React client-side routes
app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api')) {
    return res.sendFile(path.join(clientDistPath, 'index.html'));
  }
  next();
});

app.listen(PORT, () => {
  console.log(`BanjirLink server running on port ${PORT}`);
});
