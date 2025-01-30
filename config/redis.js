const redis = require('redis');
const { REDIS_URL } = process.env;

const client = redis.createClient({
  url: REDIS_URL
});

client.connect().catch(console.error);

module.exports = client;