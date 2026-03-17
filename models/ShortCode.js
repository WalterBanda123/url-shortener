const mongoose = require('mongoose');

const shortCodeSchema = new mongoose.Schema({
  code: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  urlId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Url',
    required: true,
    index: true
  },
  title: {
    type: String
  },
  shortUrl: {
    type: String
  }
}, { timestamps: true });

shortCodeSchema.index({ urlId: 1, code: 1 });

module.exports = mongoose.model('ShortCode', shortCodeSchema);
