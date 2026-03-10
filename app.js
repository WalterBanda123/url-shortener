require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const rateLimit = require('express-rate-limit');
const compression = require('compression');
const axios = require('axios');

const ShortCode = require('./models/ShortCode');
const Url = require('./models/Url');
const redisClient = require('./config/redis');
const { captureClick } = require('./utils/clickCapture');
const { error: errorRes } = require('./utils/response');

const urlsRouter = require('./routes/urls');
const reportsRouter = require('./routes/reports');
const analyticsRouter = require('./routes/analytics');

const app = express();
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

// Routes
app.use('/api/urls', urlsRouter);
app.use('/api/reports', reportsRouter);
app.use('/api/analytics', analyticsRouter);

async function sendSmsMetricsClick(campaignId) {
  if (!campaignId) return;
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
    return;
  }
}

// Redirect short URL
app.get('/:code', async (req, res) => {
  const { code } = req.params;

  // Check cache first
  const cachedUrl = await redisClient.get(code);
  if (cachedUrl) {
    const sc = await ShortCode.findOne({ code }).lean();
    if (!sc) return errorRes(res, 'URL not found', 404);

    res.redirect(cachedUrl);
    captureClick(req, sc._id, sc.urlId);

    const url = await Url.findById(sc.urlId).lean();
    await sendSmsMetricsClick(url?.campaignId);
    return;
  }

  // Database lookup
  const sc = await ShortCode.findOne({ code }).lean();
  if (!sc) return errorRes(res, 'URL not found', 404);

  const url = await Url.findById(sc.urlId).lean();
  if (!url) return errorRes(res, 'URL not found', 404);

  await redisClient.set(code, url.originalUrl, { EX: 3600 });
  res.redirect(url.originalUrl);
  captureClick(req, sc._id, sc.urlId);
  await sendSmsMetricsClick(url.campaignId);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
