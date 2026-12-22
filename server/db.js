const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient } = require('@aws-sdk/lib-dynamodb');

const region = process.env.AWS_REGION || 'ap-southeast-2';
const client = new DynamoDBClient({ region });

const docClient = DynamoDBDocumentClient.from(client, {
  marshallOptions: {
    removeUndefinedValues: true
  }
});

const TABLES = {
  PPS: process.env.TABLE_PPS || 'BanjirLink_PPS',
  NEEDS: process.env.TABLE_NEEDS || 'BanjirLink_Needs',
  PLEDGES: process.env.TABLE_PLEDGES || 'BanjirLink_Pledges',
  STATIONS: process.env.TABLE_STATIONS || 'BanjirLink_Stations',
  FOLLOWS: process.env.TABLE_FOLLOWS || 'BanjirLink_Follows'
};

module.exports = { docClient, TABLES };