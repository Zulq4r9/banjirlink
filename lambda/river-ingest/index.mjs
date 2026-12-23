import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  ScanCommand,
  UpdateCommand
} from '@aws-sdk/lib-dynamodb';

const client = new DynamoDBClient({});
const docClient = DynamoDBDocumentClient.from(client);

const STATIONS_TABLE = process.env.STATIONS_TABLE || 'BanjirLink_Stations';

export const handler = async (event = {}) => {
  const scanRes = await docClient.send(
    new ScanCommand({ TableName: STATIONS_TABLE })
  );
  const stations = scanRes.Items || [];

  if (stations.length === 0) {
    return {
      statusCode: 200,
      message: 'No stations found to update.',
      updated: []
    };
  }

  const now = new Date().toISOString();
  const targetId = event.stationId || null;
  const forceDanger = Boolean(event.forceDanger);
  const forceReset = Boolean(event.reset);

  const updated = [];

  for (const st of stations) {
    if (targetId && st.stationId !== targetId) continue;

    const dangerLevel = Number(st.dangerLevel);
    const normalLevel = Number(
      st.normalLevel != null ? st.normalLevel : Math.max(0.5, dangerLevel - 1.5)
    );

    let newLevel;
    if (forceDanger) {
      newLevel = Number((dangerLevel + 0.45).toFixed(2));
    } else if (forceReset) {
      newLevel = Number(normalLevel.toFixed(2));
    } else {
      // Simulate realistic river telemetry drift safely below dangerLevel
      const drift = (Math.random() - 0.5) * 0.6;
      const rawLevel = normalLevel + drift;
      newLevel = Number(
        Math.max(0.5, Math.min(dangerLevel - 0.35, rawLevel)).toFixed(2)
      );
    }

    const alertStatus = newLevel >= dangerLevel ? 'danger' : 'normal';

    await docClient.send(
      new UpdateCommand({
        TableName: STATIONS_TABLE,
        Key: { stationId: st.stationId },
        UpdateExpression:
          'SET waterLevel = :wl, alertStatus = :as, updatedAt = :now, ingestSource = :src',
        ExpressionAttributeValues: {
          ':wl': newLevel,
          ':as': alertStatus,
          ':now': now,
          ':src': forceDanger ? 'lambda-test-danger' : 'lambda-eventbridge'
        }
      })
    );

    updated.push({
      stationId: st.stationId,
      name: st.name,
      waterLevel: newLevel,
      alertStatus
    });
  }

  console.log(`Ingested ${updated.length} station(s) at ${now}:`, updated);

  return {
    statusCode: 200,
    ingestedAt: now,
    updatedCount: updated.length,
    updated
  };
};