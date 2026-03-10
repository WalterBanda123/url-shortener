const mongoose = require('mongoose');
const analyticsConnection = require('../config/analyticsDb');

const dailyClickSummarySchema = new mongoose.Schema({
  urlId: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
    index: true
  },
  shortCodeId: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
    index: true
  },
  date: {
    type: String,
    required: true
  },
  totalClicks: {
    type: Number,
    default: 0
  }
});

dailyClickSummarySchema.index({ shortCodeId: 1, date: 1 }, { unique: true });
dailyClickSummarySchema.index({ urlId: 1, date: 1 });

module.exports = analyticsConnection.model('DailyClickSummary', dailyClickSummarySchema);
