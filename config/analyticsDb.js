const mongoose = require('mongoose');

const analyticsUri = process.env.ANALYTICS_MONGODB_URI;

const analyticsConnection = mongoose.createConnection(analyticsUri, {
  useNewUrlParser: true,
  useUnifiedTopology: true,
  serverSelectionTimeoutMS: 5000
});

analyticsConnection.on('connected', () => {
  console.log('Analytics DB connected');
});

analyticsConnection.on('error', (err) => {
  console.error('Analytics DB connection error:', err.message);
});

module.exports = analyticsConnection;
