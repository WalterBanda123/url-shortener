require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const { nanoid } = require('nanoid');
const rateLimit = require('express-rate-limit');
const Url = require('./models/Url');
const redisClient = require('./config/redis');
const app = express();
const compression = require('compression');
const axios = require('axios');
app.use(compression());
app.set('trust proxy', 1);
// Connect to MongoDB
mongoose.connect(process.env.MONGODB_URI, {
  useNewUrlParser: true,
  useUnifiedTopology: true,
  serverSelectionTimeoutMS: 5000
});

// Rate limiting
const limiter = rateLimit({
  windowMs: process.env.RATE_LIMIT_WINDOW * 60 * 1000,
  max: process.env.RATE_LIMIT_MAX
});

// Middleware
app.use(express.json());
app.use(limiter);

// Generate short URL
app.post('/api/shorten', async (req, res) => {
  const { originalUrl } = req.body;
  const baseUrl = process.env.BASE_URL;

  // Validate URL
  try {
    new URL(originalUrl);
  } catch (err) {
    return res.status(400).json({ error: 'Invalid URL' });
  }

  // Check cache first
//   const cachedUrl = await redisClient.get(originalUrl);
//   if (cachedUrl) {
//     return res.json({ shortUrl: cachedUrl });
//   }

  // Create short code
  const shortCode = nanoid(10);
  const shortUrl = `${baseUrl}/${shortCode}`;

  // Save to database
  const url = new Url({ originalUrl, shortCode });
  await url.save();

  // Cache results
  await Promise.all([
    redisClient.set(shortCode, originalUrl, { EX: 3600 }), // 1 hour cache
    redisClient.set(originalUrl, shortUrl, { EX: 3600 })
  ]);

  res.json({ shortUrl });
});

// update shortUrl with campaignId
app.post('/api/update', async (req, res) => {
  const { shortUrl, campaignId } = req.body;

  // Validate URL
  try {
    new URL(shortUrl);
  } catch (err) {
    return res.status(400).json({ error: 'Invalid URL' });
  }

  // Extract short code from URL
  const shortCode = shortUrl.split('/').pop();

  // Update database
  const url = await Url.findOneAndUpdate(
    { shortCode },
    { campaignId },
    { new: true, lean: true }
  );

  if (!url) {
    return res.status(404).json({ error: 'URL not found' });
  }

  res.json({ message: 'Campaign ID updated successfully' });
});

async function sendSmsMetricsClick(campaignId) {
  const apiURL = `${process.env.SMS_METRICS_API_URL}/sms/metrics/clicks`;
  console.log('apiURL', apiURL);
  
  const data = {
      campaignId: campaignId,
      totalClicks: 1,
  };
  
  const headers = {
      'Content-Type': 'application/json',
      'User-Agent': 'insomnia/10.3.1'
  };
  
  try {
      const response = await axios.post(apiURL, data, { headers });
      console.log('Response:', response.data);
      return response.data;
  } catch (error) {
      console.error('Error:', error.response ? error.response.data : error.message);
      return
  }
}

// Redirect short URL
app.get('/:code', async (req, res) => {
  const { code } = req.params;

  // Check cache first
  const cachedUrl = await redisClient.get(code);
  if (cachedUrl) {
    let focusUrl = await Url.findOneAndUpdate(
      { shortCode: code },
      { $inc: { clicks: 1 } }
    ).lean();
    console.log('focusUrl', focusUrl);

    res.redirect(cachedUrl);
    await sendSmsMetricsClick(focusUrl.campaignId);
    return;

  }

  // Database lookup
  const url = await Url.findOneAndUpdate(
    { shortCode: code },
    { $inc: { clicks: 1 } },
    { new: true, lean: true }
  );

  if (url) {
    await redisClient.set(code, url.originalUrl, { EX: 3600 });
    res.redirect(url.originalUrl);
    await sendSmsMetricsClick(url.campaignId);
    return;

  }

  res.status(404).json({ error: 'URL not found' });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});