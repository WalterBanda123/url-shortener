const mongoose = require('mongoose');
const analyticsConnection = require('../config/analyticsDb');

const clickSchema = new mongoose.Schema({
  shortCodeId: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
    index: true
  },
  ip: String,
  userAgent: String,
  deviceType: {
    type: String,
    enum: ['mobile', 'tablet', 'desktop', 'bot', 'unknown'],
    default: 'unknown'
  },
  browser: String,
  os: String,
  country: String,
  region: String,
  city: String,
  referrer: String,
  clickedAt: {
    type: Date,
    default: Date.now
  }
});

clickSchema.index({ shortCodeId: 1, clickedAt: -1 });
clickSchema.index({ shortCodeId: 1, deviceType: 1 });
clickSchema.index({ shortCodeId: 1, country: 1 });
clickSchema.index({ shortCodeId: 1, referrer: 1 });

module.exports = analyticsConnection.model('Click', clickSchema);
