const { CognitoJwtVerifier } = require('aws-jwt-verify');

const userPoolId = process.env.COGNITO_USER_POOL_ID;
const clientId = process.env.COGNITO_CLIENT_ID;

const verifier =
  userPoolId && clientId
    ? CognitoJwtVerifier.create({
        userPoolId,
        tokenUse: 'access',
        clientId
      })
    : null;

async function requireOfficer(req, res, next) {
  if (!verifier) {
    return res.status(503).json({ error: 'Cognito auth is not configured on the server' });
  }

  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return res.status(401).json({ error: 'Missing Bearer token' });
  }

  try {
    const payload = await verifier.verify(match[1]);
    const groups = payload['cognito:groups'] || [];
    if (!Array.isArray(groups) || !groups.includes('officers')) {
      return res.status(403).json({ error: 'Officer role required' });
    }
    req.user = payload;
    return next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

module.exports = { requireOfficer };