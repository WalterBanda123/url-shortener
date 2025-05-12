const mongoose = require('mongoose');

const urlSchema = new mongoose.Schema({
  originalUrl: {
    type: String,
    required: true,
    index: true
  },
  shortCode: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  clicks: {
    type: Number,
    required: true,
    default: 0
  },
  createdAt: {
    type: Date,
    default: Date.now,
    index: true
  },
  campaignId: {
    type: String,
    index: true
  },
});

// Compound index for faster queries
urlSchema.index({ shortCode: 1, originalUrl: 1 });

module.exports = mongoose.model('Url', urlSchema);