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
  const { originalUrl, title, ownerUserId } = req.body;
  const baseUrl = process.env.BASE_URL || `${req.protocol}://${req.get('host')}`;

  // Basic validation
  if (!originalUrl || typeof originalUrl !== 'string') {
    return res.status(400).json({ error: 'originalUrl is required and must be a string' });
  }

  try {
    new URL(originalUrl);
  } catch (err) {
    return res.status(400).json({ error: 'Invalid URL' });
  }

  // Validate title (optional): non-empty string, max 200 chars
  if (title !== undefined) {
    if (typeof title !== 'string' || title.trim().length === 0 || title.length > 200) {
      return res.status(400).json({ error: 'title must be a non-empty string up to 200 characters' });
    }
  }

  // Validate ownerUserId (optional): allow alphanumeric, dash, underscore, 3-50 chars
  if (ownerUserId !== undefined) {
    if (typeof ownerUserId !== 'string' || !/^[A-Za-z0-9_-]{3,50}$/.test(ownerUserId)) {
      return res.status(400).json({ error: 'ownerUserId must be 3-50 chars; letters, numbers, underscore or hyphen only' });
    }
  }

  // Create short code (always create a new short URL even if originalUrl was shortened before)
  const shortCode = nanoid(10);
  const shortUrl = `${baseUrl}/${shortCode}`;

  // Save to database (include optional title and ownerUserId)
  const url = new Url({ originalUrl, shortCode, title, ownerUserId });
  await url.save();

  // Cache results
  await Promise.all([
    redisClient.set(shortCode, originalUrl, { EX: 3600 }), // 1 hour cache
    redisClient.set(originalUrl, shortUrl, { EX: 3600 })
  ]);

  res.json({ shortUrl, shortCode, title: url.title || null, ownerUserId: url.ownerUserId || null });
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

// Get all links by ownerUserId
app.get('/api/owner/:ownerUserId/links', async (req, res) => {
  const { ownerUserId } = req.params;

  try {
    const urls = await Url.find({ ownerUserId }).lean();
    return res.json({ urls });
  } catch (err) {
    console.error('Error fetching owner links', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// Update URL title and (optionally) shortcode
app.put('/api/url/:shortCode', async (req, res) => {
  const { shortCode } = req.params;
  const { title, newShortCode } = req.body;
  const baseUrl = process.env.BASE_URL || `${req.protocol}://${req.get('host')}`;

  try {
    const url = await Url.findOne({ shortCode });
    if (!url) return res.status(404).json({ error: 'URL not found' });

    // If newShortCode provided and different, ensure uniqueness
    if (newShortCode && newShortCode !== shortCode) {
      const exists = await Url.findOne({ shortCode: newShortCode });
      if (exists) return res.status(409).json({ error: 'shortCode already in use' });
    }

    const oldShortCode = url.shortCode;
    if (title !== undefined) url.title = title;
    if (newShortCode && newShortCode !== shortCode) url.shortCode = newShortCode;

    await url.save();

    // Update Redis cache keys if shortcode changed
    if (newShortCode && newShortCode !== oldShortCode) {
      try {
        await redisClient.del(oldShortCode);
        await redisClient.set(newShortCode, url.originalUrl, { EX: 3600 });
        // update originalUrl -> shortUrl mapping
        await redisClient.set(url.originalUrl, `${baseUrl}/${newShortCode}`, { EX: 3600 });
      } catch (redisErr) {
        console.warn('Redis cache update failed after shortcode change', redisErr.message || redisErr);
      }
    }

    return res.json({ message: 'URL updated successfully', url });
  } catch (err) {
    console.error('Error updating URL', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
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