const mongoose = require('mongoose');

const urlSchema = new mongoose.Schema({
  originalUrl: {
    type: String,
    required: true,
    index: true
  },
  title: {
    type: String,
    index: true
  },
  ownerUserId: {
    type: String,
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
  campaignId: {
    type: String,
    index: true
  },
  ownerUserId: {
    type: String,
    index: true
  },
  title: {
    type: String
  },
}, { timestamps: true });

// Compound index for faster queries
urlSchema.index({ shortCode: 1, originalUrl: 1 });

module.exports = mongoose.model('Url', urlSchema);