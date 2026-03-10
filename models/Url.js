const mongoose = require('mongoose');

const urlSchema = new mongoose.Schema({
  originalUrl: {
    type: String,
    required: true,
    index: true
  },
  name: {
    type: String,
    index: true
  },
  campaignId: {
    type: String,
    index: true
  },
  ownerUserId: {
    type: String,
    index: true
  }
}, { timestamps: true });

module.exports = mongoose.model('Url', urlSchema);
